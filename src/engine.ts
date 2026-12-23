import {
  COOLDOWN, DASH_MS, DASH_RANGE, FIGHTER_RADIUS, FIGHTER_SPEED, LUNGE, MAX_HP, MELEE_HALF_ARC, MELEE_RANGE,
  WAVE_LIFETIME_MS, WAVE_ORIGIN, WAVE_RADIUS, WAVE_SPEED, WAVE_WINDUP_MS,
  EASY_PARRY_WINDOW_MS, PARRY_WINDOW_MS, PLAYERS, ROUND_DURATION_MS, enemy,
  type ActionKind, type BotState, type CommandPacket, type FighterState, type GameEvent, type GameMode, type GameState,
  type PlayerId, type Projectile, type Skill, type Vec2,
} from './types'
import { AXIS, bearing, brushAt, BRUSH_RADIUS, BUSHES, clamp, delta, dist, field, fromAngle, offset, playable, point } from './field'
import { signalFault, highlightParry } from './highlights'
import { computeRank } from './ranks'
export { computeRank } from './ranks'
import { SPIKE_MS, MAX_PING_MS, PING_SAMPLE_MS, RECEIPT_MS, pingLimit, pingTrace, visibleThrough } from './network'
import { award, beforeSync, blankPoints, COMBAT, parryPoints, predictEdgeRun, reconcile, START_SCORE, tally } from './scoring'

const hitRadius = FIGHTER_RADIUS + WAVE_RADIUS
const bufferMs = 165
const exhibitionPressureMs = 35_000
const zero = () => ({ x: 0, z: 0 })
const moving = (p: Vec2) => p.x !== 0 || p.z !== 0

function random(s: { rngState: number }) {
  let t = s.rngState = (s.rngState + 0x6d2b79f5) | 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

// Keep the connection independent of AI decisions, even when a lobby duel
// needs more samples than a timed match.
function networkSegment(seed: number, limit: number, startSample = 0) {
  const networkRng = { rngState: seed ^ 0x21b89a7d ^ startSample }
  return pingTrace(limit, () => random(networkRng))
}

function fighter(id: PlayerId): FighterState {
  const blue = id === 'p1'
  return {
    id, hasPlayerInput: false, lastActiveInputMs: -Infinity,
    ...field(blue ? -3.9 : 3.9), angle: AXIS + (blue ? 0 : Math.PI),
    target: null, steer: zero(), lastMoveId: 0, walking: false, distance: 0,
    vx: 0, vz: 0, correction: null, longestJump: 0, edgeRun: null,
    hp: MAX_HP, score: START_SCORE, points: blankPoints(), lastSkillGlitchMs: -Infinity,
    combo: 0, maxCombo: 0, cooldown: { melee: 0, ranged: 0, parry: 0, dash: 0 },
    cast: null, buffer: null, lastSlash: -5000, slashAngle: 0, lastShot: -5000, dashUntil: 0, dashAngle: 0, chain: 0,
    parryActiveUntilMs: -1, parryPingMs: 0, parryScored: false, damageFlashMs: 0, parryFlashMs: 0,
    perfectParries: 0, maxPingParried: 0, lastLost: false, packetsLost: 0, revealedUntil: 0,
  }
}

export function createInitialState(seed = 20261217, mode: GameMode = '1p', limit = MAX_PING_MS, easy = false): GameState {
  const maxPingMs = pingLimit(limit)
  const trace = networkSegment(seed, maxPingMs)
  const p1 = fighter('p1'), p2 = fighter('p2')
  if (mode === '1p') {
    p2.ai = { nextThinkMs: 430, nextAttackMs: 875, nextMoveMs: 600, reacted: -1, lastSeen: point(p1) }
  }
  return {
    status: 'idle', mode, easy: mode === '1p' && easy, seed, rngState: seed | 0, nextId: 1,
    networkMs: 0, staleMs: 0, elapsedMs: 0, carryMs: 0,
    remainingMs: ROUND_DURATION_MS, maxPingMs, pingTrace: trace, currentPingMs: trace[0], peakPingMs: trace[0],
    stageMs: 0, signal: null, spotlight: null,
    p1, p2, packets: [], projectiles: [], callouts: [], events: [],
    winner: null, winReason: null, rank: 'PRIORITY PACKET', screenShakeMs: 0, hitStopMs: 0,
  }
}

export function startGame(seed?: number, mode?: GameMode, limit?: number, easy = false): GameState {
  const s = createInitialState(seed, mode, limit, easy)
  s.status = 'playing'
  return s
}

export function startExhibition(seed: number, mode: GameMode) {
  const s = startGame(seed, mode)
  s.exhibition = true
  for (const id of PLAYERS) {
    const bot = s[id]
    bot.score = 0
    bot.ai = {
      nextThinkMs: 0, nextMoveMs: 0, nextAttackMs: Math.max(0, Math.round(random(s) * 950) - 300),
      reacted: -1, lastSeen: point(s[enemy(id)]),
    }
  }
  return s
}

function copy(s: GameState): GameState {
  const clone = (f: FighterState) => ({ ...f, ai: f.ai && { ...f.ai }, cooldown: { ...f.cooldown } })
  return {
    ...s, p1: clone(s.p1), p2: clone(s.p2), events: [], callouts: [...s.callouts],
    packets: s.packets.map(p => ({ ...p })), projectiles: s.projectiles.map(p => ({ ...p })),
  }
}

function emit(s: GameState, type: GameEvent['type'], source: Vec2, owner?: PlayerId, value?: number, kind?: ActionKind) {
  s.events.push({ type, ...point(source), atMs: s.elapsedMs, owner, value, kind })
}

function label(s: GameState, at: Vec2, text: string, color: string) {
  if (s.exhibition) return
  s.callouts.push({ ...point(at), text, color, createdAtMs: s.elapsedMs })
}

function send(s: GameState, owner: PlayerId, kind: ActionKind, target?: Vec2, direction?: Vec2) {
  const f = s[owner], latencyMs = s.currentPingMs
  const now = s.networkMs
  const executeAtMs = now + Math.ceil(latencyMs / 2)
  const steer = kind === 'steer'
  let active = !f.ai
  let aim = target
  if (kind === 'move' || steer) {
    if (!target) return
    // A stop packet (including an automatic release on pause) is not participation.
    aim = steer ? target : playable(target)
    active &&= steer ? moving(aim) : dist(f, aim) > .0001
    if (steer && moving(target)) aim = fromAngle(Math.atan2(target.z, target.x))
  } else {
    // Avoid reporting a sent skill when the server would discard it on cooldown.
    if (f.cooldown[kind] > executeAtMs + bufferMs || f.buffer?.kind === kind) return
    if (s.packets.some(p => p.owner === owner && p.kind === kind && !p.executed &&
      now - p.sentAtMs < COOLDOWN[kind] - bufferMs)) return
    // Untargeted casts acquire the visible opponent when the command arrives.
    if (s.easy && owner === 'p1') {
      aim = undefined
      direction = undefined
    }
  }
  if (active) {
    f.hasPlayerInput = true
    f.lastActiveInputMs = s.stageMs
  }
  // A lost release would make a fighter run forever. Send stops reliably, still delayed.
  const loss = clamp((latencyMs - 400) / 2500, 0, .12)
  const dropped = !(steer && target && !moving(target)) && !f.lastLost && random(s) < loss
  f.lastLost = dropped
  const p: CommandPacket = {
    id: s.nextId++, owner, kind, point: aim, direction: direction && point(direction),
    sentAtMs: now, latencyMs, executeAtMs, dropped, executed: false,
  }
  s.packets.push(p)
  emit(s, 'packet-sent', f, owner, latencyMs, kind)
  if (latencyMs === 0) resolvePacket(s, p)
}

function resolvePacket(s: GameState, p: CommandPacket) {
  p.executed = true
  p.resolvedAtMs = s.networkMs
  if (p.dropped) {
    s[p.owner].packetsLost++
    signalFault(s, p)
    emit(s, 'packet-dropped', s[p.owner], p.owner, p.latencyMs, p.kind)
  } else execute(s, p)
}

/** move = world destination, steer = held stick vector (0,0 releases it).
 * Skills accept an optional world target or a locked keyboard direction. */
export function queueInput(prev: GameState, owner: PlayerId, kind: ActionKind, x?: number, z?: number, direction?: Vec2) {
  if (prev.status !== 'playing') return { ...prev, events: [] }
  const s = copy(prev)
  const target = x !== undefined && z !== undefined && Number.isFinite(x) && Number.isFinite(z) ? { x, z } : undefined
  const dir = direction && Number.isFinite(direction.x + direction.z) && moving(direction) ? direction : undefined
  send(s, owner, kind, target, dir)
  return s
}

export function concealed(s: GameState, f: FighterState) {
  if (s.mode !== '1p') return false
  const position = f.serverPosition ?? f
  const patch = brushAt(position)
  if (patch < 0 || f.revealedUntil > s.elapsedMs) return false
  const foe = s[enemy(f.id)]
  const rival = foe.serverPosition ?? foe
  return brushAt(rival) !== patch && dist(rival, position) > 1.7
}

function parryWindow(s: GameState, id: PlayerId) {
  return s.easy && id === 'p1' ? EASY_PARRY_WINDOW_MS : PARRY_WINDOW_MS
}

function execute(s: GameState, p: CommandPacket) {
  const f = s[p.owner], foe = s[enemy(f.id)], now = s.elapsedMs
  const { kind } = p
  if (kind === 'move' || kind === 'steer') {
    if (!p.point || p.id < f.lastMoveId) return // reordered packets can't resurrect a released key
    f.lastMoveId = p.id
    f.target = kind === 'move' ? p.point : null
    f.steer = kind === 'steer' ? p.point : zero()
    emit(s, 'move-executed', f, f.id)
    return
  }
  const ready = Math.max(f.cooldown[kind], f.cast?.release ?? 0, f.dashUntil)
  if (now < ready) {
    if (ready <= now + bufferMs) f.buffer = p
    return
  }
  f.cooldown[kind] = now + COOLDOWN[kind]
  if (kind === 'parry') {
    f.parryPingMs = p.latencyMs
    f.parryActiveUntilMs = now + parryWindow(s, f.id)
    f.parryScored = false
    emit(s, 'parry-start', f, f.id)
    return
  }
  const assist = concealed(s, foe) ? offset(f, f.angle, 3) : foe
  const target = p.point && dist(f, p.point) > .01 ? p.point : assist
  const angle = p.direction ? Math.atan2(p.direction.z, p.direction.x) : bearing(f, target)
  f.angle = angle
  if (kind === 'dash') {
    f.dashUntil = now + DASH_MS
    f.dashAngle = angle
    f.edgeRun = predictEdgeRun(f, s.networkMs, p.latencyMs)
    f.target = null
    emit(s, 'dash', f, f.id, angle)
    return
  }
  f.revealedUntil = now + 1550
  const close = kind === 'melee'
  const strike = close && now - f.lastSlash < 1050 ? f.chain % 3 + 1 : 1
  const reach = strike === 3 ? LUNGE + .38 : LUNGE
  f.cast = {
    kind, start: now, angle, strike, release: now + (close ? (strike === 3 ? 118 : 85) : WAVE_WINDUP_MS),
    dash: close ? clamp(dist(f, target) - 1.12, 0, reach) : 0,
  }
  emit(s, 'cast-start', f, f.id, strike, kind)
}

function move(f: FighterState, x: number, z: number) {
  const next = playable({ x, z })
  const travel = dist(f, next)
  f.distance += travel
  f.walking = travel > .0001
  f.x = next.x
  f.z = next.z
}

function walk(s: GameState, f: FighterState) {
  f.walking = false
  const now = s.elapsedMs
  if (f.dashUntil >= now) {
    const d = (2 * (f.dashUntil - now) + 1) * DASH_RANGE / (DASH_MS * DASH_MS)
    move(f, f.x + Math.cos(f.dashAngle) * d, f.z + Math.sin(f.dashAngle) * d)
    return
  }
  if (f.cast?.kind === 'melee') {
    // Ease out over the last 78 ms of the swing. The gap closer is part of the actual hitbox.
    const { release, dash, angle } = f.cast
    if (release - now < 78) {
      const d = dash * (2 * (release - now) + 1) / (78 * 78)
      move(f, f.x + Math.cos(angle) * d, f.z + Math.sin(angle) * d)
    }
    return
  }
  // Plant the feet for the short sword draw. A queued move resumes on release.
  if (f.cast || (!f.target && !moving(f.steer))) return
  const speed = FIGHTER_SPEED / 1000
  let v = f.steer
  if (f.target) {
    const len = dist(f.target, f)
    if (len <= speed) {
      move(f, f.target.x, f.target.z)
      f.target = null
      return
    }
    v = { x: (f.target.x - f.x) / len, z: (f.target.z - f.z) / len }
  }
  move(f, f.x + v.x * speed, f.z + v.z * speed)
  if (now - f.lastSlash > 180 && now - f.lastShot > 140) f.angle = Math.atan2(v.z, v.x)
}

function grant(s: GameState, f: FighterState, points: number) {
  f.combo++
  f.maxCombo = Math.max(f.maxCombo, f.combo)
  award(s, f, 'combat', points)
}

function damage(s: GameState, victim: FighterState, kind: 'melee' | 'ranged', points: number, amount = 1) {
  victim.hp = Math.max(0, victim.hp - amount)
  victim.combo = 0
  victim.revealedUntil = s.elapsedMs + 1100
  victim.damageFlashMs = 240
  if (!s.exhibition) tally(victim)
  const attacker = s[enemy(victim.id)]
  grant(s, attacker, points)
  if (!victim.hp) award(s, attacker, 'ko', COMBAT.ko)
  if (!victim.hp && attacker.hp <= 2) award(s, attacker, 'clutch', 900)
  s.hitStopMs = Math.max(s.hitStopMs, amount > 1 ? 82 : 48)
  s.screenShakeMs = amount > 1 ? 245 : 165
  emit(s, 'damage', victim, victim.id, amount, kind)
}

function reflect(s: GameState, f: FighterState, count: number) {
  // At point-blank range a wave can cross both live guards many times.
  // Keep protecting the fighter, but only a fresh parry advances the rally.
  if (f.parryScored) return 0
  f.parryScored = true
  f.parryFlashMs = 260
  f.perfectParries++
  // The network may have recovered since the player pressed parry.
  f.maxPingParried = Math.max(f.parryPingMs, f.maxPingParried)
  const points = parryPoints(f.parryPingMs, f.combo)
  grant(s, f, points)
  const earlyMs = s.elapsedMs - (f.parryActiveUntilMs - parryWindow(s, f.id))
  if (f.parryPingMs >= 450 && earlyMs <= 80) award(s, f, 'precision', 450)
  if (count > 0) award(s, f, 'rally', count * 250)
  if (!highlightParry(s, f)) label(s, f, 'PARRY +' + points, '#ffe795')
  emit(s, 'parry-reflect', f, f.id, points)
  return 1
}

function knock(f: FighterState, angle: number, force: number) {
  const p = offset(f, angle, force)
  move(f, p.x, p.z)
  f.target = null
}

function fire(s: GameState, f: FighterState, angle: number, count = 0) {
  const speed = WAVE_SPEED * Math.min(1.4, 1 + count * .12)
  s.projectiles.push({
    ...offset(f, angle, WAVE_ORIGIN), id: s.nextId++, owner: f.id,
    velocity: fromAngle(angle, speed), spawnedAtMs: s.elapsedMs, reflectedCount: count
  })
}

function release(s: GameState, f: FighterState) {
  const cast = f.cast
  if (!cast || s.elapsedMs < cast.release) return
  f.cast = null
  const { angle, strike } = cast
  if (cast.kind === 'ranged') {
    f.lastShot = s.elapsedMs
    fire(s, f, angle)
    emit(s, 'ranged-fired', f, f.id)
    return
  }
  f.lastSlash = s.elapsedMs
  f.slashAngle = angle
  f.chain = strike
  emit(s, 'melee-slash', f, f.id, strike)
  const inArc = (v: Vec2, r: number) => dist(v, f) <= MELEE_RANGE + r &&
    (dist(v, f) < .45 || Math.abs(delta(angle, bearing(f, v))) <= MELEE_HALF_ARC)
  s.projectiles = s.projectiles.filter(p => {
    if (p.owner === f.id || !inArc(p, WAVE_RADIUS)) return true
    award(s, f, 'combat', COMBAT.cut)
    label(s, p, 'CUT +' + COMBAT.cut, '#b6fcff')
    emit(s, 'slice', p, f.id)
    return false
  })
  const foe = s[enemy(f.id)]
  if (!inArc(foe, FIGHTER_RADIUS)) return
  if (foe.parryActiveUntilMs >= s.elapsedMs) {
    reflect(s, foe, 0)
    knock(f, angle + Math.PI, 1.8)
  } else {
    damage(s, foe, 'melee', strike === 3 ? COMBAT.finisher : COMBAT.slash, strike === 3 ? 2 : 1)
    knock(foe, angle, strike === 3 ? 1.65 : .48)
  }
}

function missiles(s: GameState) {
  // New reflections enter the simulation on the following tick.
  for (let i = s.projectiles.length - 1; i >= 0; i--) {
    const p = s.projectiles[i]
    if (p.spawnedAtMs === s.elapsedMs) continue
    p.x += p.velocity.x / 1000
    p.z += p.velocity.z / 1000
    const f = s[enemy(p.owner)]
    const gap = dist(p, f)
    if (gap <= 1.22 && f.parryActiveUntilMs >= s.elapsedMs) {
      s.projectiles.splice(i, 1)
      const credit = reflect(s, f, p.reflectedCount)
      fire(s, f, bearing(f, s[p.owner]), p.reflectedCount + credit)
    } else if (gap <= hitRadius) {
      s.projectiles.splice(i, 1)
      damage(s, f, 'ranged', COMBAT.wave + COMBAT.reflection * p.reflectedCount)
      if (!f.hp) return
    } else if (Math.hypot(p.x, p.z) > 19.5 || s.elapsedMs - p.spawnedAtMs > WAVE_LIFETIME_MS) {
      s.projectiles.splice(i, 1)
    }
  }
}

// The same policy controls the solo opponent and both exhibition fighters.
// Each observes its own threats, cooldowns and last visible enemy position.
function ai(s: GameState, bot: FighterState, mind: BotState) {
  const now = s.elapsedMs, id = bot.id, rival = s[enemy(id)]
  if (now < mind.nextThinkMs) return
  mind.nextThinkMs = now + 75 + Math.floor(random(s) * 55)
  const hidden = concealed(s, rival)
  if (!hidden) mind.lastSeen = point(rival)
  const target = mind.lastSeen
  const gap = dist(bot, target)
  const arrival = s.networkMs + Math.ceil(s.currentPingMs / 2)
  const ready = (skill: Skill) => bot.cooldown[skill] <= arrival && bot.buffer?.kind !== skill &&
    !s.packets.some(p => p.owner === id && p.kind === skill && !p.executed)
  // Only react to visible threats, never to a player's pending packet.
  const threat = s.projectiles.find(p => {
    if (p.owner !== rival.id || now - p.spawnedAtMs < 130 || mind.reacted === p.id) return false
    const x = p.velocity.x - bot.vx, z = p.velocity.z - bot.vz
    const dx = bot.x - p.x, dz = bot.z - p.z
    const speed = Math.hypot(x, z)
    if (speed < .01) return false
    const eta = ((x * dx + z * dz) / speed - 1.22) * 1000 / speed
    return Math.abs(dx * z - dz * x) / speed < 1.4 && eta > 0 && eta < arrival - now + 235
  })
  if (threat) {
    mind.reacted = threat.id
    const roll = random(s)
    if (roll < .53 && ready('parry')) send(s, id, 'parry')
    else if (roll < .68 && ready('melee') && dist(bot, threat) < 4.3) {
      send(s, id, 'melee', point(threat))
    } else if (roll < .86) {
      // Dodge across the wave, preferring the side with room to land.
      const side = Math.atan2(threat.velocity.z, threat.velocity.x) + Math.PI / 2
      const turn = bot.x * Math.cos(side) + bot.z * Math.sin(side) > 0 ? side + Math.PI : side
      const dash = roll < .65 && ready('dash')
      send(s, id, dash ? 'dash' : 'move', offset(bot, turn, DASH_RANGE))
      mind.nextMoveMs = now + (dash ? 400 : 650)
    }
    return
  }
  const close = gap < MELEE_RANGE + LUNGE + .3
  const press = s.exhibition && now >= exhibitionPressureMs
  // Guess a follow-up from a visible swing. A delayed strike can bait this guard.
  const sinceSlash = arrival - rival.lastSlash
  const pressured = !hidden && gap < 3.6 && now - rival.lastSlash < 800
  if (pressured && sinceSlash >= 295 && sinceSlash < 430 && ready('parry') && random(s) < .55) {
    send(s, id, 'parry')
  }
  if (!press && pressured && rival.chain === 2 && now - rival.lastSlash >= 160 && ready('dash')) {
    // Break out before a likely finisher. Keep moving after the dash so a
    // pursuer has to aim again rather than chaining slashes in place.
    const escape = bearing(target, bot) + (random(s) - .5) * 1.3
    const goal = offset(bot, escape, 6.5)
    if (dist(bot, playable(goal)) > 4) {
      send(s, id, 'dash', goal)
      send(s, id, 'move', goal)
      mind.nextMoveMs = now + 920
      return
    }
  }
  if (!hidden && now >= mind.nextAttackMs) {
    if (close && ready('melee') && rival.parryActiveUntilMs < arrival + 85) {
      send(s, id, 'melee', target)
      // Leave a recovery beat after the third slash.
      const finisher = bot.chain === 2 && arrival - bot.lastSlash < 1050
      const recovery = pressured ? 495 : finisher ? 990 : 540
      mind.nextAttackMs = now + recovery + Math.round(random(s) * (pressured ? 125 : 250))
    } else if (!close && ready('ranged')) {
      // Lead a visible run partway. Stops and reversals still beat the shot.
      const travel = (arrival - now + WAVE_WINDUP_MS) / 1000 + gap / WAVE_SPEED
      const speed = Math.min(FIGHTER_SPEED, Math.hypot(rival.vx, rival.vz))
      const lead = Math.min(2.8, speed * travel * (.4 + random(s) * .3))
      const aim = offset(target, Math.atan2(rival.vz, rival.vx), lead)
      send(s, id, 'ranged', offset(aim, random(s) * Math.PI * 2, random(s) * .95))
      mind.nextAttackMs = now + 660 + Math.round(random(s) * 580)
    }
  }
  if (now >= mind.nextMoveMs) {
    if (!hidden && !close && gap < 7 && ready('dash') && (press || random(s) < .32)) {
      send(s, id, 'dash', target)
      mind.nextAttackMs = Math.min(mind.nextAttackMs, now + DASH_MS + 170)
      mind.nextMoveMs = now + 540
    } else if (press) {
      // Close the gap instead of retreating into cover. If both lost sight
      // of each other, leave the brush without tracking an invisible rival.
      const goal = hidden ? (brushAt(bot) >= 0 ? zero() : target) : offset(target, bearing(target, bot), 1.1)
      send(s, id, 'move', goal)
      mind.nextMoveMs = now + 400 + Math.round(random(s) * 200)
    } else {
      const pursue = hidden || gap > 8 || (!pressured && random(s) < .62)
      const turn = pursue ? 0 : (random(s) < .5 ? 1 : -1) * 1.2
      const angle = bearing(target, bot) + turn
      const goal = s.exhibition
        ? sparringMove(s, bot, target, hidden, angle, pursue, pressured)
        : offset(target, angle, pursue ? 1.8 : 4.6)
      send(s, id, 'move', goal)
      mind.nextMoveMs = now + 900 + Math.round(random(s) * 850)
    }
  }
}

const cover = BUSHES.map(angle => fromAngle(angle, BRUSH_RADIUS))

// Vary the approach on each decision, not by time or by side. A hidden
// opponent can only be searched for at its last known position.
function sparringMove(s: GameState, bot: FighterState, target: Vec2, hidden: boolean,
  angle: number, pursue: boolean, pressured: boolean) {
  if (hidden) return target
  if (s.mode === '1p' && brushAt(bot) < 0 && random(s) < (pressured ? .45 : .22)) {
    const nearby = cover.filter(p => dist(bot, p) < 7)
    if (nearby.length) return nearby[Math.floor(random(s) * nearby.length)]
  }
  const turn = (random(s) - .5) * (pursue ? 2 : 1.4)
  const radius = pursue ? 1.2 + random(s) * 1.6 : 3.8 + random(s) * 2.6
  return offset(target, angle + turn, radius)
}

function think(s: GameState) {
  if (s.p1.ai) ai(s, s.p1, s.p1.ai)
  if (s.p2.ai) ai(s, s.p2, s.p2.ai)
}

function roundOver(s: GameState) {
  return !s.p1.hp || !s.p2.hp || (!s.exhibition && s.remainingMs === 0)
}

function finish(s: GameState) {
  s.status = 'ended'
  const ko = !s.p1.hp || !s.p2.hp
  s.winReason = ko ? 'ko' : 'timeout'
  if (!s.exhibition) {
    tally(s.p1)
    tally(s.p2)
  }
  if (ko) {
    // Combat stops at the first lethal hit, even on the final tick.
    s.winner = s.p1.hp > 0 ? 'p1' : 'p2'
  } else {
    const diff = s.p1.score - s.p2.score
    s.winner = diff > 0 ? 'p1' : diff < 0 ? 'p2' : 'draw'
  }
  if (s.exhibition) return
  s.rank = computeRank(s)
  emit(s, 'match-end', zero())
}

function simulateWorld(s: GameState) {
  const now = ++s.elapsedMs
  s.remainingMs = Math.max(0, ROUND_DURATION_MS - now)
  const x1 = s.p1.x, z1 = s.p1.z, x2 = s.p2.x, z2 = s.p2.z

  // Integrate the interval *before* consuming its endpoint's new packets.
  walk(s, s.p1)
  walk(s, s.p2)
  const gap = dist(s.p1, s.p2)
  if (gap < .85) {
    const a = bearing(s.p1, s.p2), r = (.85 - gap) * .5
    Object.assign(s.p1, playable(offset(s.p1, a, -r)))
    Object.assign(s.p2, playable(offset(s.p2, a, r)))
  }
  for (const p of s.packets) {
    if (p.executed || now < p.executeAtMs) continue
    resolvePacket(s, p)
  }
  for (const id of PLAYERS) {
    const f = s[id]
    release(s, f)
    if (!s[enemy(id)].hp) return
    if (f.buffer && !f.cast && now >= f.dashUntil && now >= f.cooldown[f.buffer.kind as Skill]) {
      const buffered = f.buffer
      f.buffer = null
      execute(s, buffered)
    }
  }
  missiles(s)
  updateVelocity(s.p1, x1, z1)
  updateVelocity(s.p2, x2, z2)
  if (now % 100 === 0) {
    s.packets = s.packets.filter(p => p.resolvedAtMs === undefined || s.networkMs - p.resolvedAtMs < RECEIPT_MS)
    s.callouts = s.callouts.filter(c => now - c.createdAtMs < 850)
  }
}

// A short moving average preserves momentum through lost position updates.
function updateVelocity(f: FighterState, x: number, z: number) {
  f.vx = clamp(f.vx * .97 + (f.x - x) * 30, -35, 35)
  f.vz = clamp(f.vz * .97 + (f.z - z) * 30, -35, 35)
}

function tick(s: GameState) {
  s.stageMs++
  if (s.screenShakeMs) s.screenShakeMs--
  for (const f of [s.p1, s.p2]) {
    if (f.damageFlashMs) f.damageFlashMs--
    if (f.parryFlashMs) f.parryFlashMs--
  }
  if (s.hitStopMs) { s.hitStopMs--; return }
  const local = ++s.networkMs
  if (local % PING_SAMPLE_MS === 0) {
    const prev = s.currentPingMs
    const index = local / PING_SAMPLE_MS
    if (s.exhibition && index === s.pingTrace.length) {
      // visibleThrough needs the next sample to advance the server clock.
      s.pingTrace = s.pingTrace.concat(networkSegment(s.seed, s.maxPingMs, index))
    }
    s.currentPingMs = s.pingTrace[Math.min(s.pingTrace.length - 1, index)]
    s.peakPingMs = Math.max(s.peakPingMs, s.currentPingMs)
    if (prev < SPIKE_MS && s.currentPingMs >= SPIKE_MS) signalFault(s)
  }
  // Both players see one screen. Simulate only as far as its latest received
  // update, processing every collision once even if several updates arrive together.
  const through = visibleThrough(s.pingTrace, local)
  if (through <= s.elapsedMs) { s.staleMs++; return }
  const edge1 = s.p1.edgeRun && local >= s.p1.edgeRun.syncAtMs
  const edge2 = s.p2.edgeRun && local >= s.p2.edgeRun.syncAtMs
  const gap = edge1 || edge2 || s.staleMs >= 30 || through - s.elapsedMs >= 30
  const before = gap && beforeSync(s, !concealed(s, s.p2))
  if (edge1) s.p1.edgeRun = null
  if (edge2) s.p2.edgeRun = null
  s.staleMs = 0
  while (s.elapsedMs < through && !s.hitStopMs && !roundOver(s)) {
    simulateWorld(s)
  }
  // Count a final anomaly before deciding the winner, on the exact KO tick.
  if (before) reconcile(s, before, !concealed(s, s.p2))
  if (roundOver(s)) finish(s)
  else if (!s.hitStopMs) think(s)
}

export function stepGame(prev: GameState, dtMs: number): GameState {
  if (prev.status !== 'playing' || !Number.isFinite(dtMs) || dtMs <= 0) return { ...prev, events: [] }
  const s = copy(prev)
  // A one-millisecond server clock also preserves exactly 999 ms across fractional RAF times.
  const budget = s.carryMs + dtMs
  const ticks = Math.floor(budget + 1e-8)
  s.carryMs = Math.max(0, budget - ticks)
  // Decide at time zero before waiting for the first visible network tick.
  if (s.exhibition && !s.stageMs && ticks > 0) think(s)
  for (let i = 0; i < ticks && s.status === 'playing'; i++) tick(s)
  if (s.status === 'ended') s.carryMs = 0
  return s
}

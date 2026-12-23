import { ARENA_RADIUS, clamp, dist, offset, point } from './field'
import { HIGH_PING_MS } from './network'
import {
  DASH_MS, DASH_RANGE, FIGHTER_RADIUS, FIGHTER_SPEED, MAX_HP, MELEE_RANGE, PLAYERS,
  type FighterState, type GameEvent, type GameState, type PlayerId, type Vec2,
} from './types'

export const HP_POINTS = 50
const ACTIVITY_WINDOW_MS = 4000
export const COMBAT = { wave: 50, reflection: 30, slash: 60, finisher: 110, cut: 40, ko: 2000 }
export const CHAOS_NAMES = {
  snap: 'Snapback', warp: 'Teleport', twin: 'Twin blink', outside: 'Off the map',
  freeze: 'Frozen wave', skip: 'Warp shot', phantom: 'Ghost slash', burst: 'Lag burst',
}
export const BONUS_NAMES = {
  ...CHAOS_NAMES,
  rally: 'Return volley', precision: 'Last instant', clutch: 'Clutch KO', ko: 'Knockout',
}
export type Bonus = keyof typeof BONUS_NAMES
const chaosKeys = Object.keys(CHAOS_NAMES) as (keyof typeof CHAOS_NAMES)[]
export const blankPoints = (): Record<Bonus | 'combat', number> => ({
  combat: 0, ko: 0, rally: 0, precision: 0, clutch: 0,
  snap: 0, warp: 0, twin: 0, outside: 0, freeze: 0, skip: 0, phantom: 0, burst: 0,
})
export const START_SCORE = MAX_HP * HP_POINTS

export function parryPoints(ping: number, combo: number) {
  return (70 + 10 * Math.round(ping / 200)) * Math.min(4, 1 + Math.floor(combo / 3))
}

export function breakdown(f: FighterState) {
  const p = f.points
  return {
    combat: p.combat, ko: p.ko, highlights: p.rally + p.precision + p.clutch,
    chaos: chaosKeys.reduce((sum, key) => sum + p[key], 0), health: f.hp * HP_POINTS,
  }
}

export function tally(f: FighterState) {
  const parts = breakdown(f)
  f.score = parts.combat + parts.ko + parts.highlights + parts.chaos + parts.health
}

// Local match time keeps a network stall from extending the window, and a
// paused menu from consuming it. Corrections still render for idle players.
export function canEarnChaos(s: GameState, f: FighterState) {
  return !!f.ai || (f.hasPlayerInput && s.stageMs - f.lastActiveInputMs <= ACTIVITY_WINDOW_MS)
}

export function award(s: GameState, f: FighterState, key: Bonus | 'combat', points: number) {
  if (s.exhibition || (key in CHAOS_NAMES && !canEarnChaos(s, f))) return
  f.points = { ...f.points, [key]: f.points[key] + points }
  tally(f)
  if (key !== 'combat') {
    s.events.push({ type: 'bonus', ...point(f), owner: f.id, atMs: s.elapsedMs, bonus: key, value: points })
  }
}

export const RING_EDGE = ARENA_RADIUS + 1.25

// Only the visible rig can overrun the rim. During a delayed outward dash the
// client extrapolates the launch speed until the boundary correction comes back.
export function predictEdgeRun(f: FighterState, now: number, ping: number) {
  if (ping < HIGH_PING_MS || f.x * Math.cos(f.dashAngle) + f.z * Math.sin(f.dashAngle) <= 0) return null
  const lead = Math.round(ping / 4)
  const travel = DASH_MS + lead
  const to = offset(f, f.dashAngle, DASH_RANGE * travel / DASH_MS)
  if (Math.hypot(to.x, to.z) < RING_EDGE + .3) return null
  return { from: point(f), to, start: now, travel, syncAtMs: now + travel + Math.min(130, lead) }
}

function shownPosition(f: FighterState, staleMs: number, networkMs: number): Vec2 {
  if (f.edgeRun) {
    const { from, to, start, travel } = f.edgeRun
    const t = 1 - (1 - clamp((networkMs - start) / travel, 0, 1)) ** 2
    return { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t }
  }
  // Short prediction for footsteps, then hold the pose until a real update.
  // Preserve the momentum of a dash or a knockback across a longer outage.
  const fast = Math.hypot(f.vx, f.vz) > 1.5 * FIGHTER_SPEED
  const dt = Math.min(fast ? 440 : 90, staleMs) / 1000
  return { x: f.x + f.vx * dt, z: f.z + f.vz * dt }
}

export function lift(p: Vec2) {
  return Math.min(3.1, Math.max(0, Math.hypot(p.x, p.z) - ARENA_RADIUS) * 1.3)
}

export function displayState(s: GameState): GameState {
  if (!s.staleMs && !s.p1.edgeRun && !s.p2.edgeRun) return s
  const shown = (f: FighterState) => {
    const pos = shownPosition(f, s.staleMs, s.networkMs)
    return { ...f, ...pos, serverPosition: point(f), distance: f.distance + dist(f, pos) }
  }
  return { ...s, p1: shown(s.p1), p2: shown(s.p2) }
}

const cooldown = 1000
const toTens = (n: number) => Math.round(n / 10) * 10

// A snapshot spans one network discontinuity, even when a browser frame contains
// many updates. Copy coordinates before the simulation mutates the fighters.
export function beforeSync(s: GameState, rivalVisible: boolean) {
  const frozen = new Set<PlayerId>()
  if (s.staleMs >= 160) {
    for (const wave of s.projectiles) {
      if (Math.hypot(wave.x, wave.z) <= ARENA_RADIUS) frozen.add(wave.owner)
    }
  }
  return {
    at: s.elapsedMs, eventIndex: s.events.length, stall: s.staleMs, frozen,
    p1: shownPosition(s.p1, s.staleMs, s.networkMs),
    p2: rivalVisible ? shownPosition(s.p2, s.staleMs, s.networkMs) : null,
  }
}
type Sync = ReturnType<typeof beforeSync>

function movement(s: GameState, f: FighterState, from: Vec2 | null) {
  if (!from || f.edgeRun || (f.correction && s.networkMs - f.correction.at < cooldown)) return
  const jump = dist(f, from)
  const overshoot = Math.hypot(from.x, from.z) - RING_EDGE
  if (jump < 1.15 && overshoot <= 0) return
  return { from, jump, overshoot }
}

// Score a visible outcome, never an input, a dropped packet or a ping reading.
// A frozen wave that also hits in the catch-up gets one award for the hit.
function skillGlitch(s: GameState, f: FighterState, before: Sync, events: GameEvent[]) {
  if (s.networkMs - f.lastSkillGlitchMs < cooldown) return
  const skip = s.elapsedMs - before.at
  const skills = new Set<GameEvent['type']>()
  let meleeHit = false, waveHit = false
  for (const e of events) {
    if (e.type === 'damage' && e.owner !== f.id) {
      if (e.kind === 'melee') meleeHit = true
      if (e.kind === 'ranged' && e.atMs - before.at >= 160) waveHit = true
    }
    if (e.owner === f.id && (e.type === 'melee-slash' || e.type === 'ranged-fired' ||
      e.type === 'parry-start' || e.type === 'dash')) skills.add(e.type)
  }
  const reach = MELEE_RANGE + FIGHTER_RADIUS
  const beyond = before.p2 ? dist(before.p1, before.p2) - reach : 0
  if (meleeHit && beyond >= .8) {
    award(s, f, 'phantom', toTens(1500 + 250 * beyond))
  } else if (skip >= 80 && skills.size >= 2) {
    award(s, f, 'burst', 1400 + 500 * (skills.size - 2))
  } else if (waveHit) {
    award(s, f, 'skip', toTens(900 + skip))
  } else if (before.frozen.has(f.id)) {
    award(s, f, 'freeze', toTens(500 + 2 * before.stall))
  } else return
  f.lastSkillGlitchMs = s.networkMs
}

export function reconcile(s: GameState, before: Sync, rivalVisible: boolean) {
  if (!rivalVisible) before.p2 = null
  const moves = { p1: movement(s, s.p1, before.p1), p2: movement(s, s.p2, before.p2) }
  const twin = moves.p1 && moves.p2
  // Snapshot the events before adding awards. A single recovery can score both
  // movement and skill chaos, independently for each visible fighter.
  const events = s.events.slice(before.eventIndex)
  for (const id of PLAYERS) {
    const f = s[id], move = moves[id]
    if (move) {
      const { from, jump, overshoot } = move
      const outside = overshoot > 0
      const key = outside ? 'outside' : twin ? 'twin' : jump >= 3.2 ? 'warp' : 'snap'
      const extra = outside ? 1050 + 300 * overshoot : 0
      award(s, f, key, toTens(350 + 350 * jump + extra + (twin ? 500 : 0)))
      f.correction = { from, to: point(f), at: s.networkMs, outside }
      f.longestJump = Math.max(f.longestJump, jump)
    }
    if (before[id]) skillGlitch(s, f, before, events)
  }
}

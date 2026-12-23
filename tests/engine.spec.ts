import { describe, expect, it } from 'vitest'
import { concealed, createInitialState, queueInput as input, startExhibition, startGame, stepGame as step } from '../src/engine'
import { ARENA_RADIUS, AXIS, BRUSH_RADIUS, BUSHES, brushAt, delta, dist, field, fromAngle, offset } from '../src/field'
import { MAX_HP, PARRY_WINDOW_MS, ROUND_DURATION_MS, WAVE_HEIGHT, WAVE_SPEED, WAVE_WINDUP_MS, type GameState } from '../src/types'
import { flight, MAX_PING_MS, PING_SAMPLE_MS, RECEIPT_MS, visibleThrough } from '../src/network'
import { beginAim, KEYS, MOUSE, mouseAim, ORDER, updateAim } from '../src/controls'
import { View } from '../src/camera'
import { award, beforeSync, breakdown, CHAOS_NAMES, displayState, lift, reconcile, RING_EDGE, START_SCORE } from '../src/scoring'

function match() { return startGame(24, '2p') }
function fixedPing(ms: number) {
  const s = match()
  s.currentPingMs = ms
  s.pingTrace = s.pingTrace.map(() => ms)
  return s
}
function close() {
  const s = match()
  Object.assign(s.p1, { x: -1.5, z: 0 })
  Object.assign(s.p2, { x: 1.5, z: 0 })
  return s
}
function advance(start: GameState, n: number, dt: number) {
  let s = start
  for (let i = 0; i < n; i++) s = step(s, dt)
  return s
}

describe('Booth Easy', () => {
  it('is opt-in, and cannot change either local two-player duels or exhibitions', () => {
    expect(startGame(3)).toEqual(startGame(3, '1p', 999, false))
    expect(startGame(3, '2p', 999, true)).toEqual(startGame(3, '2p'))
    expect(startExhibition(3, '1p').easy).toBe(false)
    const both = input(input(startGame(3, '1p', 0, true), 'p1', 'parry'), 'p2', 'parry')
    expect(both.p1.parryActiveUntilMs).toBe(PARRY_WINDOW_MS * 1.25)
    expect(both.p2.parryActiveUntilMs).toBe(PARRY_WINDOW_MS)
    expect(both.p1.cooldown.parry).toBe(both.p2.cooldown.parry)
  })

  it.each(['ranged', 'dash', 'melee'] as const)('aims %s at the visible rival on arrival, preserving full manual direction', skill => {
    for (const easy of [false, true]) {
      const s = startGame(1, '1p', 200, easy)
      s.currentPingMs = 200
      s.pingTrace = s.pingTrace.map(() => 200)
      const sent = input(s, 'p1', skill, -9, 3, { x: -1, z: 0 })
      expect(sent.packets[0].executed).toBe(false)
      Object.assign(sent.p2, offset(sent.p1, 0, 5))
      const arrived = step(sent, 200)
      expect(arrived.p1.angle).toBeCloseTo(easy ? 0 : Math.PI)
    }
  })

  it('does not reveal a hidden target or redirect a movement destination', () => {
    const s = startGame(1, '1p', 0, true)
    Object.assign(s.p2, offset({ x: 0, z: 0 }, BUSHES[0], BRUSH_RADIUS))
    expect(concealed(s, s.p2)).toBe(true)
    expect(input(s, 'p1', 'ranged', s.p2.x, s.p2.z).p1.cast?.angle).toBeCloseTo(s.p1.angle)
    expect(input(s, 'p1', 'move', 3, -2).p1.target).toEqual({ x: 3, z: -2 })
  })

  it('extends protection on a real hit without shifting the first 80 ms precision bonus', () => {
    function impact(at: number, easy: boolean) {
      const s = step(input(startGame(8, '1p', 0, easy), 'p1', 'parry'), at - 1)
      s.p1.parryPingMs = 999
      s.projectiles.push({
        ...offset(s.p1, 0, 1), owner: 'p2', velocity: { x: -9, z: 0 },
        id: s.nextId++, reflectedCount: 0, spawnedAtMs: 0,
      })
      return step(s, 1).p1
    }
    expect(impact(330, false).perfectParries).toBe(1)
    expect(impact(331, false).hp).toBe(MAX_HP - 1)
    expect(impact(412, true).perfectParries).toBe(1)
    expect(impact(413, true).hp).toBe(MAX_HP - 1)
    expect(impact(80, true).points.precision).toBe(450)
    expect(impact(81, true).points.precision).toBe(0)
  })
})

describe('Player activity and network awards', () => {
  it('retains full-mode awards before and after four seconds when the player keeps moving', () => {
    // Same seed with a new target each second, replayed against the previous full-mode build.
    let s = startGame(15)
    const bonuses = []
    for (let i = 0; i < 10; i++) {
      s = step(input(s, 'p1', 'move', Math.cos(i) * 6, Math.sin(i) * 6), 1000)
      for (const e of s.events) {
        if (e.type === 'bonus' && e.owner === 'p1') bonuses.push([e.bonus, e.value])
      }
    }
    expect(s.p1.lastActiveInputMs).toBe(9000)
    expect(bonuses).toEqual([['snap', 1130], ['twin', 1510]])
    expect(breakdown(s.p1).chaos).toBe(2640)
  })

  it('keeps a real 8.7 s teleport visible but unscored after one move and ten seconds idle', () => {
    const s = startGame(15)
    const sent = input(s, 'p1', 'move', s.p1.x + .2, s.p1.z)
    const end = step(sent, 10000)
    expect(end.p1.hasPlayerInput).toBe(true)
    expect(end.p1.lastActiveInputMs).toBe(0)
    expect(end.p1.longestJump).toBeGreaterThan(4)
    expect(breakdown(end.p1).chaos).toBe(0)
    expect(end.events.some(e => e.type === 'bonus' && e.owner === 'p1')).toBe(false)
    expect(advance(sent, 100, 100).p1.points).toEqual(end.p1.points)
  })

  it('includes exactly 4000 ms, gates every chaos key independently, and resumes on the next input', () => {
    const s = step(input(match(), 'p1', 'parry'), 4000)
    award(s, s.p1, 'warp', 1500)
    expect(s.p1.points.warp).toBe(1500)
    const late = input(step(s, 1), 'p2', 'steer', 1, 0)
    for (const key of Object.keys(CHAOS_NAMES) as (keyof typeof CHAOS_NAMES)[]) award(late, late.p1, key, 900)
    expect(breakdown(late.p1).chaos).toBe(1500)
    expect(late.events.some(e => e.type === 'bonus')).toBe(false)
    award(late, late.p2, 'twin', 1230)
    award(late, late.p1, 'combat', 50)
    expect(late.p2.points.twin).toBe(1230)
    expect(late.p1.points.combat).toBe(50)
    const back = input(late, 'p1', 'move', 0, 0)
    award(back, back.p1, 'snap', 1200)
    expect(back.p1.points.snap).toBe(1200)
    expect(back.events.at(-1)).toMatchObject({ type: 'bonus', bonus: 'snap' })
  })

  it('only refreshes on accepted commands, even when their packets are dropped', () => {
    let s = step(input(fixedPing(999), 'p1', 'parry'), 3900)
    s = input(s, 'p1', 'steer', 0, 0)
    s = input(s, 'p1', 'move', s.p1.x, s.p1.z)
    s.p1.cooldown.parry = 9999
    s = input(s, 'p1', 'parry')
    expect(s.p1.lastActiveInputMs).toBe(0)
    s.rngState = 7
    s = input(s, 'p1', 'ranged')
    expect(s.packets.at(-1)?.dropped).toBe(true)
    expect(s.p1.lastActiveInputMs).toBe(3900)
    expect(input(step(s, 1), 'p1', 'ranged').p1.lastActiveInputMs).toBe(3900)
  })
})

describe('Ring duel • deterministic network', () => {
  it('starts in opposite corners with no commands before play', () => {
    const s = createInitialState()
    expect(s.p1.x).toBeLessThan(0)
    expect(s.p1.z).toBeGreaterThan(0)
    expect(s.p2.x).toBe(-s.p1.x)
    expect(s.p2.z).toBe(-s.p1.z)
    expect(input(s, 'p1', 'parry').packets).toHaveLength(0)
  })
  it('counts only accepted input, even if the first command is lost in transit', () => {
    let s = fixedPing(999)
    s = input(s, 'p1', 'move', NaN, 0)
    s = input(s, 'p1', 'move', s.p1.x, s.p1.z)
    s = input(s, 'p1', 'steer', 0, 0)
    s.p1.cooldown.parry = 2000
    s = input(s, 'p1', 'parry')
    expect(s.p1.hasPlayerInput).toBe(false)
    expect(input(s, 'p1', 'move', 0, 0).p1.hasPlayerInput).toBe(true)
    expect(s.p1.hasPlayerInput).toBe(false)
    const lossy = fixedPing(999)
    lossy.rngState = 7
    const sent = input(lossy, 'p2', 'ranged')
    expect(sent.packets[0].dropped).toBe(true)
    expect(sent.p2.hasPlayerInput).toBe(true)
    expect(sent.p1.hasPlayerInput).toBe(false)
    expect(step(startGame(7), 5000).p2.hasPlayerInput).toBe(false)
  })
  it('moves freely in x and z after delivery without mutating the input', () => {
    const a = match(), p = input(a, 'p1', 'move', .1, -1)
    const b = step(p, p.packets[0].latencyMs)
    expect(b.p1.x).toBe(a.p1.x)
    expect(b.events.map(e => e.type)).toEqual(['move-executed'])
    expect(step(b, 1200).p1).toMatchObject({ x: .1, z: -1 })
    expect(a).toEqual(match())
    expect(p.packets[0].executed).toBe(false)
  })
  it('clips every destination on the circular rim without damaging either duelist', () => {
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8
      const s = step(input(match(), 'p1', 'move', Math.cos(a) * 90, Math.sin(a) * 90), 3800)
      expect(Math.hypot(s.p1.x, s.p1.z)).toBeCloseTo(ARENA_RADIUS, 6)
      expect(s.p1.hp + s.p2.hp).toBe(MAX_HP * 2)
    }
  })
  it('does not move early or get stuck on delayed key release', () => {
    let s = fixedPing(999)
    s = input(s, 'p1', 'steer', 1, 0)
    s = input(step(s, 250), 'p1', 'steer', 0, 0)
    expect(step(s, 748).p1.x).toBe(match().p1.x)
    expect(step(s, 2000).p1.x - match().p1.x).toBeCloseTo(5.8 * .25, 7)
  })
  it('replays irregular peaks and recoveries independent of frame rate and player activity', () => {
    const a = match(), trace = a.pingTrace
    expect(trace).toEqual(startGame(a.seed).pingTrace)
    expect(trace).not.toEqual(startGame(25, '2p').pingTrace)
    const first = trace.findIndex(v => v > 150)
    expect(first).toBeGreaterThan(0)
    expect(trace.slice(first).some(v => v < 60)).toBe(true)
    expect(new Set(trace).size).toBeGreaterThan(50)
    for (const fps of [60, 144]) {
      let s = a
      for (let t = 1; t <= 44; t++) {
        if (fps === 60) s = input(s, 'p1', 'steer', 0, 0)
        s = advance(s, fps, 1000 / fps)
        expect(s.currentPingMs).toBe(trace[Math.floor(t * 1000 / PING_SAMPLE_MS)])
        expect(s.elapsedMs).toBe(visibleThrough(trace, t * 1000))
      }
    }
  })
  it('varies the timing of the first major spike but puts it inside the opening duel', () => {
    const arrivals = new Set<number>()
    for (let seed = 1; seed <= 60; seed++) {
      const trace = startGame(seed).pingTrace
      const first = trace.findIndex(ping => ping >= 500) * PING_SAMPLE_MS
      expect(first).toBeGreaterThanOrEqual(1500)
      expect(first).toBeLessThan(3000)
      arrivals.add(first)
    }
    expect(arrivals.size).toBeGreaterThan(3)
  })
  it('caps every spike and input, including both sides of odd round-trip delays', () => {
    for (const limit of [1, 35, 121, 437, 999]) {
      let s = startGame(24, '2p', limit)
      expect(Math.max(...s.pingTrace)).toBeLessThanOrEqual(limit)
      for (let i = 0; i < 180; i++) {
        const a = input(input(s, 'p1', 'steer', 0, 0), 'p2', 'steer', 0, 0)
        expect(a.packets.slice(-2).map(p => p.latencyMs)).toEqual([s.currentPingMs, s.currentPingMs])
        s = step(a, 240)
        expect(s.networkMs - s.elapsedMs).toBeLessThanOrEqual(Math.floor(limit / 2))
      }
    }
    expect(startGame(1, '1p', -5).maxPingMs).toBe(0)
    expect(startGame(1, '1p', 3000).maxPingMs).toBe(MAX_PING_MS)
    expect(startGame(1, '1p', NaN).maxPingMs).toBe(MAX_PING_MS)
    const q = input(fixedPing(999), 'p1', 'parry')
    expect(q.packets[0].executeAtMs).toBe(500)
    expect(step(q, 998).p1.parryActiveUntilMs).toBe(-1)
    expect(step(q, 999).events[0].type).toBe('parry-start')
  })
  it('allows zero delay without loss, skipped windups or replayed commands', () => {
    const s = startGame(203, '2p', 0)
    expect(s.pingTrace.every(v => v === 0)).toBe(true)
    const q = input(s, 'p1', 'ranged')
    expect(q.packets[0]).toMatchObject({ executed: true, latencyMs: 0, dropped: false })
    expect(q.p1.cast?.start).toBe(0)
    expect(step(q, WAVE_WINDUP_MS - 1).projectiles).toHaveLength(0)
    const shot = step(q, WAVE_WINDUP_MS)
    expect(shot.events.map(e => e.type)).toEqual(['ranged-fired'])
    expect(shot.elapsedMs).toBe(shot.networkMs)
  })
  it('holds stale updates, catches up without losing collisions and never rewinds', () => {
    const s = fixedPing(40)
    s.pingTrace = s.pingTrace.map((v, i) => i >= 3 && i < 7 ? 999 : v)
    const shot = input(s, 'p1', 'ranged')
    const stalled = step(shot, 900)
    expect(stalled.elapsedMs).toBe(449)
    expect(stalled.networkMs).toBe(900)
    expect(stalled.p2.hp).toBe(MAX_HP)
    const recovered = step(stalled, 170)
    expect(recovered.hitStopMs).toBeGreaterThan(0)
    expect(recovered.elapsedMs).toBe(recovered.events.find(e => e.type === 'damage')?.atMs)
    expect(step(recovered, recovered.hitStopMs + 1).elapsedMs).toBe(1051)
    expect(recovered.p2.hp).toBe(MAX_HP - 1)
    expect(recovered.events.filter(e => e.type === 'damage')).toHaveLength(1)
    expect(step(recovered, 300).p2.hp).toBe(recovered.p2.hp)
    expect(visibleThrough(s.pingTrace, 1071)).toBe(1051)
  })
  it('discards late movement packets after a newer stop reaches the server first', () => {
    const s = fixedPing(999)
    s.pingTrace = s.pingTrace.map((v, i) => i === 0 ? v : 40)
    const go = step(input(s, 'p1', 'steer', 1, 0), 150)
    const stop = input(go, 'p1', 'steer', 0, 0)
    expect(stop.packets[1].executeAtMs).toBeLessThan(stop.packets[0].executeAtMs)
    const after = step(stop, 2000)
    expect(after.p1.x).toBe(s.p1.x)
    expect(after.p1.walking).toBe(false)
  })
  it('uses the same changing connection and return delay for the AI', () => {
    const s = startGame(24, '1p', 307)
    const played = step(s, 12500)
    const commands = played.events.filter(e => e.owner === 'p2' && e.type === 'packet-sent')
    expect(commands.some(e => e.value! > 100)).toBe(true)
    expect(commands.every(e => e.value! <= 307)).toBe(true)
    expect(played.pingTrace).toEqual(startGame(24, '2p', 307).pingTrace)
  })
  it('chains close strikes and uses dash through the same command queue in solo play', () => {
    const solo = step(startGame(1, '1p', 0), 15000)
    const bot = solo.events.filter(e => e.owner === 'p2')
    expect(bot.some(e => e.type === 'melee-slash' && e.value === 3)).toBe(true)
    expect(bot.some(e => e.type === 'packet-sent' && e.kind === 'dash')).toBe(true)
    expect(bot.some(e => e.type === 'dash')).toBe(true)
  })
  it('reports the observed wait, prioritizing skills over move orders for that player only', () => {
    let s = input(fixedPing(700), 'p1', 'ranged')
    s = input(step(s, 190), 'p1', 'move', 5, 0)
    expect(flight(s, 'p1')).toMatchObject({ status: 'waiting', ms: 190, packet: { kind: 'ranged' } })
    expect(flight(s, 'p2')).toBeNull()
    s = step(s, 510)
    expect(flight(s, 'p1')).toMatchObject({ status: 'delay', ms: 700 })
    expect(flight(step(s, RECEIPT_MS + 190), 'p1')).toBeNull()
    expect(flight(input(fixedPing(0), 'p1', 'parry'), 'p1')).toBeNull()
  })
  it('reports a loss only when the packet breaks and protects the next input', () => {
    let s = fixedPing(750)
    for (let i = 0; i < 70; i++) {
      s = input(s, 'p1', 'steer', 1, 0)
      if (s.packets.at(-1)!.dropped) break
    }
    expect(s.events.map(e => e.type)).toEqual(['packet-sent'])
    const p = s.packets.at(-1)!
    expect(p.dropped).toBe(true)
    expect(flight(step(s, 749), 'p1')?.status).toBe('waiting')
    expect(flight(step(s, 750), 'p1')).toMatchObject({ status: 'lost', ms: 750 })
    s = input(s, 'p1', 'steer', 0, 1)
    expect(s.packets.at(-1)!.dropped).toBe(false)
    expect(step(s, p.latencyMs - 1).events.some(e => e.type === 'packet-dropped')).toBe(false)
    const b = step(s, p.latencyMs)
    expect(b.events.filter(e => e.type === 'packet-dropped')).toHaveLength(1)
    expect(b.events.at(-1)?.type).toBe('move-executed')
    expect(step(b, 1).events).toHaveLength(0)
  })
  it('replays AI, combat and hit stops identically with different render deltas', () => {
    const s = input(startGame(544), 'p1', 'ranged')
    const small = advance(s, 1000, 15)
    const big = step(s, 15000)
    expect({ ...small, events: [] }).toEqual({ ...big, events: [] })
    expect(big.events.some(e => e.owner === 'p2' && e.type === 'packet-sent')).toBe(true)
    expect(big.p2.distance).toBeGreaterThan(2)
  })
})

describe('Delayed combat', () => {
  it('has windup, a forward lunge, hit stop and a buffered follow-up', () => {
    let s = step(input(close(), 'p1', 'melee'), 85)
    expect(s.p1.cast?.kind).toBe('melee')
    expect(s.p2.hp).toBe(MAX_HP)
    s = step(s, 75)
    expect(s.p2.hp).toBe(MAX_HP - 1)
    expect(s.p1.x).toBeGreaterThan(-.25)
    expect(s.hitStopMs).toBeGreaterThan(0)
    expect(step(s, s.hitStopMs).elapsedMs).toBe(s.elapsedMs)
    s = input(step(s, 295), 'p1', 'melee')
    s = step(s, 100)
    expect(s.p1.buffer?.kind).toBe('melee')
    s = step(s, 200)
    expect(s.p1.chain).toBe(2)
    s = step(input(step(s, 240), 'p1', 'melee'), 310)
    expect(s.p1.chain).toBe(3)
    expect(s.p2.hp).toBe(MAX_HP - 4)
    expect(s.callouts).toHaveLength(0)
  })
  it('can whiff a directed strike and counter a lunge with parry', () => {
    const miss = step(input(close(), 'p1', 'melee', -5, 0), 350)
    expect(miss.p2.hp).toBe(MAX_HP)
    const counter = step(input(input(close(), 'p2', 'parry'), 'p1', 'melee'), 350)
    expect(counter.p2.hp).toBe(MAX_HP)
    expect(counter.p2.perfectParries).toBe(1)
    expect(counter.p1.x).toBeLessThan(-1.5)
  })
  it('reflects missiles toward the caster', () => {
    let s = step(input(match(), 'p2', 'ranged'), 710)
    s = step(input(s, 'p1', 'parry'), 300)
    expect(s.p1.perfectParries).toBe(1)
    expect(s.projectiles[0]).toMatchObject({ owner: 'p1', reflectedCount: 1 })
    const hit = step(s, 950)
    expect(hit.p2.hp).toBe(MAX_HP - 1)
    expect(hit.callouts.some(c => /[-−]\d/.test(c.text))).toBe(false)
  })
  it('can cut an incoming missile with a slash', () => {
    const s = step(input(step(input(match(), 'p2', 'ranged'), 490), 'p1', 'melee'), 600)
    expect(s.p1.score).toBe(START_SCORE + 40)
    expect(s.callouts.map(c => c.text)).toContain('CUT +40')
    expect(s.p1.hp).toBe(MAX_HP)
  })
  it('misses after a sidestep, with no homing after release', () => {
    const s = step(input(step(input(match(), 'p2', 'ranged'), 300), 'p1', 'move', -4.7, -.9), 1700)
    expect(s.p1.hp).toBe(MAX_HP)
    expect(s.p1.score).toBe(START_SCORE)
  })
  it('allows a 999ms parry and scores for it', () => {
    const s = fixedPing(999)
    Object.assign(s.p1, field(-6))
    Object.assign(s.p2, field(6))
    const a = step(input(s, 'p1', 'ranged'), 1170)
    const b = step(input(a, 'p2', 'parry'), 1300)
    expect(b.p2.maxPingParried).toBe(999)
    expect(b.p2.points.precision).toBe(450)
    expect(b.p2.score).toBe(START_SCORE + 120 + 450)
  })
  it('respects cooldowns and one-shot events', () => {
    const a = input(match(), 'p1', 'parry')
    const b = input(a, 'p1', 'parry')
    expect(b.events).toEqual([])
    expect(b.packets).toHaveLength(1)
    expect(input(step(b, 200), 'p1', 'parry').events).toEqual([])
  })
  it('ends on knockout and freezes input', () => {
    const s = close()
    s.p2.hp = 1
    const b = step(input(s, 'p1', 'melee'), 5000)
    expect(b).toMatchObject({ winReason: 'ko', winner: 'p1' })
    expect(input(b, 'p1', 'steer', 1, 1).events).toHaveLength(0)
    expect(step(b, 20).events).toHaveLength(0)
  })
  it('pays exactly one 2,000 point bonus to the killer before deciding the winner', () => {
    const s = close()
    s.p1.hp = 1
    s.p1.points.snap = 1600
    s.p2.hp = 6
    const result = step(input(s, 'p2', 'ranged'), 1200)
    expect(result).toMatchObject({ status: 'ended', winner: 'p2', winReason: 'ko' })
    expect(result.events.filter(e => e.bonus === 'ko')).toMatchObject([{ owner: 'p2', value: 2000 }])
    expect(result.p1.points.ko).toBe(0)
    expect(breakdown(result.p2)).toEqual({ combat: 50, ko: 2000, highlights: 0, chaos: 0, health: 300 })
    expect(step(result, 5000).p2.score).toBe(2350)
  })
  it('uses the total at timeout and never breaks a tie on health alone', () => {
    const s = startGame(6, '2p', 0)
    expect(step(s, ROUND_DURATION_MS)).toMatchObject({ winReason: 'timeout', winner: 'draw' })
    s.p2.hp = 4
    s.p2.points.combat = 300
    expect(step(s, ROUND_DURATION_MS).winner).toBe('draw')
    s.p2.points.snap = 150
    s.p2.points.rally = 250
    const result = step(s, ROUND_DURATION_MS)
    expect(result).toMatchObject({ winReason: 'timeout', winner: 'p2' })
    expect(result.p2.score).toBe(900)
    expect(breakdown(result.p2)).toEqual({ combat: 300, ko: 0, highlights: 250, chaos: 150, health: 200 })
  })
  it('awards the win and clutch bonus to the first lethal attacker even when behind on points', () => {
    const s = close()
    s.p1.hp = 2
    s.p2.hp = 1
    s.p2.points.outside = 4000
    const next = input(input(s, 'p1', 'melee'), 'p2', 'melee')
    const end = step(next, 500)
    expect(end.p2.hp).toBe(0)
    expect(end.p1.hp).toBe(2)
    expect(end.p1.points.clutch).toBe(900)
    expect(end.p1.score).toBe(60 + 2000 + 900 + 100)
    expect(end.p2.score).toBe(4000)
    expect(end).toMatchObject({ status: 'ended', winner: 'p1', winReason: 'ko' })
    expect(end.events.filter(e => e.type === 'match-end')).toHaveLength(1)
    expect(end.events.at(-1)?.atMs).toBe(end.events.find(e => e.type === 'damage')?.atMs)
    expect(step(end, 2000).events).toEqual([])
  })
  it('counts a knockout on the last millisecond even if the final scores are tied', () => {
    const s = step(fixedPing(0), ROUND_DURATION_MS - 85) // first cleave takes 85 ms
    Object.assign(s.p1, { x: -1, z: 0, hp: 1 })
    Object.assign(s.p2, { x: 1, z: 0 })
    s.p1.points.outside = 2560
    const end = step(input(s, 'p2', 'melee'), 85)
    expect(end.p1.score).toBe(end.p2.score)
    expect(end).toMatchObject({ remainingMs: 0, winReason: 'ko', winner: 'p2' })
  })
  it('rewards a return volley on the same wave, not the first reflection', () => {
    const s = startGame(6, '2p', 0)
    let duel = step(input(s, 'p1', 'ranged'), 700)
    duel = step(input(duel, 'p2', 'parry'), 500)
    expect(duel.p2.points.rally).toBe(0)
    expect(duel.projectiles[0].reflectedCount).toBe(1)
    duel = step(input(duel, 'p1', 'parry'), 260)
    expect(duel.p1.points.rally).toBe(250)
    expect(duel.p1.points.precision).toBe(0)
    expect(duel.projectiles[0].reflectedCount).toBe(2)
  })
  it('cannot farm a point-blank volley by leaving both parry windows open', () => {
    const s = startGame(41, '2p', 0)
    Object.assign(s.p1, { x: -.66, z: 0 })
    Object.assign(s.p2, { x: .66, z: 0 })
    const shot = step(input(s, 'p1', 'ranged'), 124)
    const duel = step(input(input(shot, 'p1', 'parry'), 'p2', 'parry'), 230)
    expect(duel.events.filter(e => e.type === 'parry-reflect')).toHaveLength(2)
    expect(duel.p1.points).toMatchObject({ combat: 70, rally: 250 })
    expect(duel.p2.points).toMatchObject({ combat: 70, rally: 0 })
    expect(duel.projectiles[0].reflectedCount).toBe(2)
    expect(duel.p1.perfectParries + duel.p2.perfectParries).toBe(2)
  })
  it('plays a complete solo round without any player inputs', () => {
    const s = step(startGame(99), 48000)
    expect(s.status).toBe('ended')
    expect(s.elapsedMs).toBeLessThanOrEqual(ROUND_DURATION_MS)
    expect(s.p2.points.combat).toBeGreaterThan(0)
  })
})

describe('Visible network corrections', () => {
  function sprint(seed: number, limit: number) {
    // Reproduce a lost snapshot midway through a low-ping dash, independently
    // of how a random connection schedules its first burst.
    const game = startGame(seed, '2p', limit)
    game.pingTrace = game.pingTrace.map((_, i) => Math.min(limit, i < 44 ? 40 : 999))
    game.currentPingMs = game.pingTrace[0]
    const s = step(game, 5300)
    const runner = step(input(s, 'p1', 'steer', 1, 0), 1210)
    return input(runner, 'p1', 'dash', undefined, undefined, { x: 1, z: 0 })
  }
  it('shows a high-ping rim dash even without a coincident outage, then corrects and pays once', () => {
    const game = fixedPing(999)
    Object.assign(game.p1, { x: 12.5, z: 0 })
    const launch = input(game, 'p1', 'dash', 18, 0)
    expect(step(launch, 998).p1.edgeRun).toBeNull()
    const airborne = step(launch, 1299)
    expect(displayState(airborne).p1.x).toBeGreaterThan(RING_EDGE)
    expect(airborne.p1.x).toBeLessThanOrEqual(ARENA_RADIUS)
    expect(airborne.p1.points.outside).toBe(0)
    const landed = step(airborne, 350)
    expect(landed.p1.edgeRun).toBeNull()
    expect(landed.p1.correction?.outside).toBe(true)
    expect(landed.events.filter(e => e.bonus === 'outside')).toHaveLength(1)
    expect(landed.p1.points.outside).toBeGreaterThan(0)
    expect(step(landed, 1200).p1.points.outside).toBe(landed.p1.points.outside)
    expect(advance(launch, 100, 16).p1.points).toEqual(landed.p1.points)
  })
  it.each([[399, 12.5, 18], [999, 12.5, 0], [999, 0, 18]])(
    'keeps low-ping, inward and central dashes on the platform (%i ms from %i toward %i)', (ping, x, target) => {
      const s = fixedPing(ping)
      Object.assign(s.p1, { x, z: 0 })
      const dash = input(s, 'p1', 'dash', target, 0)
      expect(step(dash, ping + 200).p1.edgeRun).toBeNull()
      expect(step(dash, ping + 900).p1.points.outside).toBe(0)
    })
  it('lets a genuine gap carry the displayed fighter off the ring without moving the hitbox', () => {
    const moving = sprint(6, 999)
    const before = step(moving, 570)
    const shown = displayState(before)
    expect(Math.hypot(shown.p1.x, shown.p1.z)).toBeGreaterThan(RING_EDGE)
    expect(Math.hypot(before.p1.x, before.p1.z)).toBeLessThan(ARENA_RADIUS)
    expect(before.p1.points.outside).toBe(0)
    const view = new View(1440, 900)
    view.follow(moving, 10, true)
    view.follow(shown, 16)
    const screen = view.project(shown.p1, lift(shown.p1) + 2.62)
    expect(screen.x).toBeLessThan(view.width - 70)
    expect(screen.y).toBeGreaterThan(90)
    const after = step(before, 20)
    expect(after.p1.correction?.outside).toBe(true)
    expect(after.p1.points.outside).toBeGreaterThan(500)
    expect(after.p1.longestJump).toBeGreaterThan(8)
    expect(step(after, 650).p1.points.outside).toBe(after.p1.points.outside)
    expect(advance(moving, 60, 10).p1.points).toEqual(step(moving, 600).p1.points)
    expect(advance(moving, 36, 1000 / 60).p1.points).toEqual(step(moving, 600).p1.points)
    expect(before.p1.points.outside).toBe(0)
  })
  it('awards bigger, visible corrections more, without farming on consecutive ticks', () => {
    const s = step(input(match(), 'p1', 'steer', 1, 0), 1)
    const jump = (distance: number) => {
      const before = beforeSync(s, true)
      before.p1 = offset(s.p1, 0, distance)
      reconcile(s, before, true)
    }
    s.networkMs = 700
    jump(1)
    expect(s.events).toHaveLength(0)
    jump(2)
    const small = s.p1.points.snap
    expect(small).toBe(1050)
    jump(4)
    expect(s.p1.points.snap).toBe(small)
    expect(s.p1.points.warp).toBe(0)
    s.networkMs += 1300
    jump(4)
    expect(s.p1.points.warp).toBe(1750)
    expect(breakdown(s.p1).chaos).toBe(2800)
    expect(s.events.map(e => e.bonus)).toEqual(['snap', 'warp'])
  })
  it('gives no bonus for ping alone or ordinary movement and dashes on a stable link', () => {
    const idle = step(startGame(6, '2p', 999), 46000)
    expect(idle.p1.score).toBe(START_SCORE)
    expect(idle.p2.score).toBe(START_SCORE)
    expect(step(sprint(6, 0), 2500).p1.correction).toBeNull()
    expect(step(sprint(6, 85), 2500).p1.correction).toBeNull()
  })
})

describe('Network chaos scoring and scoreboard events', () => {
  // Batch server ticks 450–900 in the update received at local time 920.
  function congested(end = 6) {
    const s = fixedPing(40)
    s.pingTrace = s.pingTrace.map((v, i) => i >= 3 && i < end ? 999 : v)
    return s
  }
  it('credits both sides for a twin blink once, independent of the display frame rate', () => {
    const a = step(congested(), 445)
    const b = input(input(a, 'p1', 'steer', 1, 0), 'p2', 'steer', -1, 0)
    const early = step(b, 474)
    expect(early.p1.score).toBe(START_SCORE)
    const sync = step(early, 1)
    expect(sync.events.filter(e => e.type === 'bonus')).toMatchObject([
      { owner: 'p1', bonus: 'twin', value: 1730 },
      { owner: 'p2', bonus: 'twin', value: 1730 },
    ])
    for (const id of ['p1', 'p2'] as const) {
      expect(sync[id].score).toBe(START_SCORE + 1730)
      expect(advance(b, 19, 25)[id].points).toEqual(step(b, 475)[id].points)
    }
    expect(step(sync, 1).events).toEqual([])
    expect(b.p1.points.twin).toBe(0)
  })
  it('shows both corrections but only awards the active side of a twin blink', () => {
    const s = input(match(), 'p1', 'steer', 1, 0)
    const before = beforeSync(s, true)
    s.p1.x += 2
    s.p2.x -= 2
    reconcile(s, before, true)
    expect(s.p1.correction).not.toBeNull()
    expect(s.p2.correction).not.toBeNull()
    expect(s.events.filter(e => e.type === 'bonus')).toMatchObject([{ owner: 'p1', bonus: 'twin', value: 1550 }])
    expect(breakdown(s.p2).chaos).toBe(0)
    expect(breakdown(input(s, 'p2', 'melee').p2).chaos).toBe(0)
  })
  it('keeps hidden opponents out of twin blinks and ghost slashes', () => {
    for (const [visibleBefore, visibleAfter] of [[false, true], [true, false]]) {
      const s = input(input(match(), 'p1', 'steer', 1, 0), 'p2', 'steer', -1, 0)
      const before = beforeSync(s, visibleBefore)
      s.p1.x += 2
      s.p2.x -= 2
      s.events.push({ type: 'damage', x: 0, z: 0, owner: 'p2', kind: 'melee', atMs: 200 })
      reconcile(s, before, visibleAfter)
      expect(s.p1.points.snap).toBe(1050)
      expect(s.p1.points.twin + s.p1.points.phantom + breakdown(s.p2).chaos).toBe(0)
    }
  })
  it('counts a frozen wave once when the feed resumes, never for raw ping alone', () => {
    const a = input(congested(7), 'p1', 'ranged')
    const paused = step(a, 948)
    expect(paused.p1.score).toBe(START_SCORE)
    const resumed = step(paused, 1)
    expect(resumed.events).toMatchObject([{ type: 'bonus', owner: 'p1', bonus: 'freeze', value: 1460 }])
    const hit = step(resumed, 600)
    expect(breakdown(hit.p1)).toMatchObject({ combat: 50, chaos: 1460 })
    expect(breakdown(step(input(fixedPing(999), 'p1', 'ranged'), 2000).p1).chaos).toBe(0)
  })
  it('distinguishes a warp shot from a freeze and counts the actual hit exactly once', () => {
    const sync = step(input(congested(), 'p1', 'ranged'), 920)
    expect(sync.p2.hp).toBe(MAX_HP - 1)
    expect(sync.p1.points).toMatchObject({ skip: 1250, freeze: 0, combat: 50 })
    expect(sync.p1.score).toBe(START_SCORE + 1250 + 50)
    expect(sync.events.filter(e => e.bonus)).toMatchObject([{ owner: 'p1', bonus: 'skip', value: 1250 }])
  })
  it('pays a lag burst only for distinct skills released together in a catch-up', () => {
    const a = step(congested(), 445)
    const shot = input(a, 'p1', 'ranged')
    const double = input(shot, 'p1', 'parry')
    expect(step(double, 475).p1.points.burst).toBe(1400)
    expect(step(input(shot, 'p1', 'ranged'), 475).p1.points.burst).toBe(0)
    const clean = step(input(input(fixedPing(40), 'p1', 'ranged'), 'p1', 'parry'), 1200)
    expect(breakdown(clean.p1).chaos).toBe(0)
  })
  it('settles a ghost slash and a snapback on the lethal tick, then freezes the score', () => {
    const s = congested()
    Object.assign(s.p1, { x: -2.05, z: 0 })
    Object.assign(s.p2, { x: 2.05, z: 0, hp: 1 })
    s.p2.points.combat = 2500
    const final = step(input(step(s, 445), 'p1', 'melee', 2, 0), 600)
    expect(final).toMatchObject({ status: 'ended', winner: 'p1', winReason: 'ko', elapsedMs: 550 })
    expect(final.events.slice(-4).map(e => e.bonus ?? e.type)).toEqual(['damage', 'snap', 'phantom', 'match-end'])
    expect(final.p1.points).toMatchObject({ combat: 60, ko: 2000, snap: 820, phantom: 1790 })
    expect(breakdown(final.p1).chaos).toBe(2610)
    expect(final.p1.score).toBe(5170)
    expect(step(final, 2000).p1.score).toBe(final.p1.score)
  })
})

describe('Round arena and cover', () => {
  it('lets both duelists run through the former sentry positions unharmed', () => {
    let s = match()
    for (const [id, sign] of [['p1', -1], ['p2', 1]] as const) {
      const p = field(13 * sign)
      s = input(s, id, 'move', p.x, p.z)
    }
    s = step(s, 8000)
    for (const f of [s.p1, s.p2]) {
      expect(Math.hypot(f.x, f.z)).toBeCloseTo(13)
      expect(f.hp).toBe(MAX_HP)
    }
    expect(s.events.some(e => e.type === 'damage')).toBe(false)
  })
  it('respects the full circular boundary on dash and melee knockback', () => {
    const s = match()
    Object.assign(s.p1, { x: 11.1, z: 0 })
    Object.assign(s.p2, { x: 13.48, z: 0 })
    const b = step(input(s, 'p1', 'melee'), 300)
    expect(b.p2.x).toBeCloseTo(ARENA_RADIUS)
    const d = step(input(b, 'p2', 'dash', undefined, undefined, { x: 1, z: 0 }), 400)
    expect(d.p2.x).toBeCloseTo(ARENA_RADIUS)
  })
  it('delays dash, follows the supplied direction and respects recovery', () => {
    const a = input(match(), 'p1', 'dash', undefined, undefined, { x: 0, z: -1 })
    const b = step(a, a.packets[0].latencyMs)
    expect(b.p1.z).toBe(a.p1.z)
    expect(b.events[0].type).toBe('dash')
    const c = step(b, 145)
    expect(c.p1.x).toBeCloseTo(a.p1.x)
    expect(c.p1.z).toBeCloseTo(a.p1.z - 3.15)
    expect(input(c, 'p1', 'dash').events).toHaveLength(0)
  })
  it('defines four distinct patches, including the wrap at ±π', () => {
    for (const [i, a] of BUSHES.entries()) {
      expect(brushAt(fromAngle(a, BRUSH_RADIUS))).toBe(i)
      expect(brushAt(fromAngle(a, BRUSH_RADIUS - 1.3))).toBe(-1)
    }
    expect(brushAt(fromAngle(Math.PI, BRUSH_RADIUS))).toBe(brushAt(fromAngle(-Math.PI, BRUSH_RADIUS)))
    expect(brushAt({ x: 0, z: 0 })).toBe(-1)
  })
  it('keeps both players fully visible and targetable at every former patch in local play', () => {
    const s = match()
    for (let i = 0; i < BUSHES.length; i++) {
      Object.assign(s.p1, fromAngle(BUSHES[i], BRUSH_RADIUS))
      Object.assign(s.p2, fromAngle(BUSHES[(i + 1) % BUSHES.length], BRUSH_RADIUS))
      expect(concealed(s, s.p1)).toBe(false)
      expect(concealed(s, s.p2)).toBe(false)
      const shot = beginAim(s, 'p1', 'KeyH')
      expect(shot.angle).toBeCloseTo(Math.atan2(s.p2.z - s.p1.z, s.p2.x - s.p1.x))
    }
  })
  it('keeps solo cover tied to server positions even while the display overshoots the grass', () => {
    const s = startGame(24, '1p')
    Object.assign(s.p1, fromAngle(BUSHES[0], BRUSH_RADIUS), { vx: 28 })
    s.staleMs = 300
    const shown = displayState(s)
    expect(brushAt(shown.p1)).toBe(-1)
    expect(concealed(shown, shown.p1)).toBe(true)
    expect(concealed(s, s.p1)).toBe(true)
    const attack = step(input(s, 'p1', 'ranged'), 150)
    expect(concealed(attack, attack.p1)).toBe(false)
  })
  it('breaks assisted aim in brush and reveals attackers only after command delivery', () => {
    const s = startGame(24, '1p')
    Object.assign(s.p2, fromAngle(BUSHES[0], BRUSH_RADIUS))
    expect(concealed(s, s.p2)).toBe(true)
    const sight = beginAim(s, 'p1', 'KeyH')
    expect(sight.angle).toBe(s.p1.angle)
    const fired = step(input(s, 'p1', 'ranged'), 310)
    expect(Math.atan2(fired.projectiles[0].velocity.z, fired.projectiles[0].velocity.x)).toBeCloseTo(s.p1.angle)
    const q = input(s, 'p2', 'melee')
    expect(concealed(q, q.p2)).toBe(true)
    const b = step(q, 270)
    expect(concealed(b, b.p2)).toBe(false)
    Object.assign(s.p1, offset(s.p2, 0, .94))
    expect(concealed(s, s.p2)).toBe(false)
  })
  it('keeps prediction markers out of state and never auto-aims at hidden prey', () => {
    const s = startGame(4)
    Object.assign(s.p1, fromAngle(BUSHES[1], BRUSH_RADIUS))
    const b = step(s, 1800)
    expect(b.p2.ai!.lastSeen).toEqual(s.p2.ai!.lastSeen)
    expect(b.events.filter(e => e.owner === 'p2' && e.kind === 'ranged')).toHaveLength(0)
  })
})

describe('Keyboard and follow camera', () => {
  it('turns towards the aim direction along the short arc on either side of ±π', () => {
    for (const sign of [-1, 1]) {
      const from = sign * (Math.PI - .1), to = -from
      expect(delta(from, to)).toBeCloseTo(.2 * sign)
      expect(delta(from + delta(from, to) / 2, to)).toBeCloseTo(.1 * sign)
    }
  })
  it('keeps both control sets and the four ability slots in the selected order', () => {
    expect(ORDER).toEqual(['ranged', 'melee', 'dash', 'parry'])
    expect(ORDER.map(k => KEYS.p1[k][0])).toEqual(['KeyH', 'KeyJ', 'KeyK', 'KeyL'])
    expect(ORDER.map(k => MOUSE[k][0])).toEqual(['KeyQ', 'KeyW', 'KeyE', 'KeyR'])
    const p1 = new Set(Object.values(KEYS.p1).flat())
    expect(Object.values(KEYS.p2).flat().some(k => p1.has(k))).toBe(false)
  })
  it('projects and picks the same points across yaw, zoom and camera travel', () => {
    const v = new View(1366, 768), s = startGame()
    for (let j = 0; j < 24; j++) {
      Object.assign(s.p1, fromAngle(j * Math.PI / 12, 11))
      v.manual = .76 + j * .024
      v.follow(s, 16, true)
      const target = offset(s.p1, j * .93, 3.63), p = v.project(target)
      expect(dist(v.pick(p.x, p.y), target)).toBeLessThan(1e-8)
    }
  })
  it('projects the mouse onto the wave plane and locks a straight release through latency', () => {
    const s = fixedPing(235)
    const view = new View(1280, 720)
    view.manual = 1.23
    view.follow(s, 20, true)
    view.yaw = .14
    const at = { x: 1, z: 2.28 }
    const cursor = view.project(at, WAVE_HEIGHT)
    const { target, angle } = mouseAim(s, view, cursor, 'ranged')
    expect(dist(target, at)).toBeLessThan(1e-9)
    const q = input(input(s, 'p1', 'steer', 0, 1), 'p1', 'ranged', target.x, target.z, fromAngle(angle))
    const b = step(q, 235 + WAVE_WINDUP_MS)
    const wave = b.projectiles[0]
    expect(Math.atan2(wave.velocity.z, wave.velocity.x)).toBeCloseTo(angle, 9)
    expect(Math.hypot(wave.velocity.x, wave.velocity.z)).toBeCloseTo(WAVE_SPEED)
    expect(mouseAim(s, view, view.project(s.p2, 1.5), 'ranged').target).toEqual({ x: s.p2.x, z: s.p2.z })
  })
  it('keeps the wave speed independent of ping and prevents a concealed target snap', () => {
    const s = fixedPing(999)
    s.mode = '1p'
    Object.assign(s.p2, fromAngle(BUSHES[0], BRUSH_RADIUS))
    const view = new View(1280, 720)
    view.follow(s, 0, true)
    const cursor = view.project(s.p2, 1.65)
    const aim = mouseAim(s, view, cursor, 'ranged')
    expect(dist(aim.target, s.p2)).toBeGreaterThan(.4)
    const p = step(input(s, 'p1', 'ranged'), 999 + WAVE_WINDUP_MS).projectiles[0]
    expect(Math.hypot(p.velocity.x, p.velocity.z)).toBeCloseTo(WAVE_SPEED)
  })
  it('accepts eight headings and continuous trim, preserving direction through delay', () => {
    const s = match(), a = beginAim(s, 'p1', 'KeyH')
    expect(updateAim(a, s, 'p1', new Set(), 16)).toBeUndefined()
    updateAim(a, s, 'p1', new Set(['KeyD', 'KeyS']), 1, true)
    expect(a.angle).toBeCloseTo(Math.PI / 4)
    const v = updateAim(a, s, 'p1', new Set(['KeyU']), 90)!
    expect(a.angle).toBeCloseTo(Math.PI / 4 - .216)
    const b = step(input(s, 'p1', 'ranged', undefined, undefined, v), 360)
    const vel = b.projectiles[0].velocity
    expect(Math.atan2(vel.z, vel.x)).toBeCloseTo(a.angle)
    expect(a.angle).not.toBeCloseTo(AXIS)
  })
  it('follows the human, frames both players and round-trips pointer picking', () => {
    const c = new View(1280, 720), s = startGame()
    c.follow(s, 16, true)
    const x = c.x
    Object.assign(s.p1, { x: -10, z: 5 })
    c.follow(s, 80)
    expect(c.x).toBeLessThan(x)
    const p = c.project(s.p1)
    const v = c.pick(p.x, p.y)
    expect(dist(v, s.p1)).toBeLessThan(1e-9)
    s.mode = '2p'
    Object.assign(s.p2, { x: 10, z: -5 })
    c.follow(s, 16, true)
    expect(c.x).toBeCloseTo(0)
    expect(c.project(s.p2).x).toBeLessThan(1280)
    expect(c.project(s.p1).x).toBeGreaterThan(0)
  })
})

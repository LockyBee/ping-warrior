import { afterEach, describe, expect, it, vi } from 'vitest'
import { AttractDuel } from '../src/attract'
import { concealed, queueInput, startGame, stepGame } from '../src/engine'
import { BRUSH_RADIUS, BUSHES, fromAngle, offset } from '../src/field'
import { MAX_PING_MS, PING_SAMPLE_MS, SPIKE_MS } from '../src/network'
import { enemy, PLAYERS, ROUND_DURATION_MS, type GameMode, type GameEvent } from '../src/types'

function watch(mode: GameMode, seed: number, hz: number) {
  const duel = new AttractDuel(mode, seed)
  const events: GameEvent[] = []
  for (let i = 0; i < 60 * hz && !duel.over; i++) {
    const s = duel.advance(1000 / hz)
    events.push(...s.events)
    if (s.p1.score || s.p2.score) throw new Error('Exhibition awarded points')
  }
  expect(duel.over).toBe(true)
  return { ...duel.state, events }
}

describe('Booth exhibition', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('draws fresh entropy per duel, including after a restart, unless given a seed', () => {
    const seeds = [0, 0xffffffff]
    const getRandomValues = vi.fn((a: Uint32Array) => { a[0] = seeds.shift()!; return a })
    vi.stubGlobal('crypto', { getRandomValues })
    const first = new AttractDuel('1p')
    first.advance(60_000)
    const second = new AttractDuel('1p')
    expect([first.state.seed, second.state.seed]).toEqual([0, 0xffffffff])
    expect(first.state.pingTrace).not.toEqual(second.state.pingTrace)
    expect(new AttractDuel('1p', 0).advance(60_000)).toEqual(first.state)
    expect(getRandomValues).toHaveBeenCalledTimes(2)
  })

  it.each(PLAYERS)('%s cannot read an incoming command before the attack is visible', id => {
    const s = new AttractDuel('2p', 6).state
    const other = enemy(id)
    s[other].ai = undefined
    Object.assign(s[other], offset(s[id], s[id].angle, 2))
    s.currentPingMs = MAX_PING_MS
    const sent = queueInput(s, other, 'ranged')
    // Preserve the same RNG state and packet IDs. Only the hidden command differs.
    const withShot = stepGame(sent, 120)
    const withoutShot = stepGame({ ...sent, packets: [] }, 120)
    expect(withShot.packets[0]).toMatchObject({ owner: other, kind: 'ranged', executed: false })
    expect(withShot.packets.slice(1)).toEqual(withoutShot.packets)
    expect(withShot.events).toEqual(withoutShot.events)
    expect(withShot[id].ai).toEqual(withoutShot[id].ai)
  })

  it.each(PLAYERS)('%s searches the last seen position instead of tracking through brush', id => {
    const duel = new AttractDuel('1p', 5)
    const s = duel.state, other = enemy(id)
    Object.assign(s[other], fromAngle(BUSHES[0], BRUSH_RADIUS))
    expect(concealed(s, s[other])).toBe(true)
    const seen = s[id].ai!.lastSeen
    const next = duel.advance(1)
    expect(next[id].ai!.lastSeen).toEqual(seen)
    expect(next.packets.filter(p => p.owner === id)).toEqual([expect.objectContaining({ kind: 'move', point: seen })])
  })

  it.each(['1p', '2p'] as const)('uses the actual %s connection and independent, varied decisions from tick zero', mode => {
    const positions = new Set<string>(), openings = new Set<string>()
    for (let seed = 0; seed < 12; seed++) {
      const duel = new AttractDuel(mode, seed)
      const before = duel.state
      expect(before.pingTrace).toEqual(startGame(seed, mode).pingTrace)
      const s = duel.advance(850)
      const sent = s.events.filter(e => e.type === 'packet-sent')
      for (const id of PLAYERS) {
        expect(sent.some(e => e.owner === id && e.atMs === 0)).toBe(true)
        expect(s[id].distance).toBeGreaterThan(0)
        expect(before[id].ai!.nextThinkMs).toBe(0)
      }
      expect(s.p1.ai).not.toBe(s.p2.ai)
      positions.add([s.p1.x, s.p1.z, s.p2.x, s.p2.z].map(x => x.toFixed(1)).join())
      openings.add(sent.map(e => [e.atMs, e.owner, e.kind].join()).join('|'))
    }
    expect(positions.size).toBeGreaterThan(6)
    expect(openings.size).toBeGreaterThan(6)
  })

  it.each(['1p', '2p'] as const)('plays unscripted %s combat through real KOs without rewards or results', mode => {
    const actions = { p1: new Set<string>(), p2: new Set<string>() }
    const winners = new Set<string>()
    let loss = false, parry = false, cover = false
    for (let seed = 1; seed <= 12; seed++) {
      const duel = new AttractDuel(mode, seed)
      for (let i = 0; i < 600 && !duel.over; i++) {
        const s = duel.advance(100)
        cover ||= concealed(s, s.p1) || concealed(s, s.p2)
        for (const e of s.events) {
          if (e.owner) actions[e.owner].add(e.type)
          loss ||= e.type === 'packet-dropped'
          parry ||= e.type === 'parry-reflect'
          if (e.type === 'bonus' || e.type === 'match-end') throw new Error(e.type)
        }
      }
      const s = duel.state
      expect(s).toMatchObject({ status: 'ended', winReason: 'ko', exhibition: true, callouts: [] })
      expect(Math.min(s.p1.hp, s.p2.hp)).toBe(0)
      expect(s.winner).toBe(s.p1.hp ? 'p1' : 'p2')
      expect(s.p1.score + s.p2.score).toBe(0)
      winners.add(s.winner!)
      expect(duel.advance(250)).toEqual({ ...s, events: [] })
    }
    expect(winners.size).toBe(2)
    expect(cover).toBe(mode === '1p')
    expect(loss && parry).toBe(true)
    for (const id of PLAYERS) {
      for (const type of ['move-executed', 'ranged-fired', 'melee-slash', 'dash', 'parry-start']) {
        expect(actions[id].has(type)).toBe(true)
      }
    }
  })

  it('keeps fighting past 16.5 seconds and only stops on the lethal blow', () => {
    const duel = new AttractDuel('1p', 10)
    expect(duel.advance(16_500).status).toBe('playing')
    const end = duel.advance(45_000)
    expect(end.winReason).toBe('ko')
    expect(end.events.some(e => e.type === 'damage' && e.atMs === end.elapsedMs)).toBe(true)
  })

  it.each(['1p', '2p'] as const)('continues a long %s exhibition past two trace boundaries until an actual KO', mode => {
    const duel = new AttractDuel(mode, 4)
    const initial = duel.state.pingTrace
    // Simulate a stalemate without changing HP, freezing movement or replacing the network.
    const unlock = 125_000
    for (const id of PLAYERS) {
      const cd = duel.state[id].cooldown
      cd.melee = cd.ranged = unlock
    }
    const overtime = duel.advance(ROUND_DURATION_MS + 4000)
    expect(overtime).toMatchObject({ status: 'playing', remainingMs: 0, winReason: null, winner: null })
    expect(overtime.elapsedMs).toBeGreaterThan(ROUND_DURATION_MS)
    expect(overtime.pingTrace.slice(0, initial.length)).toEqual(initial)
    expect(overtime.pingTrace.slice(initial.length)).not.toEqual(initial)
    const late = duel.advance(73_000)
    expect(duel.over).toBe(false)
    expect(late.elapsedMs).toBeGreaterThan(120_000)
    expect(late.currentPingMs).toBe(late.pingTrace[Math.floor(late.networkMs / PING_SAMPLE_MS)])
    expect(late.events.some(e => e.type === 'move-executed' && e.atMs > 120_000)).toBe(true)
    const end = duel.advance(60_000)
    expect(end).toMatchObject({ status: 'ended', winReason: 'ko' })
    expect(end.elapsedMs).toBeGreaterThan(unlock)
    expect(Math.min(end.p1.hp, end.p2.hp)).toBe(0)
    expect(end.winner).toBe(end.p1.hp ? 'p1' : 'p2')
    expect(end.events.some(e => e.type === 'damage' && e.atMs === end.elapsedMs)).toBe(true)
    expect(end.p1.score + end.p2.score).toBe(0)
    expect(end.events.some(e => e.type === 'match-end' || e.type === 'bonus')).toBe(false)
  })

  it.each(['1p', '2p'] as const)('still stops a nonlethal %s player match at exactly 45 seconds', mode => {
    const game = startGame(4, mode)
    game.p2.cooldown.melee = game.p2.cooldown.ranged = 60_000
    const end = stepGame(game, 50_000)
    expect(end).toMatchObject({ status: 'ended', elapsedMs: 45_000, remainingMs: 0, winReason: 'timeout' })
    expect(end.pingTrace).toBe(game.pingTrace)
    expect(end.events.filter(e => e.type === 'match-end')).toHaveLength(1)
  })

  it('keeps both bot decisions and events identical at 30, 60, 144 Hz and long frames', () => {
    const reference = watch('1p', 12, 60)
    for (const hz of [30, 144, 4]) expect(watch('1p', 12, hz)).toEqual(reference)
  })

  it('can hand over mid-parry without carrying bots, network or hit stop into play', () => {
    const demo = new AttractDuel('1p', 12)
    while (!demo.over && !demo.state.spotlight) demo.advance(50)
    expect(demo.state.spotlight!.ping).toBeGreaterThanOrEqual(SPIKE_MS)
    expect(demo.state.hitStopMs).toBeGreaterThan(0)
    for (const mode of ['1p', '2p'] as const) {
      const actual = startGame(12, mode, 0)
      expect(actual).toMatchObject({ currentPingMs: 0, hitStopMs: 0, packets: [], spotlight: null })
      expect(actual.p1.ai).toBeUndefined()
      expect(!!actual.p2.ai).toBe(mode === '1p')
    }
  })
})

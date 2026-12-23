import { afterEach, describe, expect, it, vi } from 'vitest'
import { computeRank, queueInput, startGame, stepGame } from '../src/engine'
import { Booth, callsign } from '../src/leaderboard'
import { rgbPng } from '../src/rgb-png'
import { breakdown } from '../src/scoring'
import { cardData } from '../src/shareCard'
import { NAMES, ROUND_DURATION_MS, type GameState, type PlayerId } from '../src/types'

function timedOut(winner: PlayerId | 'draw'): GameState {
  const bothPlayed = queueInput(queueInput(startGame(42, '2p'), 'p1', 'parry'), 'p2', 'parry')
  return { ...bothPlayed, status: 'ended', winner, winReason: 'timeout', elapsedMs: ROUND_DURATION_MS, remainingMs: 0 }
}

describe('Local scores', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('uses the seat as fallback and limits custom names by whole code points', () => {
    expect(callsign('   ', 'p1')).toBe('P1')
    expect(callsign('', 'p2')).toBe('P2')
    expect(callsign('星河   🐟\u202e', 'p2')).toBe('星河 🐟')
    expect(callsign('🐟'.repeat(14), 'p2')).toBe('🐟'.repeat(12))
  })

  function storage(old?: unknown[]) {
    const scores = new Map<string, string>()
    if (old) scores.set('ping999_ring_scores_v1', JSON.stringify(old))
    const setItem = vi.fn((key: string, value: string) => { scores.set(key, value) })
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => scores.get(key) ?? null, setItem,
      removeItem: (key: string) => scores.delete(key),
    })
    return setItem
  }

  it.each([5, 15])('keeps an idle solo KO out of both boards despite visible corrections (seed %i)', seed => {
    const save = storage()
    const booth = new Booth()
    const before = [booth.top, booth.mostWins]
    const end = stepGame(startGame(seed), 50000)
    expect(end).toMatchObject({ status: 'ended', winner: 'p2', winReason: 'ko' })
    expect(end.p1.longestJump).toBeGreaterThan(1.15)
    expect(breakdown(end.p1).chaos).toBe(0)
    expect(end.p1.score).toBe(0)
    expect(end.events.some(e => e.owner === 'p1' && e.type === 'bonus')).toBe(false)
    booth.record(end, { p1: 'VISITOR1', p2: 'AI' })
    expect(save).not.toHaveBeenCalled()
    expect(booth.samples).toBe(true)
    expect([booth.top, booth.mostWins]).toEqual(before)
  })

  it('ignores an unattended timeout and credits just the active seat in a shared duel', () => {
    const save = storage()
    const booth = new Booth()
    const idle = startGame(11, '2p', 0)
    booth.record(stepGame(idle, ROUND_DURATION_MS), booth.names)
    expect(save).not.toHaveBeenCalled()
    const active = queueInput(idle, 'p2', 'ranged')
    // Landing the wave briefly pauses the match clock for hit stop.
    const end = stepGame(active, ROUND_DURATION_MS + 1000)
    expect(end.winner).toBe('p2')
    booth.record(end, booth.names)
    expect(booth.top).toMatchObject([{ callsign: 'P2', fresh: true }])
    expect(booth.mostWins).toMatchObject([{ callsign: 'P2', wins: 1 }])
    save.mockClear()
    booth.record(stepGame(idle, ROUND_DURATION_MS), booth.names)
    expect(save).not.toHaveBeenCalled()
    expect(booth.top).toMatchObject([{ callsign: 'P2', fresh: false }])
    expect(booth.mostWins).toEqual(new Booth().mostWins)
  })

  it('never credits an inactive winner, even when the other seat played', () => {
    storage()
    const booth = new Booth()
    const end = stepGame(queueInput(startGame(12, '2p', 0), 'p1', 'parry'), ROUND_DURATION_MS)
    booth.record({ ...end, winner: 'p2' }, booth.names)
    expect(booth.top.map(e => e.callsign)).toEqual(['P1'])
    expect(booth.mostWins).toEqual([])
  })

  it('shows five labelled samples only on first visit, without writing to disk', () => {
    const save = storage()
    const booth = new Booth()
    expect(booth.samples).toBe(true)
    expect(booth.top).toHaveLength(5)
    expect(booth.mostWins.map(e => e.wins)).toEqual([8, 5, 5, 3, 2])
    booth.record(startGame(1), booth.names)
    expect(save).not.toHaveBeenCalled()
    booth.record({ ...timedOut('p1'), mode: '1p' }, booth.names)
    expect(save.mock.calls.map(([key]) => key)).toEqual(['ping999_ring_scores_v1', 'ping999_ring_wins_v1'])
    expect(booth.samples).toBe(false)
    expect(booth.top).toMatchObject([{ callsign: 'P1', score: 500, fresh: true }])
    expect(new Booth().top[0].fresh).toBe(false)
    expect(new Booth().mostWins).toEqual([{ callsign: 'P1', bestScore: 500, wins: 1 }])
  })

  it('keeps existing records, sorts and highlights exact entrants even with duplicate names', () => {
    const save = storage([1000, 500, 650, 400].map(score => ({ callsign: 'NOVA', score })))
    const booth = new Booth()
    const end = timedOut('p2')
    end.p2.score = 630
    expect(booth.samples).toBe(false)
    booth.record(end, { p1: 'NOVA', p2: 'Orion' })
    expect(save.mock.calls.map(([key]) => key)).toEqual(['ping999_ring_scores_v1', 'ping999_ring_wins_v1'])
    expect(booth.top.map(e => [e.callsign, e.score, e.fresh])).toEqual([
      ['NOVA', 1000, false], ['NOVA', 650, false], ['Orion', 630, true],
      ['NOVA', 500, false], ['NOVA', 500, true],
    ])
    expect(new Booth().top.every(e => !e.fresh)).toBe(true)
  })

  it('preserves names and empty scores across a reset and reload', () => {
    storage()
    const booth = new Booth()
    booth.rename('p1', '   北极星   ')
    booth.rename('p2', 'Azura')
    booth.record(timedOut('draw'), booth.names)
    expect(booth.top.map(e => e.callsign)).toEqual(['北极星', 'Azura'])
    booth.reset()
    const fresh = new Booth()
    expect(fresh.names).toEqual({ p1: '北极星', p2: 'Azura' })
    expect(fresh.top).toHaveLength(0)
    expect(fresh.mostWins).toEqual([])
    expect(fresh.samples).toBe(false)
  })

  it('hands off both seats in place without erasing either leaderboard or unrelated settings', () => {
    storage()
    const booth = new Booth()
    const liveNames = booth.names
    booth.rename('p1', 'Vega')
    booth.rename('p2', 'Orion')
    booth.record(timedOut('p2'), liveNames)
    localStorage.setItem('ping999_max_ping_ms', '777')
    const saved = new Booth()
    expect(booth.clearNames()).toBe(true)
    expect(liveNames).toEqual({ p1: 'P1', p2: 'P2' })
    expect(localStorage.getItem('ping999_names_v1')).toBeNull()
    expect(localStorage.getItem('ping999_max_ping_ms')).toBe('777')
    const reloaded = new Booth()
    expect(reloaded.names).toEqual(liveNames)
    expect(reloaded.top).toEqual(saved.top)
    expect(reloaded.mostWins).toEqual(saved.mostWins)
    expect(reloaded.mostWins[0].callsign).toBe('Orion')
  })

  it('replaces samples on a draw or an AI win, and only counts victories by humans', () => {
    storage()
    const b = new Booth()
    const names = { p1: 'Sky', p2: 'Bot' }
    b.record({ ...timedOut('p2'), mode: '1p' }, names)
    expect(new Booth().mostWins).toEqual([])
    expect(new Booth().samples).toBe(false)
    b.record({ ...timedOut('p1'), mode: '1p' }, names)
    b.record(timedOut('p2'), { p1: 'Moon', p2: 'Sky' })
    b.record(timedOut('draw'), names)
    b.record({ ...timedOut('p1'), exhibition: true }, names)
    b.record(startGame(1), names)
    expect(new Booth().mostWins).toEqual([{ callsign: 'Sky', bestScore: 500, wins: 2 }])
    b.reset()
    b.record(timedOut('draw'), names)
    expect(new Booth().mostWins).toEqual([])
  })

  it('credits the KO winner and uses the best of all matches, even losses and draws, to break ties', () => {
    storage()
    const b = new Booth()
    const names = { p1: 'Sky', p2: 'Nova' }
    const ko = timedOut('p2')
    ko.winReason = 'ko'
    ko.p1.score = 6500
    b.record(ko, names)
    expect(b.mostWins).toEqual([{ callsign: 'Nova', bestScore: 500, wins: 1 }])
    b.record(timedOut('p1'), names)
    expect(b.mostWins.map(e => e.callsign)).toEqual(['Sky', 'Nova'])
    const draw = timedOut('draw')
    draw.p1.score = draw.p2.score = 8500
    b.record(draw, { p1: 'Moon', p2: 'Nova' })
    expect(b.mostWins).toEqual([
      { callsign: 'Nova', bestScore: 8500, wins: 1 }, { callsign: 'Sky', bestScore: 6500, wins: 1 },
    ])
    b.record(timedOut('p1'), names)
    expect(new Booth().mostWins[0]).toEqual({ callsign: 'Sky', bestScore: 6500, wins: 2 })
  })

  it('retains wins and historical bests below both displayed cutoffs and across reset', () => {
    storage([{ callsign: 'Rook', score: 3600 }])
    const b = new Booth()
    expect(b.mostWins).toEqual([])
    const match = { ...timedOut('p1'), mode: '1p' as const }
    b.record(match, { p1: 'Rook', p2: 'CPU' })
    for (let i = 0; i < 12; i++) {
      match.p1.score = 6000 + i
      b.record(match, { p1: 'Fox' + i, p2: 'CPU' })
    }
    expect(b.top.every(row => row.callsign !== 'Rook')).toBe(true)
    expect(b.mostWins.map(e => e.callsign)).toEqual(['Fox11', 'Fox10', 'Fox9', 'Fox8', 'Fox7'])
    const afterReload = new Booth()
    afterReload.record(timedOut('p2'), { p1: 'Fox1', p2: 'Rook' })
    expect(new Booth().mostWins[0]).toEqual({ callsign: 'Rook', wins: 2, bestScore: 3600 })
    afterReload.reset()
    expect(new Booth().top).toEqual([])
    expect(new Booth().mostWins).toEqual([])
    expect(new Booth().samples).toBe(false)
  })

  it('counts the winning seat only once if both normalized callsigns match', () => {
    storage()
    const b = new Booth()
    b.record(timedOut('p1'), { p1: '  穹  顶 ', p2: '穹 顶' })
    b.record(timedOut('p2'), { p1: '穹 顶', p2: '穹 顶' })
    expect(b.mostWins).toEqual([{ callsign: '穹 顶', wins: 2, bestScore: 500 }])
  })

  it('does not touch scores for a finished exhibition', () => {
    const save = storage([{ callsign: 'Sky', score: 333 }])
    const booth = new Booth()
    booth.record({ ...timedOut('p2'), exhibition: true }, booth.names)
    expect(save).not.toHaveBeenCalled()
    expect(booth.top.map(e => e.score)).toEqual([333])
    expect(booth.mostWins).toEqual([])
  })

  it('keeps a session leaderboard and nickname when storage is blocked', () => {
    const denied = () => { throw new Error('storage unavailable') }
    vi.stubGlobal('localStorage', { getItem: denied, setItem: denied })
    const booth = new Booth()
    expect(booth.rename('p1', 'Guest')).toBe(false)
    const match = { ...timedOut('p2'), mode: '1p' as const }
    booth.record(match, booth.names)
    booth.record({ ...match }, booth.names)
    expect(booth.top.map(e => e.callsign)).toEqual(['Guest', 'Guest'])
    expect(booth.sessionOnly).toBe(true)
    expect(booth.mostWins).toEqual([])
    booth.record({ ...match, winner: 'p1' }, booth.names)
    booth.record({ ...match, winner: 'p1' }, booth.names)
    expect(booth.mostWins).toMatchObject([{ callsign: 'Guest', wins: 2 }])
    expect(booth.clearNames()).toBe(false)
    expect(booth.names).toEqual({ p1: 'P1', p2: 'P2' })
    expect(booth.mostWins).toMatchObject([{ callsign: 'Guest', wins: 2 }])
    booth.reset()
    expect(booth.mostWins).toEqual([])
    expect(booth.top).toEqual([])
  })
})

describe('Rank card', () => {
  it('marks the lower-scoring fighter who lands a lethal wave as the winner on both cards', () => {
    const s = startGame(42, '2p', 0)
    s.p1.hp = 1
    s.p1.points.outside = 24100
    const end = stepGame(queueInput(s, 'p2', 'ranged'), 1500)
    expect(end.p1.score).toBeGreaterThan(end.p2.score)
    expect(cardData(end, 'p1', NAMES.p1)).toMatchObject({ result: 'DEFEAT', finish: 'KO', rank: 'SKILL ISSUE OFFLINE' })
    expect(cardData(end, 'p2', NAMES.p2)).toMatchObject({ result: 'VICTORY', finish: 'KO', rank: 'LOCALHOST LEGEND' })
  })

  it('recognizes an AI knockout even when the solo player has a large network bonus', () => {
    const s = startGame(71, '1p', 0)
    s.p1.points.outside = 24100
    const end = stepGame(s, ROUND_DURATION_MS)
    expect(end).toMatchObject({ winReason: 'ko', winner: 'p2' })
    expect(end.p1.score).toBeGreaterThan(end.p2.score)
    expect(cardData(end, 'p1', NAMES.p1)).toMatchObject({ result: 'DEFEAT', finish: 'KO' })
  })

  it('uses the higher score if both fighters are standing after 45 seconds', () => {
    const s = startGame(42, '2p', 0)
    s.p1.hp = 3
    s.p1.points.outside = 33930
    s.p2.points.outside = 24800
    s.p2.points.combat = 370
    const end = stepGame(s, ROUND_DURATION_MS)
    expect(end).toMatchObject({ winReason: 'timeout', winner: 'p1' })
    expect(cardData(end, 'p1', NAMES.p1)).toMatchObject({ result: 'VICTORY', finish: 'POINTS', duration: '45.0 s', score: '34,080' })
    expect(cardData(end, 'p2', NAMES.p2)).toMatchObject({ result: 'DEFEAT', finish: 'POINTS', score: '25,670' })
  })

  it('requires both an exact 999 ms parry and a win for the top joke', () => {
    const s = timedOut('p2')
    s.p1.maxPingParried = s.p2.maxPingParried = 999
    s.p1.perfectParries = 1
    s.p2.perfectParries = 2
    s.p1.packetsLost = 1
    s.p2.score = 6570
    expect(cardData(s, 'p2', NAMES.p2)).toMatchObject({
      rank: '999ms PSYCHIC GOD', result: 'VICTORY', parry: '999 ms', count: '2', score: '6,570',
    })
    expect(cardData(s, 'p1', NAMES.p1)).toMatchObject({
      rank: 'PACKET LOSS VICTIM', result: 'DEFEAT', count: '1',
    })
    s.p2.maxPingParried = 998
    expect(computeRank(s, 'p2')).toBe('FIBER OPTIC MENACE')
  })

  it('distinguishes observed ping, no delay, defeat and draw', () => {
    const s = timedOut('p1')
    expect(computeRank(s)).toBe('PRIORITY PACKET')
    expect(computeRank(s, 'p2')).toBe('BLAME THE ROUTER')
    expect(cardData(s, 'p1', 'Nova').parry).toBe('—')
    s.peakPingMs = 520
    expect(computeRank(s)).toBe('AIRPLANE WI-FI SURVIVOR')
    s.maxPingMs = s.peakPingMs = 0
    expect(computeRank(s)).toBe('LOCALHOST LEGEND')
    expect(computeRank(s, 'p2')).toBe('SKILL ISSUE OFFLINE')
    expect(cardData(timedOut('draw'), 'p1', NAMES.p1)).toMatchObject({ result: 'DRAW', finish: 'POINTS', rank: 'DEADLOCK DETECTED' })
  })

  it('stores only 8-bit RGB, resets the Sub filter every row and rejects transparency', async () => {
    const data = new Uint8ClampedArray([255, 0, 2, 255, 3, 5, 4, 255, 4, 3, 2, 255, 1, 1, 1, 255])
    const pixels = { width: 2, height: 2, data } as ImageData
    const blob = await rgbPng(pixels)
    expect(blob.type).toBe('image/png')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect([...bytes.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    expect([...bytes.slice(16, 26)]).toEqual([0, 0, 0, 2, 0, 0, 0, 2, 8, 2])
    const length = new DataView(bytes.buffer).getUint32(33)
    const stream = blob.slice(41, 41 + length).stream().pipeThrough(new DecompressionStream('deflate'))
    const rows = new Uint8Array(await new Response(stream).arrayBuffer())
    expect([...rows]).toEqual([1, 255, 0, 2, 4, 5, 2, 1, 4, 3, 2, 253, 254, 255])
    data[15] = 254
    await expect(rgbPng(pixels)).rejects.toThrow('opaque')
  })
})

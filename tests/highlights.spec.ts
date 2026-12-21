import { describe, expect, it } from 'vitest'
import { View } from '../src/camera'
import { queueInput, startGame, stepGame } from '../src/engine'
import { FAULT_MS, flashPower, focusAmount, highlightParry } from '../src/highlights'
import type { GameState } from '../src/types'

// The same controls drive the browser capture. No synthetic collisions or forced loss.
function duel(hz = 0, cap = 999) {
  const advance = (s: GameState, dt: number) => {
    if (!hz) return stepGame(s, dt)
    const count = Math.floor(dt * hz / 1000)
    for (let i = 0; i < count; i++) s = stepGame(s, 1000 / hz)
    return stepGame(s, dt - count * 1000 / hz)
  }
  let s = advance(startGame(71, '2p', cap), 2550)
  s = advance(queueInput(s, 'p2', 'ranged'), 650)
  return advance(queueInput(s, 'p1', 'parry'), 1110)
}

describe('Live signal and parry cinematics', () => {
  it('announces congestion before loss, then identifies the lost input only on its reply', () => {
    const surge = stepGame(startGame(35, '2p', 520), 2550)
    expect(surge.signal).toMatchObject({ at: 2550, ping: 520, owner: undefined })
    expect(surge.events.map(e => e.type)).toEqual(['link-fault'])
    expect(flashPower(surge)).toBe(1)
    expect(flashPower(stepGame(surge, FAULT_MS))).toBe(0)
    const pending = stepGame(queueInput(stepGame(surge, 450), 'p1', 'ranged'), 519)
    expect(pending.p1.packetsLost).toBe(0)
    expect(pending.signal?.owner).toBeUndefined()
    const lost = stepGame(pending, 1)
    expect(lost.events.map(e => e.type)).toEqual(['link-fault', 'packet-dropped'])
    expect(lost.signal).toMatchObject({ owner: 'p1', kind: 'ranged', ping: 520, at: 3520 })
    expect(lost.screenShakeMs).toBeGreaterThan(0)
    expect(lost.p1.packetsLost).toBe(1)
    expect(lost.p2.packetsLost).toBe(0)
    expect(stepGame(lost, 1).events).toEqual([])
    expect(pending.p1.packetsLost).toBe(0)
  })

  it('keeps quiet links quiet, even during an otherwise successful parry', () => {
    const s = duel(0, 519)
    expect(s.signal).toBeNull()
    expect(s.p1.perfectParries).toBe(1)
    expect(s.spotlight).toBeNull()
    expect(s.peakPingMs).toBe(519)
    expect(stepGame(startGame(1, '2p', 0), 46000).peakPingMs).toBe(0)
  })

  it('uses the original command latency after recovery, including the exact 520 ms cutoff', () => {
    const s = startGame(10, '2p')
    s.p2.parryPingMs = 520
    expect(highlightParry(s, s.p2)).toBe(true)
    expect(s.spotlight).toMatchObject({ ping: 520, owner: 'p2', x: s.p2.x, z: s.p2.z })
    expect(s.currentPingMs).toBeLessThan(520)
  })

  it('advances the effect clock through a 200 ms pause and scores the reflection once', () => {
    const hit = duel()
    expect(hit.spotlight).toMatchObject({ owner: 'p1', ping: 999, at: 4310 })
    expect(hit.events.filter(e => e.type === 'parry-reflect')).toHaveLength(1)
    expect(hit.hitStopMs).toBe(200)
    const hold = stepGame(hit, 200)
    expect(hold.stageMs).toBe(hit.stageMs + 200)
    expect(hold.elapsedMs).toBe(hit.elapsedMs)
    expect(hold.networkMs).toBe(hit.networkMs)
    expect(hold.events).toEqual([])
    expect(hold.p1.score).toBe(hit.p1.score)
    expect(stepGame(hold, 1).networkMs).toBe(hit.networkMs + 1)
    const result = stepGame(hold, 46000)
    expect(result.p1.perfectParries).toBe(1)
    expect(result.p1.maxPingParried).toBe(999)
    expect(result.winner).toBe('p1')
    expect(result.rank).toBe('999ms PSYCHIC GOD')
  })

  it('retains the same timing and impact point at different refresh rates', () => {
    const { spotlight, stageMs, elapsedMs, hitStopMs, p1, p2 } = duel()
    for (const rate of [30, 60, 144]) {
      expect(duel(rate)).toMatchObject({ spotlight, stageMs, elapsedMs, hitStopMs, p1, p2 })
    }
  })

  it('keeps the click ray aligned through the push and returns to the tracking camera', () => {
    const normal = new View(1280, 800), close = new View(1280, 800), reduced = new View(1280, 800)
    const s = stepGame(duel(), 120)
    expect(focusAmount(0)).toBe(0)
    expect(focusAmount(120)).toBe(1)
    expect(focusAmount(550)).toBe(0)
    close.follow(s, 16, true)
    normal.follow({ ...s, spotlight: null }, 16, true)
    reduced.follow(s, 16, true, true)
    expect(close.zoom).toBeGreaterThan(normal.zoom * 1.4)
    const still = new View(1280, 800)
    still.follow({ ...s, spotlight: null, screenShakeMs: 0 }, 16, true)
    expect(reduced.project(s.p1)).toEqual(still.project(s.p1))
    const projected = close.project(s.p1)
    const picked = close.pick(projected.x, projected.y)
    expect(picked.x).toBeCloseTo(s.p1.x)
    expect(picked.z).toBeCloseTo(s.p1.z)
    const back = stepGame(s, 500)
    close.follow(back, 16)
    normal.follow({ ...back, spotlight: null }, 16)
    expect(close.project(back.p1)).toEqual(normal.project(back.p1))
  })
})

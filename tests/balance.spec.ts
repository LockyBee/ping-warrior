import { expect, it } from 'vitest'
import { queueInput, startGame, stepGame } from '../src/engine'
import { bearing, dist, offset } from '../src/field'
import { breakdown, CHAOS_NAMES } from '../src/scoring'
import { enemy, PLAYERS, type ActionKind, type GameMode, type Vec2 } from '../src/types'

// Replay the same strafing, casting and dodging policy on different connections.
// Use aggregate points so a fast KO or a round with no glitches can still happen.
function duel(seed: number, mode: GameMode, cap: number) {
  let s = startGame(seed, mode, cap)
  const announced = { p1: 0, p2: 0 }
  for (let tick = 0; tick < 540 && s.status === 'playing'; tick++) {
    for (const id of PLAYERS) {
      if (tick < 3 || (mode === '1p' && id === 'p2')) continue
      const f = s[id], foe = s[enemy(id)]
      const gap = dist(f, foe), angle = bearing(f, foe)
      const i = tick + (id === 'p1' ? 0 : 6)
      const send = (kind: ActionKind, p?: Vec2) => { s = queueInput(s, id, kind, p?.x, p?.z) }
      if (i % 7 === 3) {
        const side = Math.floor(i / 26) % 2 ? 1 : -1
        const turn = gap > 8 ? 0 : side * (gap < 4 ? 2.65 : 1.6)
        send('move', offset(f, angle + turn, 4.5))
      }
      if (i % 44 === 15) send('dash', offset(f, angle + 1.5, 3))
      else if (i % 4 === 1 && s.projectiles.some(p => p.owner === foe.id && dist(p, f) < 3.7)) send('parry')
      else if (i % 11 === 0 && gap < 3.9) send('melee')
      else if (i % 17 === 4) send('ranged')
    }
    s = stepGame(s, 100)
    for (const e of s.events) {
      if (e.type === 'bonus' && e.owner && e.bonus && e.bonus in CHAOS_NAMES) announced[e.owner] += e.value!
    }
  }
  expect(s.status).toBe('ended')
  for (const id of PLAYERS) expect(announced[id]).toBe(breakdown(s[id]).chaos)
  return { chaos: announced.p1 + announced.p2, total: s.p1.score + s.p2.score }
}

it.each(['1p', '2p'] as const)('makes network chaos the main scorer in mixed %s duels', mode => {
  let chaos = 0, total = 0, majority = 0
  for (let seed = 1; seed <= 40; seed++) {
    const result = duel(seed, mode, 999)
    chaos += result.chaos
    total += result.total
    if (result.chaos > result.total / 2) majority++
  }
  expect(chaos).toBeGreaterThan(total / 2)
  expect(majority).toBeGreaterThan(20)
  expect(duel(6, mode, 0).chaos).toBe(0)
})

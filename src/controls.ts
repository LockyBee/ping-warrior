import { concealed } from './engine'
import { bearing, dist, fromAngle, offset, point } from './field'
import { enemy, WAVE_HEIGHT, type GameState, type PlayerId, type Skill, type Vec2 } from './types'
import type { View } from './camera'
import { KEYS, type Bindings } from './bindings'

export { KEYS, MOUSE, ORDER } from './bindings'
export interface Cursor { x: number; y: number }

// A mouse sends pointerdown/up only for the first/last button. Chorded
// secondary presses change the buttons bitmask during pointermove instead.
type Motion = Pick<PointerEvent, 'pointerId' | 'pointerType' | 'button' | 'buttons'>
export function pointerMotion(e: Motion, followId: number | null) {
  if (followId !== null && e.pointerId !== followId) return 'ignore'
  if (e.pointerType !== 'touch') {
    const rightHeld = (e.buttons & 2) !== 0
    if (e.button === 2 && rightHeld && followId === null) return 'press'
    if (followId !== null && !rightHeld) return 'release'
  }
  return 'track'
}

// Resolve preview and release on the same plane as the blade, even after zooming.
// A visible character can be targeted anywhere from their feet to their helmet.
export function mouseAim(s: GameState, view: View, cursor: Cursor | null, skill: Skill) {
  const f = s.p1, foe = s.p2
  let target = offset(f, f.angle, 3)
  if (cursor) target = view.pick(cursor.x, cursor.y, skill === 'ranged' ? WAVE_HEIGHT : 0)
  if (skill !== 'dash' && !concealed(s, foe)) {
    const feet = view.project(foe)
    if (!cursor || (Math.abs(feet.x - cursor.x) < feet.scale * .65 &&
      feet.y - cursor.y > -.3 * feet.scale && feet.y - cursor.y < 1.95 * feet.scale)) target = point(foe)
  }
  const angle = dist(f, target) < .04 ? f.angle : bearing(f, target)
  return { target, angle }
}
export function stick(keys: Set<string>, bindings: Bindings): Vec2 {
  const [up, left, down, right] = bindings.move.map(k => Number(keys.has(k)))
  return { x: right - left, z: down - up }
}

export interface Aim {
  angle: number
  manual: boolean
  start: number
  heading: number | null
  trigger: string
}

function assistedAngle(s: GameState, id: PlayerId) {
  const foe = s[enemy(id)]
  return concealed(s, foe) ? s[id].angle : bearing(s[id], foe)
}

export function beginAim(s: GameState, id: PlayerId, trigger: string): Aim {
  return { angle: assistedAngle(s, id), manual: false, start: s.elapsedMs, heading: null, trigger }
}

export function updateAim(aim: Aim, s: GameState, id: PlayerId, keys: Set<string>, dt: number, newDirection = false, bindings = KEYS[id]) {
  const { x, z } = stick(keys, bindings)
  const [left, right] = bindings.adjust
  const turn = Number(keys.has(right)) - Number(keys.has(left))
  // A quick tap while running is still assisted. A new direction during the hold is immediate.
  if ((x || z) && (newDirection || s.elapsedMs - aim.start >= 135)) {
    const a = Math.atan2(z, x)
    if (a !== aim.heading) {
      aim.angle = a
      aim.heading = a
      aim.manual = true
    }
  }
  if (!x && !z) aim.heading = null
  if (turn) {
    aim.angle += dt * turn * .0024
    aim.manual = true
  }
  if (!aim.manual) aim.angle = assistedAngle(s, id)
  return aim.manual ? fromAngle(aim.angle) : undefined
}

import type { Vec2 } from './types'

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
export const dist = (a: Vec2, b: Vec2) => Math.hypot(b.x - a.x, b.z - a.z)
export const fromAngle = (angle: number, r = 1): Vec2 => ({ x: Math.cos(angle) * r, z: Math.sin(angle) * r })
export const bearing = (a: Vec2, b: Vec2) => Math.atan2(b.z - a.z, b.x - a.x)
export const delta = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from))
export const point = (a: Vec2): Vec2 => ({ x: a.x, z: a.z })
export const offset = (v: Vec2, angle: number, r: number) => {
  const d = fromAngle(angle, r)
  return { x: v.x + d.x, z: v.z + d.z }
}

// The duel axis sets spawn positions and rotates the pairs of brush patches.
export const AXIS = -Math.PI / 5
const c = Math.cos(AXIS), s = Math.sin(AXIS)
export const field = (along: number, across = 0) => ({ x: c * along - s * across, z: s * along + c * across })
export const ARENA_RADIUS = 13.6
export const BUSHES = [AXIS + .73, AXIS - .73, AXIS + Math.PI + .73, AXIS + Math.PI - .73]
export const BRUSH_SPAN = .315
export const BRUSH_RADIUS = 8.94
export const BRUSH_DEPTH = 1.2

// Use the same elliptical patches in polar coordinates for combat and grass placement.
export function brushAt(p: Vec2) {
  const r = Math.hypot(p.x, p.z)
  if (Math.abs(r - BRUSH_RADIUS) > BRUSH_DEPTH) return -1
  const a = Math.atan2(p.z, p.x)
  return BUSHES.findIndex(mid => (delta(mid, a) / BRUSH_SPAN) ** 2 + ((r - BRUSH_RADIUS) / BRUSH_DEPTH) ** 2 <= 1)
}
export function playable(v: Vec2): Vec2 {
  const r = Math.hypot(v.x, v.z)
  return r > ARENA_RADIUS ? fromAngle(Math.atan2(v.z, v.x), ARENA_RADIUS) : point(v)
}

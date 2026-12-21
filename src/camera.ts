import { concealed } from './engine'
import { clamp, dist, playable } from './field'
import { lift } from './scoring'
import { focusAmount, flashPower } from './highlights'
import type { GameState, Vec2 } from './types'

export const TILT = Math.PI * .232
export const DEPTH = Math.sin(TILT)
export const RISE = Math.cos(TILT)
export const FOV = 31
export const HEIGHT = .78

/** Pinhole projection with camera dolly. The ground inverse does not depend on GPU readback. */
export class View {
  x = 0
  z = 0
  yaw = 0
  zoom = 1
  manual = 1
  private normal?: { x: number; z: number; zoom: number }
  constructor(public width: number, public height: number) { }
  get focal() { return this.height / (2 * Math.tan(FOV * Math.PI / 360)) }
  get distance() { return this.focal / this.zoom }
  project(p: Vec2, height = 0) {
    const dx = p.x - this.x, dz = p.z - this.z
    const h = height - HEIGHT, sn = Math.sin(this.yaw), cs = Math.cos(this.yaw)
    const lateral = dx * cs - dz * sn, forward = dx * sn + dz * cs
    const scale = this.focal / Math.max(.01, this.distance - forward * RISE - h * DEPTH)
    return { x: this.width / 2 + lateral * scale, y: this.height / 2 + (forward * DEPTH - h * RISE) * scale, scale }
  }
  pick(x: number, y: number, height = 0): Vec2 {
    const slope = (y - this.height / 2) / this.focal
    const h = HEIGHT - height
    const forward = (slope * (this.distance + h * DEPTH) - h * RISE) / (DEPTH + slope * RISE)
    const lateral = (x - this.width / 2) * (this.distance - forward * RISE + h * DEPTH) / this.focal
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw)
    return { x: this.x + lateral * cs + forward * sn, z: this.z + forward * cs - lateral * sn }
  }
  follow(s: GameState, dt: number, instant = false, reduced = false) {
    // Follow and frame both fighters independently of the temporary camera push.
    if (this.normal) { Object.assign(this, this.normal); this.normal = undefined }
    const { p1, p2 } = s, ready = s.status === 'idle'
    const solo = s.mode === '1p' && !s.exhibition
    const midX = (p1.x + p2.x) * .5, midZ = (p1.z + p2.z) * .5
    const lead = solo && !concealed(s, p2) ? .19 : 0
    // Leave the stone edge in view when the local fighter overshoots it.
    const focus = playable(p1)
    const x = ready ? -.19 : solo ? focus.x + clamp((p2.x - focus.x) * lead, -1.72, 1.72) : midX
    const z = ready ? -.75 : solo ? focus.z + clamp((p2.z - focus.z) * lead, -1.46, 1.46) : midZ
    const ease = (ms: number) => instant ? 1 : 1 - Math.exp(-dt / ms)
    const yaw = ready ? -.018 : clamp(x * .009, -.12, .12)
    this.yaw += (yaw - this.yaw) * ease(310)
    const kick = reduced ? 0 : clamp(s.screenShakeMs / 200, 0, 1) ** 2 * .15
    this.x += (x - this.x) * ease(117) + Math.sin(s.elapsedMs * .19 + s.hitStopMs * .21) * kick
    this.z += (z - this.z) * ease(117) + Math.cos(s.elapsedMs * .17 + s.hitStopMs * .31) * kick
    let scale = ready ? Math.min(this.width / 15.8, this.height / 21.4) :
      Math.min(this.width / 17.4, this.height / 12.05) * this.manual
    if (s.exhibition) scale = Math.min(this.width / 14.2, this.height / 14.5)
    if (!ready && !solo) {
      // Solve the perspective frustum at both fighters, reserving headroom and the action bar.
      for (const f of [p1, p2]) {
        const dx = f.x - this.x, dz = f.z - this.z
        const x = Math.abs(dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw))
        const z = dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)
        const margin = Math.max((x + 2.18) * this.focal / (this.width * .48), (Math.abs(z) * DEPTH + 2.23) * this.focal / (this.height * .345))
        scale = Math.min(scale, this.focal / (margin + z * RISE + .74))
      }
    }
    this.zoom += (scale - this.zoom) * ease(scale < this.zoom ? 110 : 288)
    // Protect the full airborne silhouette and both ends of a correction, even
    // when the follow camera can't keep up with a sudden change in position.
    if (!ready) {
      for (const f of [p1, p2]) {
        if (solo && f === p2 && concealed(s, f)) continue
        const jump = f.correction
        const snap = jump && s.networkMs - jump.at < 400 && dist(jump.from, jump.to) > 3
        if (!snap && lift(f) === 0 && !(s.staleMs > 80 && Math.hypot(f.vx, f.vz) > 10)) continue
        const fit = (p: Vec2) => {
          const dx = p.x - this.x, dz = p.z - this.z
          const x = dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw)
          const z = dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)
          const top = lift(p) + 2.85 - HEIGHT
          const y = Math.max(Math.abs(z * DEPTH - top * RISE), Math.abs(z * DEPTH + HEIGHT * RISE))
          const margin = Math.max((Math.abs(x) + 3.2) / (this.width * .46), (y + .45) / (this.height * .32))
          const distance = margin * this.focal + z * RISE + top * DEPTH
          if (distance > 0) this.zoom = Math.min(this.zoom, this.focal / distance)
        }
        fit(f)
        if (snap) fit(jump.from)
      }
    }
    if (ready || reduced) return
    const shot = s.spotlight
    const push = shot && !concealed(s, s[shot.owner]) ? focusAmount(s.stageMs - shot.at) : 0
    const glitch = flashPower(s)
    if (!push && !glitch) return
    this.normal = { x: this.x, z: this.z, zoom: this.zoom }
    if (shot && push) {
      // Dolly in world space. Projection, picking, rigs and VFX all use this same pose.
      const rival = shot.owner === 'p1' ? s.p2 : s.p1
      const lead = concealed(s, rival) ? 0 : .12
      this.x += (shot.x - this.x + clamp((rival.x - shot.x) * lead, -1.05, 1.05)) * push
      // Leave room above the nearer helmet for the nameplate and broadcast.
      this.z += (shot.z - this.z + clamp((rival.z - shot.z) * lead, -.42, 0) - .47) * push
      const close = Math.min(this.width / 8.4, this.height / 7.25)
      this.zoom += (Math.max(this.zoom, close) - this.zoom) * push
    }
    this.x += Math.sin(s.stageMs * .118) * glitch * .23
    this.z += Math.cos(s.stageMs * .153) * glitch * .10
  }
}

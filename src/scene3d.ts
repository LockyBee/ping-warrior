import { t } from './i18n'
import { combatLabel } from './labels'
import { DEPTH, View } from './camera'
import { concealed } from './engine'
import { flight } from './network'
import { PARRY_STOP } from './highlights'
import { lift } from './scoring'
import { hidden, BRAZIERS, World } from './world'
import { ARENA_RADIUS, clamp, dist, field, offset } from './field'
import { arc, glow, gradient, line, oval, path, seedRandom, surface, TAU, type Pen } from './paint'
import {
  COLORS, DASH_RANGE, enemy, FIGHTER_RADIUS, LUNGE, MAX_HP, MELEE_HALF_ARC, MELEE_RANGE,
  WAVE_HEIGHT, WAVE_LIFETIME_MS, WAVE_ORIGIN, WAVE_RADIUS, WAVE_SPEED,
  type FighterState, type GameEvent, type GameState, type PlayerId, type Projectile, type Skill,
  type Vec2,
} from './types'

export interface Guide { id: PlayerId; skill: Skill; angle: number; target?: Vec2 }
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const frames = new Set(['damage', 'parry-reflect', 'slice', 'dash'])
const rand = seedRandom(1441)
const spores = Array.from({ length: 145 }, () => ({ x: rand() * 34 - 17, z: rand() * 25 - 12.5, t: rand() * TAU }))
function ring(c: Pen, v: View, p: Vec2, r: number, ink: string, width = 1, fill?: string) {
  c.beginPath()
  for (let i = 0; i <= 72; i++) {
    const k = v.project(offset(p, i * TAU / 72, r))
    c.lineTo(k.x, k.y)
  }
  c.closePath()
  if (fill) { c.fillStyle = fill; c.fill() }
  c.strokeStyle = ink; c.lineWidth = width; c.stroke()
}

function waveGuide(c: Pen, v: View, s: GameState, g: Guide) {
  const origin = s[g.id], foe = s[enemy(g.id)]
  const dx = Math.cos(g.angle), dz = Math.sin(g.angle)
  const forward = origin.x * dx + origin.z * dz
  const rim = Math.sqrt(Math.max(0, forward ** 2 + ARENA_RADIUS ** 2 - origin.x ** 2 - origin.z ** 2)) - forward
  const length = Math.max(.85, Math.min(rim + WAVE_RADIUS, WAVE_ORIGIN + WAVE_LIFETIME_MS * WAVE_SPEED / 1000))
  const at = (x: number, z = 0) => v.project({ x: origin.x + dx * x - dz * z, z: origin.z + dz * x + dx * z }, WAVE_HEIGHT)
  const start = at(WAVE_ORIGIN), end = at(length)
  const vx = foe.x - origin.x, vz = foe.z - origin.z
  const along = clamp(vx * dx + vz * dz, WAVE_ORIGIN, length)
  const linedUp = !concealed(s, foe) && Math.hypot(vx - dx * along, vz - dz * along) <= WAVE_RADIUS + FIGHTER_RADIUS
  const ink = linedUp ? '#ffe29a' : COLORS[g.id]
  const left = at(WAVE_ORIGIN, -WAVE_RADIUS), right = at(WAVE_ORIGIN, WAVE_RADIUS)
  const farL = at(length, -WAVE_RADIUS), farR = at(length, WAVE_RADIUS)
  const shade = gradient(c, start.x, start.y, end.x, end.y, ink + '0b', ink + '43', ink + '0d')
  c.save()
  path(c, [left.x, left.y, farL.x, farL.y, farR.x, farR.y, right.x, right.y], shade)
  for (const [a, b] of [[left, farL], [right, farR]]) {
    line(c, [a.x, a.y, b.x, b.y], '#001124b0', 3.5)
    line(c, [a.x, a.y, b.x, b.y], ink, 1.35)
  }
  c.setLineDash([7, 7])
  line(c, [start.x, start.y, end.x, end.y], '#ffffffad', 1.2)
  c.setLineDash([])
  const marker = clamp(g.target ? dist(origin, g.target) : 3.6, .85, length)
  for (const x of [marker - .31, marker]) {
    const l = at(x - .31, -.31), r = at(x - .31, .31), tip = at(x)
    line(c, [l.x, l.y, tip.x, tip.y, r.x, r.y], ink, 2.4)
  }
  if (linedUp) {
    const hit = v.project(foe, WAVE_HEIGHT)
    const r = clamp(hit.scale * .77, 18, 70)
    for (let i = 0; i < 4; i++) {
      const a = TAU * i / 4
      arc(c, hit.x, hit.y, r, '#291605b3', 4, a - .3, a + .3)
      arc(c, hit.x, hit.y, r, ink, 2, a - .3, a + .3)
    }
  }
  c.restore()
}

function guide(c: Pen, v: View, s: GameState, g: Guide) {
  if (g.skill === 'ranged') return waveGuide(c, v, s, g)
  const f = s[g.id]
  const project = (x: number, y: number) => v.project(offset(offset(f, g.angle, x), g.angle + Math.PI / 2, y))
  if (g.skill === 'parry') { ring(c, v, f, 1.22, '#79fde9', 2); return }
  if (g.skill === 'melee') {
    c.beginPath()
    const pos = v.project(f)
    c.moveTo(pos.x, pos.y)
    for (let i = -36; i <= 36; i++) {
      const k = v.project(offset(f, g.angle + MELEE_HALF_ARC * i / 36, MELEE_RANGE + LUNGE))
      c.lineTo(k.x, k.y)
    }
    c.closePath(); c.fillStyle = '#ffcc5532'; c.fill(); c.strokeStyle = '#ffeea9'; c.lineWidth = 2; c.stroke()
    return
  }
  const len = DASH_RANGE
  const shape = [[.62, -.25], [len - .68, -.25], [len - .68, -.44], [len, 0], [len - .68, .44], [len - .68, .25], [.62, .25]]
  const pts = shape.flatMap(([x, z]) => { const o = project(x, z); return [o.x, o.y] })
  const color = '#ca9aff'
  path(c, pts, color + '42', color, 1.25)
  const a = project(1, 0), b = project(len - .1, 0)
  line(c, [a.x, a.y, b.x, b.y], '#ffffff9a', 1)
}

function floor(c: Pen, v: View, f: FighterState, s: GameState) {
  const ink = COLORS[f.id]
  const signal = f.id === 'p1' || s.mode === '2p' ? flight(s, f.id) : null
  const wait = signal?.status === 'waiting' ? signal : null
  const order = wait?.packet.kind === 'move' ? wait.packet.point : null
  const target = order ?? f.target
  if (target) {
    const p = v.project(target)
    c.save()
    c.translate(p.x, p.y); c.scale(p.scale, p.scale * DEPTH)
    for (let i = 0; i < 4; i++) { c.rotate(Math.PI / 2); line(c, [.32, -.12, .2, 0, .32, .12], order ? '#ffbf57' : ink, .052) }
    c.restore()
  }
  const p = v.project(f)
  c.save()
  c.translate(p.x, p.y); c.scale(p.scale, p.scale * DEPTH)
  // Contact shadow is diffuse. Directional occlusion is rendered by the scene light.
  c.globalAlpha *= Math.max(0, 1 - lift(f))
  glow(c, 0, .03, .96, '#000314', .5)
  arc(c, 0, 0, .76, ink + 'a6', .026, -.48, 3.62)
  if (wait) {
    const fraction = clamp(wait.ms / Math.max(1, wait.packet.latencyMs), .025, .97)
    arc(c, 0, 0, .97, '#231706ca', .1)
    arc(c, 0, 0, .97, '#ffbf57', .056, -TAU / 4, TAU * (fraction - .25))
  }
  c.restore()
  if (f.dashUntil > s.elapsedMs || f.edgeRun) {
    const back = offset(f, f.dashAngle, f.edgeRun ? -4.8 : -2.8)
    const tail = v.project(back, .52 + lift(back))
    const head = v.project(f, .52 + lift(f))
    c.save()
    c.translate(head.x, head.y)
    c.rotate(Math.atan2(tail.y - head.y, tail.x - head.x))
    const length = Math.hypot(head.x - tail.x, head.y - tail.y)
    const trail = gradient(c, length, 0, 0, 0, '#9354fc00', '#b87effc0', '#fff6ff')
    c.globalCompositeOperation = 'lighter'
    glow(c, 0, 0, head.scale * .78, '#ba70ff', .48)
    for (let j = -1; j <= 1; j++) {
      const y = j * head.scale * .22
      const end = length * (1 - .11 * (j * j + j * .45))
      const width = head.scale * (j ? .033 : .066)
      path(c, [0, y - width, end, y * 1.65, 0, y + width], trail)
    }
    c.restore()
  }
}

function sword(c: Pen, f: FighterState, now: number) {
  const ranged = f.lastShot > f.lastSlash
  const p = (now - Math.max(f.lastShot, f.lastSlash)) / (ranged ? 145 : 260)
  if (p < 0 || p >= 1) return
  const sign = !ranged && f.chain === 2 ? -1 : 1
  c.save()
  c.translate(0, -.63)
  c.scale(1, sign * DEPTH)
  c.rotate(sign * (ranged ? f.angle : f.slashAngle))
  const start = -1.48 + p * 1.57
  const end = Math.min(1.54, .36 + p * 4.9)
  c.globalCompositeOperation = 'lighter'
  c.globalAlpha = Math.min(1, 1.47 - p * 1.46)
  const ink = !ranged && f.chain === 3 ? '#ffbd4c' : COLORS[f.id]
  const radius = ranged ? 1.12 + p * .38 : MELEE_RANGE + p * .41
  const g = c.createRadialGradient(0, 0, .75, 0, 0, radius)
  g.addColorStop(0, ink + '00'); g.addColorStop(.78, ink + '25'); g.addColorStop(1, ink + 'b7')
  c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, radius, start, end); c.fillStyle = g; c.fill()
  arc(c, 0, 0, radius, ink, .115, start, end)
  arc(c, 0, 0, radius - .06, '#fffce8', .046, start, end)
  arc(c, 0, 0, radius + .15, ink, .024, start + .21, end + .095)
  glow(c, Math.cos(end) * radius, Math.sin(end) * radius, .72, ink, .88)
  c.restore()
}

function ward(c: Pen, f: FighterState, now: number, time: number) {
  const left = f.parryActiveUntilMs - now
  if (left <= 0 && !f.parryFlashMs) return
  const r = 1.14 + (f.parryFlashMs ? (260 - f.parryFlashMs) / 320 : 0)
  const color = f.parryFlashMs ? '#ffda6e' : '#74ffe6'
  c.save()
  c.translate(0, -.78)
  c.globalAlpha = clamp(Math.max(left, f.parryFlashMs) / 120, 0, 1)
  const g = c.createRadialGradient(0, 0, .31, 0, 0, r)
  g.addColorStop(0, color + '00'); g.addColorStop(.78, color + '2b'); g.addColorStop(1, color + 'ae')
  if (!f.parryFlashMs) oval(c, 0, 0, r, r, g)
  arc(c, 0, 0, r, color, .033)
  c.rotate(time * .005)
  for (let i = 0; i < 6; i++) {
    c.rotate(TAU / 6)
    arc(c, 0, 0, r + .06, '#efffff', .029, .08, .87)
    path(c, [r, 0, r + .095, .047, r + .174, 0, r + .095, -.047], color)
  }
  c.restore()
}

// A moving crescent in world space. The two tips trail the leading edge.
function wave(c: Pen, p: Projectile, v: View, now: number) {
  const ink = p.reflectedCount ? '#ffca52' : COLORS[p.owner]
  const speed = Math.hypot(p.velocity.x, p.velocity.z)
  const dx = p.velocity.x / speed, dz = p.velocity.z / speed
  const age = now - p.spawnedAtMs
  const end = Math.min(1, age / 105)
  const head = v.project(p, WAVE_HEIGHT), foot = v.project(p)
  const at = (u: number, tail: number) => {
    const x = .05 - u * u * .6 - tail, z = u * WAVE_RADIUS
    return v.project({ x: p.x + dx * x - dz * z, z: p.z + dz * x + dx * z },
      WAVE_HEIGHT + .135 * u * (p.owner === 'p1' ? 1 : -1))
  }
  c.save()
  oval(c, foot.x, foot.y, .51 * foot.scale, .23 * foot.scale, '#00071c68')
  glow(c, foot.x, foot.y, foot.scale * 1.5, ink, .25)
  c.globalCompositeOperation = 'lighter'
  glow(c, head.x, head.y, head.scale * 1.18, ink, p.reflectedCount && age < 16 ? .18 : .62)
  for (let i = -5; i <= 5; i++) {
    const u = i / 5, tip = at(u, .07)
    const tail = at(u + .16 * u, (.86 + .65 * Math.abs(Math.sin(i * 7.7 + age * .01))) * end + .07)
    const paint = gradient(c, tail.x, tail.y, tip.x, tip.y, ink + '00', ink + '46', ink)
    line(c, [tail.x, tail.y, tip.x, tip.y], paint, head.scale * (i % 2 ? .027 : .063))
  }
  const spine: number[] = [], back: number[] = []
  for (let i = -14; i <= 14; i++) {
    const u = i / 14, a = at(u * 1.13, 0), b = at(u * 1.13, .32 * (1 - u * u))
    spine.push(a.x, a.y)
    back.unshift(b.x, b.y)
  }
  path(c, [...spine, ...back], ink + 'be')
  line(c, spine, ink + '66', head.scale * .185)
  line(c, spine, ink, head.scale * .083)
  line(c, spine.slice(4, -4), '#fffee9', head.scale * .045)
  for (let j = 0; j < 13; j++) {
    const t = (age * .004 + j * .32) % 1
    const o = at(Math.sin(j * 33) * (1 + .58 * t), t * 1.5 * end)
    c.globalAlpha = (1 - t) * end
    oval(c, o.x, o.y, 1.3, 1.3, '#ffeabe')
  }
  c.restore()
}

function splash(c: Pen, e: GameEvent, age: number, v: View) {
  const p = age / 460
  if (p >= 1) return
  c.save()
  const base = v.project(e)
  c.translate(base.x, base.y); c.scale(base.scale, base.scale); c.translate(0, -.58)
  c.globalCompositeOperation = 'lighter'
  const color = e.type === 'damage' ? '#ff8352' : e.type === 'dash' ? '#9958ff' : '#ffdf88'
  c.globalAlpha = (1 - p) ** 2
  glow(c, 0, 0, 1.79, color, .9)
  for (let j = 0; j < 17; j++) {
    const a = j * 2.41, r = (1 - (1 - p) ** 3) * (.95 + (j % 5) * .27)
    const x = r * Math.cos(a), y = r * Math.sin(a) + p * p * .96
    line(c, [x * .75, y * .75, x, y], j % 2 ? color : '#fffdc2', .016 + .015 * (j % 4))
  }
  c.restore()
}

// Time on the presentation clock keeps gold travelling while the fighters freeze.
function shockwave(c: Pen, v: View, s: GameState) {
  const shot = s.spotlight
  if (!shot || hidden(s, shot.owner) || motion.matches) return
  const age = s.stageMs - shot.at
  if (age >= 610) return
  const t = age / 610, u = 1 - (1 - t) ** 3
  const at = v.project(shot, .86)
  const radius = .95 + 3.35 * u
  c.save()
  c.globalAlpha = Math.min(1, 1.5 - t * 1.5)
  const vignette = c.createRadialGradient(at.x, at.y, 0, at.x, at.y, v.width * .56)
  vignette.addColorStop(0, '#00000000')
  vignette.addColorStop(.34, '#1e0a0022')
  vignette.addColorStop(1, '#08020bb3')
  c.fillStyle = vignette
  c.fillRect(0, 0, v.width, v.height)
  c.globalCompositeOperation = 'lighter'
  ring(c, v, shot, radius, '#f28b2577', 16, '#f0951012')
  ring(c, v, shot, radius, '#ffdf83', 3.6)
  ring(c, v, shot, radius + .10, '#fff8c1', 1.3)
  ring(c, v, shot, radius * .82, '#ffba40b0', 1.7)
  for (let i = 0; i < 48; i++) {
    const a = i * TAU / 48 + u * .4
    const inner = v.project(offset(shot, a, radius - .18))
    const outer = v.project(offset(shot, a, radius + (i % 4 ? .06 : .29)))
    line(c, [inner.x, inner.y, outer.x, outer.y], '#ffcf60', i % 4 ? 1.2 : 3)
  }
  c.translate(at.x, at.y)
  c.scale(at.scale, at.scale)
  glow(c, 0, 0, 2.25, '#ffad33', .17)
  for (let i = 0; i < 56; i++) {
    const a = i * 2.4, energy = .5 + .5 * Math.cos(17.13 * i)
    const r = .91 + u * (1.3 + energy * 3.8)
    const x = Math.cos(a), y = Math.sin(a) * .85
    const tail = r - (.04 + energy ** 3 * .71) * (1 - t)
    line(c, [x * tail, y * tail, x * r, y * r], i % 3 ? '#ffb32f' : '#fff5ca', .009 + .018 * energy)
    if (i % 5 === 0) glow(c, x * r, y * r, .15, '#ffbc43', .94)
  }
  // Flare originates at the shield instead of washing out the fighter.
  if (age < PARRY_STOP + 100) {
    const dir = s[shot.owner].angle
    c.translate(Math.cos(dir) * 1.09, Math.sin(dir) * .71)
    c.globalAlpha *= Math.min(1, (PARRY_STOP + 100 - age) / 170)
    glow(c, 0, 0, .89, '#ffab27', .77)
    c.rotate(-.26)
    for (let i = 0; i < 4; i++) {
      c.rotate(Math.PI / 2)
      path(c, [-.08, 0, 0, i % 2 ? 1.65 : .77, .08, 0], '#fff9c4')
    }
  }
  c.restore()
}

function health(c: Pen, s: GameState, f: FighterState, x: number, y: number, scale: number, name: string) {
  const w = clamp(scale * 1.56, 58, 104), h = clamp(w * .087, 5, 8)
  const team = COLORS[f.id], left = x - w / 2
  const inCover = concealed(s, f)
  const label = name + (inCover ? t(' · HIDDEN', ' · 隐蔽') : '')
  c.save()
  c.fillStyle = '#080e1b'; c.strokeStyle = '#ad9158'; c.lineWidth = 1
  c.fillRect(left - 2, y - 2, w + 4, h + 4); c.strokeRect(left - 2, y - 2, w + 4, h + 4)
  c.fillStyle = gradient(c, 0, y, 0, y + h, team, '#ffffff', team, f.id === 'p1' ? '#0080f7' : '#d61320')
  for (let i = 0; i < f.hp; i++)c.fillRect(left + i * w / MAX_HP, y, w / MAX_HP - 1, h)
  c.fillStyle = inCover ? '#91ffdb' : '#f2ecdc'; c.textAlign = 'center'; c.lineWidth = 3; c.strokeStyle = '#081223'
  c.font = 'bold 11px system-ui'
  c.strokeText(label, x, y - 7, 105); c.fillText(label, x, y - 7, 105)
  c.restore()
}


export class DuelScene {
  names = { p1: 'P1', p2: 'P2' }
  private readonly c: Pen
  readonly view = new View(0, 0)
  private readonly world: World
  private bursts: GameEvent[] = []
  private readonly fog = surface(360, 150)
  private time = 0
  private dpr = 1
  private first = true
  private order: { where: Vec2; at: number } | null = null

  constructor(private canvas: HTMLCanvasElement) {
    this.c = canvas.getContext('2d')!
    this.world = new World(canvas)
    this.resize()
    for (let i = 0; i < 48; i++)glow(this.fog, 60 + rand() * 240, 60 + rand() * 30, 27 + rand() * 32, '#79c6e4', .052)
  }
  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.view.width = this.canvas.clientWidth
    this.view.height = this.canvas.clientHeight
    this.canvas.width = Math.round(this.view.width * this.dpr)
    this.canvas.height = Math.round(this.view.height * this.dpr)
    this.world.resize(this.view)
    this.first = true
  }
  markMove(where: Vec2, at: number) { this.order = { where, at } }
  reset() { this.order = null; this.bursts = []; this.first = true; this.view.manual = 1 }
  events(s: GameState) { for (const e of s.events) if (frames.has(e.type)) this.bursts.push(e) }
  follow(s: GameState, dt: number) {
    this.view.follow(s, dt, this.first, motion.matches)
    this.first = false
  }
  render(s: GameState, dt: number, guides: Guide[]) {
    const c = this.c, v = this.view, now = s.elapsedMs
    this.time += dt
    const t = this.time
    this.world.draw(s, v, t, dt, motion.matches)
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    c.clearRect(0, 0, v.width, v.height)
    c.lineCap = c.lineJoin = 'round'
    c.save()
    c.globalCompositeOperation = 'lighter'
    for (const fire of BRAZIERS) {
      const { x, y, scale } = v.project(fire, 1.49)
      glow(c, x, y, scale * 1.56, '#ff6214', .54 + .16 * Math.sin(t * .008 + x))
      for (let k = 0; k < 7; k++) {
        const q = (t * .0021 + k / 7) % 1
        const w = scale * (.18 - q * .145)
        oval(c, x + Math.sin(t * .009 + k * 2.4) * w * .74 + Math.sin(q * 3 + t * .005) * scale * .064, y - q * .58 * scale, w * .73, w * 1.36, k % 2 ? '#fc711b' : '#ff952c')
      }
      glow(c, x, y, scale * .29, '#fff893', .99)
      for (let i = 0; i < 7; i++) {
        const h = (t * .0009 + i * .37) % 1
        oval(c, x + Math.sin(h * 6 + i) * h * scale * .24, y - h * scale * .8, .94, 1.41, '#ffd553')
      }
    }
    for (let j = 0; j < 12; j++) {
      const w = v.project(field(Math.sin(t * .00023 + j * 2.35) * 7, (j % 2 ? 1 : -1) * (6 + j * .46)), .92)
      c.globalAlpha = .42 + .24 * Math.cos(t * .00052 + j)
      c.drawImage(this.fog.canvas, w.x - 4.4 * w.scale, w.y - 1.6 * w.scale, 8.8 * w.scale, 3.2 * w.scale)
    }
    for (const p of spores) {
      c.globalAlpha = Math.max(0, Math.sin(p.t + t * .0011)) * .85
      const { x, y, scale } = v.project({ x: p.x + Math.sin(t * .00065 + p.t) * .54, z: p.z }, 1.16 + Math.cos(p.t + t * .0007) * .62)
      const ink = p.t > 4 ? '#ffbe59' : '#61eeff'
      glow(c, x, y, .092 * scale, ink, .67)
      oval(c, x, y, 1, 1.36, ink)
    }
    c.restore()
    if (this.order) {
      const p = (s.networkMs - this.order.at) / 310
      if (p >= 1) this.order = null
      else {
        c.save()
        c.globalAlpha = 1 - p
        ring(c, v, this.order.where, .13 + .62 * Math.sqrt(p), '#90ffe5', 2.5, '#48e5a828')
        c.restore()
      }
    }
    for (const info of guides) guide(c, v, s, info)
    const fighters = [s.p1, s.p2].filter(f => !hidden(s, f.id))
    for (const f of fighters) {
      const jump = f.correction
      if (jump && s.networkMs - jump.at < 400) {
        const age = (s.networkMs - jump.at) / 400
        const from = v.project(jump.from, .92 + lift(jump.from)), to = v.project(jump.to, .92)
        const ink = jump.outside ? '#ffd976' : COLORS[f.id]
        c.save()
        c.globalCompositeOperation = 'lighter'
        c.globalAlpha = (1 - age) ** 2
        const trail = gradient(c, from.x, from.y, to.x, to.y, ink, '#fffbe6', ink)
        for (let j = -2; j <= 2; j++) {
          const d = j * (3 + 18 * age)
          line(c, [from.x - d, from.y + d, to.x - d * .5, to.y + d * .5], trail, j ? 1.3 : 4)
        }
        for (const pt of [from, to]) {
          glow(c, pt.x, pt.y, pt.scale, ink, .72)
          arc(c, pt.x, pt.y, (.35 + age) * pt.scale, ink, 2, 0, TAU)
        }
        c.restore()
      }
      floor(c, v, f, s)
      const p = v.project(f, lift(f))
      c.save()
      c.translate(p.x, p.y); c.scale(p.scale, p.scale)
      if (f.cast?.kind === 'ranged') {
        const charge = v.project(offset(f, f.cast.angle, .79), 1.06)
        glow(c, (charge.x - p.x) / p.scale, (charge.y - p.y) / p.scale, .83, COLORS[f.id], .84)
      }
      sword(c, f, now); ward(c, f, now, t)
      c.restore()
    }
    for (const p of s.projectiles) wave(c, p, v, now)
    this.bursts = this.bursts.filter(e => now - e.atMs < 460)
    for (const e of this.bursts) {
      if (e.type === 'parry-reflect' && s.spotlight && s.spotlight.owner === e.owner &&
          s.stageMs - s.spotlight.at < 700 && !motion.matches) continue
      splash(c, e, now - e.atMs, v)
    }
    shockwave(c, v, s)
    const bars = (s.status === 'idle' || s.exhibition ? [] : fighters).map(f => {
      const h = lift(f)
      return { f, pos: v.project(offset(f, f.angle, Math.sin(h * .35)), 2.62 + h) }
    }).sort((a, b) => a.pos.y - b.pos.y)
    const min = v.height * .14
    let lastX = -1000, lastY = 0
    for (const { f, pos } of bars) {
      if (pos.x < 0 || pos.x > v.width) continue
      pos.x = clamp(pos.x, 56, v.width - 56)
      let y = Math.max(min, pos.y - 14)
      if (Math.abs(pos.x - lastX) < 111 && y - lastY < 33) y = lastY + 33
      const name = f.id === 'p2' && s.mode === '1p' ? 'AI' : this.names[f.id]
      health(c, s, f, pos.x, y, pos.scale, name)
      lastX = pos.x; lastY = y
    }
    if (!s.exhibition && s.status === 'playing' && s.mode === '1p' && !hidden(s, 'p2')) {
      const pos = v.project(s.p2, 1.2)
      const dx = pos.x - v.width / 2, dy = pos.y - v.height / 2
      const factor = Math.max(Math.abs(dx) / (v.width * .466), Math.abs(dy) / (v.height * .36))
      if (factor > 1) {
        c.save()
        c.translate(v.width / 2 + dx / factor, v.height / 2 + dy / factor)
        c.rotate(Math.atan2(dy, dx))
        path(c, [11, 0, -9, -8, -5, 0, -9, 8], COLORS.p2, '#311015', 2)
        c.restore()
      }
    }
    for (const a of s.callouts) {
      const p = (now - a.createdAtMs) / 850
      if (p >= 1) continue
      const { x, y } = v.project(a, 1.7 + p * 2.22)
      c.save()
      c.font = 'bold ' + Math.round(18 * (1.19 - p * .29)) + 'px Georgia'
      c.fillStyle = a.color; c.strokeStyle = '#130c14'; c.lineWidth = 4; c.textAlign = 'center'
      c.globalAlpha = clamp((1 - p) * 2, 0, 1)
      const text = combatLabel(a.text)
      c.strokeText(text, x, y); c.fillText(text, x, y)
      c.restore()
    }
  }
}

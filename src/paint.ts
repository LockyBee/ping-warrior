export type Pen = CanvasRenderingContext2D
type Ink = string | CanvasGradient
export const TAU = Math.PI * 2
export function path(c: Pen, pts: number[], fill: Ink, stroke?: Ink, w = .02) {
  c.beginPath()
  c.moveTo(pts[0], pts[1])
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1])
  c.closePath()
  c.fillStyle = fill
  c.fill()
  if (stroke) { c.lineWidth = w; c.strokeStyle = stroke; c.stroke() }
}

export function line(c: Pen, pts: number[], ink: Ink, width: number) {
  c.beginPath()
  c.moveTo(pts[0], pts[1])
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1])
  c.strokeStyle = ink
  c.lineWidth = width
  c.stroke()
}

export function oval(c: Pen, x: number, y: number, w: number, h: number, ink: Ink, tilt = 0) {
  c.beginPath()
  c.ellipse(x, y, w, h, tilt, 0, TAU)
  c.fillStyle = ink
  c.fill()
}

export function arc(c: Pen, x: number, y: number, r: number, ink: Ink, width: number, start = 0, end = TAU) {
  c.beginPath()
  c.arc(x, y, r, start, end)
  c.lineWidth = width
  c.strokeStyle = ink
  c.stroke()
}

export function glow(c: Pen, x: number, y: number, r: number, hex: string, strength = 1) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, hex)
  g.addColorStop(.44, hex + '64')
  g.addColorStop(1, hex + '00')
  const before = c.globalAlpha
  c.globalAlpha *= strength
  c.fillStyle = g
  c.fillRect(x - r, y - r, r * 2, r * 2)
  c.globalAlpha = before
}

export function gradient(c: Pen, x: number, y: number, x2: number, y2: number, ...colors: string[]) {
  const g = c.createLinearGradient(x, y, x2, y2)
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
  return g
}

export function seedRandom(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export function surface(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const pen = canvas.getContext('2d')!
  pen.lineJoin = pen.lineCap = 'round'
  return pen
}

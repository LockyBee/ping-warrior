import { gradient, line, path, seedRandom, type Pen } from './paint'
import { rgbPng } from './rgb-png'
import { computeRank, rankLines } from './ranks'
import { COLORS, type GameState, type PlayerId, type RankTier } from './types'
import { isChinese, t } from './i18n'

export const WIDTH = 1200, HEIGHT = 630

// Both lines are art-directed. Rank IDs stay stable in match state and saved scores.
const zhRanks: Record<RankTier, [string, string]> = {
  '999ms PSYCHIC GOD': ['999 毫秒', '预判之神'],
  'FIBER OPTIC MENACE': ['光纤', '暴君'],
  'AIRPLANE WI-FI SURVIVOR': ['高空断网', '幸存者'],
  'PACKET LOSS VICTIM': ['丢包', '受害者'],
  'BLAME THE ROUTER': ['先把锅甩给', '路由器'],
  'PRIORITY PACKET': ['高优', '数据包'],
  'LOCALHOST LEGEND': ['局域网', '战神'],
  'SKILL ISSUE OFFLINE': ['零延迟', '甩锅失败'],
  'DEADLOCK DETECTED': ['双端', '死锁'],
}

export function rankCopy(rank: RankTier, choice = 0) {
  const pool = rankLines[rank]
  const [en, zh] = pool[(choice >>> 0) % pool.length]
  if (isChinese()) {
    const [first, second] = zhRanks[rank]
    return { title: [first, second], rank: first + second, line: zh }
  }
  const words = rank.split(' ')
  const cut = rank === '999ms PSYCHIC GOD' || rank === 'BLAME THE ROUTER' ? 1 : words.length - 1
  return { title: [words.slice(0, cut).join(' '), words.slice(cut).join(' ')], rank, line: en }
}

export function cardData(s: GameState, id: PlayerId, name: string) {
  const f = s[id], won = s.winner === id
  const rank = computeRank(s, id)
  // Only final match data participates. Redraws never consume combat RNG.
  const choice = s.seed + f.score + Math.round(s.elapsedMs) + f.packetsLost + (id === 'p2' ? 1 : 0)
  return {
    id, name, ...rankCopy(rank, choice), won,
    result: s.winner === 'draw' ? t('DRAW', '平局') : won ? t('VICTORY', '胜利') : t('DEFEAT', '落败'),
    mode: s.mode === '2p' ? t('LOCAL 2P', '本地双人') : t('1P VS AI', '单人对战 AI'),
    finish: s.winReason === 'ko' ? t('KO', '击倒') : t('POINTS', '积分'),
    duration: (s.elapsedMs / 1000).toFixed(1) + t(' s', ' 秒'),
    score: f.score.toLocaleString('en-US'),
    parry: f.perfectParries ? f.maxPingParried + ' ms' : '—',
    count: String(f.perfectParries),
  }
}
type Card = ReturnType<typeof cardData>

function lettering(c: Pen, text: string, x: number, y: number, max: number, size: number,
  fill: string | CanvasGradient, face = '800', family = '"Segoe UI",system-ui,sans-serif') {
  c.font = face + ' ' + size + 'px ' + family
  const m = c.measureText(text)
  const width = c.textAlign === 'center'
    ? Math.max(m.width, 2 * m.actualBoundingBoxRight, 2 * m.actualBoundingBoxLeft)
    : Math.max(m.width, m.actualBoundingBoxRight) + Math.max(0, m.actualBoundingBoxLeft)
  if (width > max) c.font = face + ' ' + Math.floor(size * max / width) + 'px ' + family
  c.fillStyle = fill
  c.fillText(text, x, y)
}

export function drawCard(canvas: HTMLCanvasElement, data: Card, portraits: HTMLImageElement, logo: HTMLImageElement) {
  const { id, rank, result } = data
  const display = getComputedStyle(document.documentElement).getPropertyValue('--display').trim()
  const blue = id === 'p1'
  const ink = COLORS[id], gold = '#f7cf84', shadow = blue ? '#061022' : '#160d1a'
  canvas.width = WIDTH
  canvas.height = HEIGHT
  canvas.setAttribute('aria-label', [
    data.name, result, rank, data.line, data.score + t(' points', ' 分'), data.parry + t(' peak parry', ' 最高弹反延迟'),
    data.count + t(' perfect parries', ' 次完美弹反'), data.finish, data.duration,
  ].join(' · '))
  const c = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
  c.fillStyle = shadow
  c.fillRect(0, 0, WIDTH, HEIGHT)
  if (portraits.naturalWidth) {
    c.save()
    if (blue) { c.translate(1200, 0); c.scale(-1, 1) }
    const w = portraits.naturalWidth / 2
    c.drawImage(portraits, blue ? 0 : w, 0, w, portraits.naturalHeight, blue ? -172 : 554, -103, 818, 818)
    c.restore()
  }
  const blend = c.createLinearGradient(0, 0, 1200, 160)
  blend.addColorStop(0, shadow)
  blend.addColorStop(.43, shadow)
  blend.addColorStop(.53, shadow + 'dc')
  blend.addColorStop(.7, shadow + '14')
  blend.addColorStop(1, '#00000000')
  c.fillStyle = blend
  c.fillRect(0, 0, WIDTH, HEIGHT)
  c.fillStyle = gradient(c, 0, 325, 0, 490, '#01061100', '#010817d9')
  c.fillRect(0, 325, WIDTH, HEIGHT - 325)
  const glow = c.createRadialGradient(0, 300, 0, 0, 300, 550)
  glow.addColorStop(0, ink + '25')
  glow.addColorStop(1, ink + '00')
  c.fillStyle = glow
  c.fillRect(0, 0, 575, HEIGHT)
  const rand = seedRandom(919)
  for (let i = 0; i < 62; i++) {
    const x = rand() * 1170, y = rand() * 470
    if (x > 49 && x < 580 && y > 120) continue
    line(c, [x, y, x + 3 + rand() * 7, y - 2 - rand() * 5], i % 3 ? ink + '5c' : '#ffc04a88', 1 + rand())
  }
  // Angled gold frame, cut corners and the three-bar signal mark.
  line(c, [17, 455, 17, 49, 47, 18, 1182, 18, 1182, 460], '#f3ce8261', 2)
  line(c, [17, 137, 17, 49, 47, 18, 180, 18], gold, 4)
  for (let i = 0; i < 3; i++) {
    const x = 1082 + i * 24
    path(c, [x, 18, x + 15, 18, x + 37, 40, x + 22, 40], gold)
  }

  if (logo.naturalWidth) {
    c.imageSmoothingQuality = 'high'
    c.drawImage(logo, 54, 24, 103 * logo.naturalWidth / logo.naturalHeight, 103)
  }
  line(c, [198, 56, 186, 94], '#c5a776', 2)
  lettering(c, data.mode, 216, 83, 310, 24, '#c6d7e7', '700', display)
  path(c, [57, 133, 202, 133, 191, 170, 46, 170], data.won ? gold : ink)
  c.textAlign = 'center'
  lettering(c, result, 124, 160, 132, 24, '#071225', '700', display)
  c.textAlign = 'left'
  lettering(c, id.toUpperCase() + '  /  ' + data.name.toUpperCase(), 219, 163, 400, 29, ink)
  // Both helmets face into the card. Keep the title left of the visor and the quip above the rail.
  const { title } = data
  c.save()
  c.shadowColor = '#000816'
  c.shadowBlur = 4
  c.shadowOffsetY = 3
  c.letterSpacing = isChinese() ? '3px' : '1px'
  for (let i = 0; i < 2; i++) {
    const y = i ? 353 : 263
    const paint = i ? gradient(c, 0, y - 70, 0, y, '#fff6c8', '#ffca68', '#e9a04a')
      : gradient(c, 0, y - 70, 0, y, '#ffffff', '#e2edf6', '#b7cddd')
    const size = isChinese() ? (i ? 80 : 72) : (i ? 98 : 88)
    lettering(c, title[i], 52, y, 580, size, paint, '700', display)
  }
  c.restore()
  lettering(c, data.line, 57, 412, 606, 29, '#e6eaf3', '500')

  const rail = [16, 462, 395, 462, 415, 448, 781, 448, 801, 462, 1184, 462, 1184, 581, 1151, 614, 16, 614]
  path(c, rail, gradient(c, 0, 446, 0, 616, '#172538', '#081325', '#030c18'), '#af8d56', 2)
  line(c, [16, 462, 395, 462, 415, 448, 781, 448, 801, 462, 1184, 462], gold, 3)
  path(c, [584, 448, 600, 437, 616, 448, 600, 459], gold)
  for (const x of [300, 600, 900]) line(c, [x, 487, x, 588], '#f9ce7d53', 2)
  c.textAlign = 'center'
  const stats = [
    [t('SCORE', '本局得分'), data.score], [t('MAX PING PARRIED', '最高弹反延迟'), data.parry],
    [t('PERFECT PARRIES', '完美弹反次数'), data.count], [t('DECIDED BY', '胜负判定'), data.finish],
  ]
  for (let i = 0; i < stats.length; i++) {
    const x = [158, 450, 750, 1042][i]
    lettering(c, stats[i][0], x, 507, 270, 21, '#c8d5e3', '700')
    lettering(c, stats[i][1], x, i === 3 ? 558 : 573, 258, i === 3 ? 47 : 56,
      i === 0 ? ink : i === 3 ? gold : '#fff7e6', '700', display)
  }
  lettering(c, data.duration, 1042, 590, 255, 21, gold)
}

export async function downloadShareCard(canvas: HTMLCanvasElement, data: Card) {
  const c = canvas.getContext('2d')!
  const png = await rgbPng(c.getImageData(0, 0, WIDTH, HEIGHT))
  const url = URL.createObjectURL(png)
  const link = document.createElement('a')
  link.download = 'ping-warrior-' + (data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || data.id) + '.png'
  link.href = url
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 15000)
}

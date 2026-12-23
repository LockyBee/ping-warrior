import { keyName, movementLabel, skillsFor, slotFor, type Layout } from './bindings'
import { ARENA_RADIUS, clamp } from './field'
import { glow, line, oval } from './paint'
import { COLORS, PLAYERS, type GameState, type PlayerId, type Skill } from './types'
import { t } from './i18n'
import { bonusName, linkName, skillName } from './labels'
import { canEarnChaos, CHAOS_NAMES, type Bonus } from './scoring'
import { SIGNAL_MS, SPOTLIGHT_MS } from './highlights'
import { flight, CRITICAL_MS, HIGH_PING_MS, MAX_PING_MS, linkAt, PING_SAMPLE_MS, WAIT_MARK_MS } from './network'

export const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const app = el('app')
const wire = el<HTMLCanvasElement>('wire-canvas')
const pen = wire.getContext('2d')!
const timer = el('hud-time')
const phase = el('link-label')
const chart = el<HTMLCanvasElement>('ping-graph')
const graph = chart.getContext('2d')!
const ping = el('hud-ping')
const announcement = el('announce')
const opening = el('opening-tip')
const OPENING_MS = 2500
const broadcast = el('broadcast')
const meta = el('cast-meta')
const headline = el('cast-head')
const actions = { p1: el('p1-actions'), p2: el('p2-actions') }
const earned = { p1: el('p1-earned'), p2: el('p2-earned') }
const points = { p1: el('hud-p1-score'), p2: el('hud-p2-score') }
const feeds: Record<PlayerId, { key: Bonus; amount: number; until: number }[]> = { p1: [], p2: [] }
const tooltips: Record<Skill, () => string> = {
  ranged: () => t('Hold to aim a sword wave. Release to fire straight ahead. Right-click to cancel.', '按住瞄准，松开发射直线剑气。右键取消。'),
  melee: () => t('Step in and slash. Cut sword waves out of the air. Every third swing hits twice as hard.', '上前横斩，可斩断飞来的剑气。第三刀造成双倍伤害。'),
  dash: () => t('Burst in the chosen direction. Dodge an incoming shot or close the gap.', '向指定方向突进，躲开攻击或拉近距离。'),
  parry: () => t('Reflect a wave or repel a blade for 330 ms. The higher the ping, the more points.', '在 330 毫秒内反弹剑气或震退近战对手。延迟越高，得分越高。'),
}
const easyTips = {
  ranged: () => t('Tap to fire a wave at your rival.', '轻按一次，自动瞄准对手发射剑气。'),
  dash: () => t('Dash toward your rival.', '自动朝对手突进。'),
  parry: () => t('Reflect a wave or repel a blade. Your parry lasts 25% longer.', '弹回剑气或震退近战对手。弹反窗口延长 25%。'),
}
const lossAt = { p1: -2000, p2: -2000 }
const hints: Partial<Record<PlayerId, { node: HTMLElement; text: HTMLElement; standard: string; dash: string }>> = {}
let pointerControls = false
let easyControls = false
let waveKey = ''
let until = 0
const slots: { id: PlayerId; skill: Skill; btn: HTMLButtonElement; cd: HTMLElement }[] = []
function write(node: HTMLElement, str: string) { if (node.textContent !== str) node.textContent = str }

function openingGuide(layout: Layout, two: boolean) {
  const tag = (label: string) => {
    const b = document.createElement('b')
    b.textContent = label
    opening.append(b)
  }
  const prompt = (key: string, action: string) => {
    const span = document.createElement('span'), kbd = document.createElement('kbd')
    kbd.textContent = key
    span.append(kbd, action)
    opening.append(span)
  }
  const movement = (id: PlayerId) => {
    const label = movementLabel(layout[id].move)
    return label.length <= 8 ? label : t('Keys', '方向键')
  }
  opening.replaceChildren()
  if (two) {
    prompt(movement('p1'), 'P1')
    prompt(movement('p2'), 'P2')
    tag(t('Tap Wave to auto-aim', '轻按剑气自动瞄准'))
  } else {
    if (easyControls) tag(t('Easy', '新手'))
    prompt(pointerControls ? t('Right-click', '右键') : movement('p1'), t('Move', '移动'))
    prompt(waveKey, easyControls ? t('Auto-aim', '自动瞄准') : pointerControls ? t('Hold to aim', '按住瞄准') : skillName('ranged'))
    prompt(keyName(layout.p1.parry[0]), skillName('parry'))
  }
}

// Refresh labels in place when rebinding mid-duel, preserving active score feeds.
export function updateKeys(layout: Layout) {
  const two = !!hints.p2
  waveKey = keyName(layout.p1.ranged[0])
  openingGuide(layout, two)
  const skills = skillsFor(easyControls).map(skill => keyName(layout.p1[skill][0])).join('')
  const move = movementLabel(layout.p1.move)
  const title = (pointerControls ? t('Mouse', '鼠标') : move) + ' + ' + skills
  el('scheme').textContent = title.length <= 12 ? title : pointerControls ? t('Mouse + keys', '键鼠') : t('Keyboard', '键盘')
  el('scheme').dataset.short = pointerControls ? t('Mouse', '鼠标') : move.length <= 4 ? move : t('Keys', '键盘')
  el('mute-btn').title = two || slotFor(layout, 'KeyM') ? t('Sound', '声音') : t('Sound (M)', '声音 (M)')
  el('help-btn').title = two || slotFor(layout, 'Slash') ? t('How to play', '玩法说明') : t('How to play (?)', '玩法说明 (?)')
  for (const id of PLAYERS) {
    const hint = hints[id], controls = layout[id]
    if (!hint) continue
    const wave = keyName(controls.ranged[0])
    const aim = easyControls ? t('Auto-aim', '自动瞄准') : t('Hold ' + wave + ' to aim', '按住 ' + wave + ' 瞄准')
    if (!two) write(hint.node.querySelector('b')!, easyControls ? t('EASY  ·  ', '新手  ·  ') : '')
    const movement = pointerControls ? t('Right-click', '右键') : movementLabel(controls.move)
    const trim = controls.adjust.map(keyName).join(' / ')
    hint.standard = movement + t(' to move  ·  ', pointerControls ? '移动  ·  ' : ' 移动  ·  ') +
      (two ? trim + t(' to aim', ' 微调') : aim)
    if (hint.standard.length > (two ? 33 : 43)) hint.standard = aim
    hint.dash = keyName(controls.dash[0])
    write(hint.text, hint.standard)
  }
  for (const { id, skill, btn } of slots) {
    const labels = layout[id][skill].filter(Boolean).map(keyName)
    const kbd = btn.querySelector('kbd')!
    write(kbd, labels[0])
    kbd.classList.toggle('long', labels[0].length > 3)
    write(btn.querySelector('small')!, skillName(skill))
    write(btn.querySelector('.tip')!, easyControls && skill !== 'melee' ? easyTips[skill]() : tooltips[skill]())
    btn.setAttribute('aria-label', id.toUpperCase() + ' ' + skillName(skill) + ' (' + labels.join(t(' or ', ' 或 ')) + ')')
  }
}

export function setup(s: GameState, mouse: boolean, layout: Layout, click: (id: PlayerId, skill: Skill) => void) {
  const ready = s.status === 'idle', two = s.mode === '2p'
  app.classList.toggle('two', two)
  app.classList.toggle('ready', ready)
  app.classList.toggle('playing', !ready)
  easyControls = s.easy
  el('easy-btn').hidden = two
  el('easy-btn').setAttribute('aria-pressed', String(s.easy))
  opening.hidden = ready
  opening.style.opacity = '1'
  el('mode-1p-btn').setAttribute('aria-pressed', String(!two))
  el('mode-2p-btn').setAttribute('aria-pressed', String(two))
  el<HTMLButtonElement>('scheme').disabled = two
  el('hud-p2-tag').textContent = two ? 'P2' : 'AI'
  actions.p2.hidden = !two
  slots.length = 0
  pointerControls = mouse
  until = 0
  broadcast.hidden = true
  broadcast.setAttribute('aria-live', ready ? 'off' : 'polite')
  app.classList.remove('stalled', 'lagging', 'critical', 'peaked')
  app.style.removeProperty('--ping')
  lastSample = -1
  for (const id of PLAYERS) {
    lossAt[id] = -2000
    feeds[id].length = 0
    earned[id].replaceChildren()
    delete hints[id]
    const group = actions[id]
    group.replaceChildren()
    if (id === 'p2' && !two) continue
    const hint = document.createElement('span')
    hint.className = 'hint'
    const name = document.createElement('b')
    name.textContent = two ? id.toUpperCase() + '  ·  ' : ''
    const text = document.createElement('span')
    hint.append(name, text)
    group.append(hint)
    hints[id] = { node: hint, text, standard: '', dash: '' }
    for (const skill of skillsFor(s.easy)) {
      const btn = document.createElement('button')
      btn.id = (id === 'p1' ? 'skill-' : 'p2-skill-') + skill
      btn.className = 'skill ' + skill
      const cd = document.createElement('span'), icon = document.createElement('span')
      const kbd = document.createElement('kbd'), label = document.createElement('small'), tip = document.createElement('span')
      icon.className = 'icon'; cd.className = 'cd'; tip.className = 'tip'
      icon.append(cd, kbd); btn.append(icon, label, tip)
      btn.onclick = () => { click(id, skill); btn.blur() }
      group.append(btn)
      slots.push({ id, skill, btn, cd })
    }
  }
  updateKeys(layout)
}

export function announce(message: string, ms = 1400) {
  announcement.textContent = message
  until = performance.now() + ms
}

export function notice(s: GameState) {
  for (const e of s.events) {
    if (e.type === 'bonus' && e.owner && e.bonus && e.value) {
      feeds[e.owner].push({ key: e.bonus, amount: e.value, until: 0 })
    }
    if (e.type === 'packet-dropped' && e.owner) {
      lossAt[e.owner] = s.stageMs
    }
  }
}

// Two independent rows on each plate. Back-to-back awards wait their turn
// instead of replacing one another. The match clock also pauses the feed.
function scoreFeed(id: PlayerId, s: GameState) {
  const now = s.networkMs
  const feed = feeds[id], tray = earned[id]
  // Clear visible and queued network banners together, without revoking
  // earned points or hiding combat highlights when a player goes idle.
  if (feed.length && !canEarnChaos(s, s[id])) {
    for (let i = feed.length - 1; i >= 0; i--) {
      if (!(feed[i].key in CHAOS_NAMES)) continue
      tray.children[i]?.remove()
      feed.splice(i, 1)
    }
  }
  while (feed[0]?.until && feed[0].until <= now) {
    tray.firstElementChild?.remove()
    feed.shift()
  }
  for (let i = 0; i < Math.min(2, feed.length); i++) {
    const item = feed[i]
    if (!item.until) {
      item.until = now + 1750
      const badge = document.createElement('div')
      badge.className = item.key in CHAOS_NAMES ? 'reward chaos' : 'reward'
      const label = document.createElement('span'), gain = document.createElement('strong')
      gain.textContent = '+' + item.amount.toLocaleString('en-US')
      badge.append(label, gain)
      tray.append(badge)
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        points[id].animate([
          { color: '#fff4b6', textShadow: '0 0 18px #ffb642', transform: 'scale(1.15)' },
          { transform: 'scale(1)' },
        ], { duration: 400, easing: 'ease-out' })
      }
    }
    write(tray.children[i].firstElementChild as HTMLElement, bonusName(item.key))
    tray.children[i].classList.toggle('leaving', item.until - now < 180)
  }
}

function wireFrame(s: GameState) {
  const w = wire.clientWidth, h = wire.clientHeight
  if (!w || !h) return
  if (wire.width !== w * 2 || wire.height !== h * 2) { wire.width = w * 2; wire.height = h * 2; pen.scale(2, 2) }
  pen.clearRect(0, 0, w, h)
  const y = h * .51
  for (const id of PLAYERS) {
    const blue = id === 'p1', color = COLORS[id]
    pen.save()
    if (!blue) { pen.translate(w, 0); pen.scale(-1, 1) }
    const width = w * .395
    const points = [8, h * .21, 20, y, width - 16, y, width, h * .14]
    const lost = s.stageMs - lossAt[id] < 680
    const wireColor = lost ? '#ff564e' : color
    line(pen, points, '#061222', 7)
    line(pen, points, wireColor + '42', 4)
    line(pen, points, wireColor, 1.6)
    for (const x of [width * .25, width * .5, width * .75]) {
      line(pen, [x - 4, y - 4, x, y, x - 4, y + 4], wireColor, 1.8)
    }
    for (const p of s.packets) {
      if (p.owner !== id || !p.latencyMs) continue
      // A waiting packet must not imply loss or arrival before the server replies.
      const progress = p.executed ? 1 : Math.min(.95, (s.networkMs - p.sentAtMs) / p.latencyMs)
      if (p.dropped && p.executed) continue
      const fade = clamp(1 - (s.networkMs - (p.resolvedAtMs ?? s.networkMs)) / 215, 0, 1)
      if (!fade) continue
      const x = 18 + clamp(progress, 0, 1) * (width - 33)
      pen.globalAlpha = fade
      const talent = p.kind !== 'move' && p.kind !== 'steer'
      const ink = talent ? '#ffe683' : color
      const size = talent ? 6.6 : 4.7
      line(pen, [Math.max(11, x - 39), y, x, y], ink + '89', 5)
      line(pen, [Math.max(11, x - 22), y, x, y], '#fff9e1', 2)
      glow(pen, x, y, 19, ink)
      pen.save()
      pen.translate(x, y)
      pen.rotate(Math.PI / 4)
      pen.fillStyle = '#fff'
      pen.fillRect(-size * .65, -size * .65, size * 1.3, size * 1.3)
      pen.strokeStyle = ink
      pen.lineWidth = 1.4
      pen.strokeRect(-size, -size, 2 * size, 2 * size)
      pen.restore()
    }
    if (lost) {
      const x = width * .69
      pen.globalAlpha = 1
      glow(pen, x, y, 27, '#ff3629')
      oval(pen, x, y, 10, 10, '#5a0b17')
      for (const k of [-1, 1]) line(pen, [x - 6, y - 6 * k, x + 6, y + 6 * k], '#fff0d3', 3)
    }
    pen.restore()
  }
}

function broadcastFrame(s: GameState) {
  const shot = s.spotlight, fault = s.signal
  const tag = (id: PlayerId) => s.exhibition ? 'AI' : id === 'p1' ? 'P1' : s.mode === '2p' ? 'P2' : 'AI'
  let style = '', title = '', detail = '', left = 0
  // Keep a simultaneous lost reply visible once the camera has returned.
  const newLoss = fault?.owner && shot && fault.at >= shot.at && s.stageMs - shot.at >= 550
  if (shot && !newLoss && s.stageMs - shot.at < SPOTLIGHT_MS) {
    style = 'psychic'
    detail = tag(shot.owner) + '   /   ' + shot.ping + ' ms'
    title = t('Psychic parry!', '预判弹反！')
    left = shot.at + SPOTLIGHT_MS - s.stageMs
  } else if (fault && s.stageMs - fault.at < SIGNAL_MS) {
    style = fault.owner ? 'lost' : 'spike'
    const kind = !fault.kind || fault.kind === 'steer' || fault.kind === 'move' ? t('Move', '移动') : skillName(fault.kind)
    detail = (fault.owner ? tag(fault.owner) + ' · ' + kind : t('Signal', '网络信号')) + '   /   ' + fault.ping + ' ms'
    title = fault.owner ? t('Packet lost', '丢包') : t('Lag spike', '延迟飙升')
    left = fault.at + SIGNAL_MS - s.stageMs
  }
  const hide = !style || s.status !== 'playing'
  if (broadcast.hidden !== hide) broadcast.hidden = hide
  if (hide) return
  if (broadcast.className !== style) broadcast.className = style
  broadcast.style.opacity = String(Math.min(1, left / 150))
  write(meta, detail)
  write(headline, title)
}

let lastSample = -1
let lastLimit = -1
function networkHud(s: GameState) {
  const index = Math.min(s.pingTrace.length - 1, Math.floor(s.networkMs / PING_SAMPLE_MS))
  const stalled = s.status === 'playing' && s.staleMs >= 90
  const link = linkAt(s.currentPingMs)
  app.classList.toggle('stalled', stalled)
  write(phase, !s.maxPingMs ? t('No delay', '无延迟') : stalled ? t('Syncing', '同步中') : linkName(link.label))
  if (index === lastSample && lastLimit === s.maxPingMs) return
  lastSample = index
  lastLimit = s.maxPingMs
  app.classList.toggle('lagging', s.currentPingMs >= HIGH_PING_MS)
  app.classList.toggle('critical', s.currentPingMs >= CRITICAL_MS)
  app.classList.toggle('peaked', s.currentPingMs === MAX_PING_MS)
  app.style.setProperty('--ping', link.color)
  write(ping, s.currentPingMs + ' ms')
  chart.hidden = !s.maxPingMs || s.status === 'idle'
  if (chart.hidden) return
  // Only the last six seconds are visible, so the next spike stays unpredictable.
  graph.clearRect(0, 0, chart.width, chart.height)
  const y = (ms: number) => 29 - 26 * Math.sqrt(ms / s.maxPingMs)
  for (let i = Math.max(1, index - 39); i <= index; i++) {
    const x = 144 - (index - i) * 3.5
    const ms = s.pingTrace[i]
    line(graph, [x - 3.5, y(s.pingTrace[i - 1]), x, y(ms)], linkAt(ms).color, 2.5)
  }
  oval(graph, 144, y(s.currentPingMs), 3, 3, link.color)
}

function inputHint(s: GameState, id: PlayerId, aimHint: string) {
  const hint = hints[id]
  if (!hint) return
  const signal = flight(s, id), f = s[id]
  const atRim = !s.easy && s.status === 'playing' && s.currentPingMs >= HIGH_PING_MS &&
    Math.hypot(f.x, f.z) >= ARENA_RADIUS - 2.2 && f.cooldown.dash <= s.elapsedMs
  let state = '', message = aimHint || hint.standard
  if (!aimHint && atRim && (!signal || signal.packet.kind === 'move' || signal.packet.kind === 'steer')) {
    state = 'rim'
    message = t('Dash outward  ·  ', '向场外突进  ·  ') + hint.dash
  } else if (!aimHint && signal) {
    const { kind } = signal.packet
    const action = kind === 'move' || kind === 'steer' ? t('Move', '移动') : skillName(kind)
    state = signal.status
    const label = t(state, state === 'lost' ? '丢包' : state === 'waiting' ? '等待中' : '延迟')
    message = action + ' ' + label + '  ·  ' + signal.ms + ' ms'
  }
  if (hint.node.dataset.signal !== state) hint.node.dataset.signal = state
  write(hint.text, message)
}

export function lobbyHud(demo?: GameState) {
  announcement.classList.toggle('visible', performance.now() < until)
  if (demo) {
    networkHud(demo)
    broadcastFrame(demo)
    write(el('demo-ping'), demo.currentPingMs + ' ms')
  } else if (lastSample !== -1) {
    lastSample = -1
    app.classList.remove('stalled', 'lagging', 'critical', 'peaked')
    app.style.removeProperty('--ping')
    broadcast.hidden = true
  }
}

export function hud(s: GameState, held: (id: PlayerId, key: Skill) => boolean, clickHint: string) {
  if (!opening.hidden) {
    const left = OPENING_MS - s.stageMs
    if (left <= 0 || s.status !== 'playing') opening.hidden = true
    else if (left < 250) opening.style.opacity = String(left / 250)
  }
  const seconds = Math.ceil(s.remainingMs / 1000)
  write(timer, '0:' + String(seconds).padStart(2, '0'))
  networkHud(s)
  broadcastFrame(s)
  const aimHint = clickHint || (held('p1', 'ranged') ? t('Release ' + waveKey + ' to fire  ·  Right-click to cancel', '松开 ' + waveKey + ' 发射  ·  右键取消') : '')
  announcement.classList.toggle('visible', performance.now() < until)
  for (const id of PLAYERS) {
    inputHint(s, id, pointerControls ? aimHint : '')
    write(points[id], s[id].score.toLocaleString('en-US'))
    scoreFeed(id, s)
  }
  for (const { id, skill, cd, btn } of slots) {
    const remaining = s[id].cooldown[skill] - s.elapsedMs
    const packet = s.packets.find(p => p.owner === id && p.kind === skill && !p.executed)
    const waiting = packet && (packet.latencyMs >= WAIT_MARK_MS || s.networkMs - packet.sentAtMs >= WAIT_MARK_MS)
    btn.classList.toggle('held', held(id, skill))
    btn.classList.toggle('sent', Boolean(waiting))
    write(cd, waiting ? t('WAIT', '等待') : remaining > 0 ? (Math.ceil(remaining / 100) / 10).toFixed(1) : '')
  }
  wireFrame(s)
}

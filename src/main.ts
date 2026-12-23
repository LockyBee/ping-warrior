import './style.css'
import './highlights.css'
import './lobby.css'
import { AttractDuel, IDLE_MS, INTERMISSION_MS } from './attract'
import { board, booth, clearNicknames, connection, initLobby, refreshLobby } from './lobby'
import { synthAudio } from './audio'
import { createInitialState, queueInput, startGame, stepGame } from './engine'
import { beginAim, mouseAim, pointerMotion, stick, updateAim, type Aim, type Cursor } from './controls'
import { keyName, loadProfile, movementLabel, ORDER, saveProfile, slotFor, type Profile } from './bindings'
import { editKeys, editor, type BindingIntent } from './key-editor'
import { clamp, dist, fromAngle, playable } from './field'
import { MAX_PING_MS, pingLimit } from './network'
import { COMBAT, displayState, HP_POINTS } from './scoring'
import { announce, app, el, hud, lobbyHud, notice, setup, updateKeys } from './hud'
import { DuelScene, type Guide } from './scene3d'
import { refreshResults, showResults } from './results'
import { initLanguage, isChinese, t } from './i18n'
import { PLAYERS, type ActionKind, type GameMode, type GameState, type PlayerId, type Skill, type Vec2 } from './types'

const canvas = el<HTMLCanvasElement>('arena-3d')
const scene = new DuelScene(canvas)
const info = el<HTMLDialogElement>('info')
const result = el<HTMLDialogElement>('result')
const range = el<HTMLInputElement>('ping-range')
const numeric = el<HTMLInputElement>('ping-limit')
const limitKey = 'ping999_max_ping_ms'
const schemeKey = 'ping999_solo_scheme'
const easyKey = 'ping-warrior-easy'
const layouts = {
  mouse: loadProfile('mouse'), solo: loadProfile('solo'), shared: loadProfile('shared'),
  'easy-mouse': loadProfile('easy-mouse'), 'easy-solo': loadProfile('easy-solo'),
}
const keys = new Set<string>()
const aims: Partial<Record<PlayerId, Aim>> = {}
let preview: Skill | null = null
let mousePreferred = true
let easyPreferred = false
let limit = MAX_PING_MS
let s = createInitialState()
let cursor: Cursor | null = null
let followId: number | null = null
let lastClick = -500
let lastHover: Vec2 | null = null
let last = performance.now()
let idleSince = last
let demo: AttractDuel | undefined
let repeatAt = { p1: 0, p2: 0 }

function mouse() { return mousePreferred && s.mode === '1p' }
function profile(): Profile {
  if (s.mode === '2p') return 'shared'
  if (s.easy) return mouse() ? 'easy-mouse' : 'easy-solo'
  return mouse() ? 'mouse' : 'solo'
}
function layout() { return layouts[profile()] }
function playing() { return s.status === 'playing' && !info.open && !editor.open && !result.open && !board.open }
function react(next: GameState) {
  s = next
  if (!s.events.length) return
  synthAudio.playEvents(s.events)
  notice(s)
  scene.events(s)
  if (s.status === 'ended') {
    resetInput()
    showResults(s)
  }
}

function send(id: PlayerId, action: ActionKind, target?: Vec2, direction?: Vec2) {
  if (playing()) react(queueInput(s, id, action, target?.x, target?.z, direction))
}

function setLimit(value: number, editing = false) {
  if (Number.isFinite(value)) limit = pingLimit(value)
  el('cap-label').textContent = limit + ' ms'
  range.value = String(limit)
  range.style.setProperty('--fill', (limit / MAX_PING_MS * 100) + '%')
  range.setAttribute('aria-valuetext', limit ? limit + ' ms' : t('No delay', '无延迟'))
  if (!editing) numeric.value = String(limit)
  if (s.status === 'idle' && limit !== s.maxPingMs) s = createInitialState(s.seed, s.mode, limit, easyPreferred)
}
function saveLimit() {
  setLimit(numeric.valueAsNumber)
  try { localStorage.setItem(limitKey, String(limit)) } catch { /* Storage may be disabled. */ }
}
try {
  mousePreferred = localStorage.getItem(schemeKey) !== 'solo'
  easyPreferred = localStorage.getItem(easyKey) === '1'
  const saved = localStorage.getItem(limitKey)
  if (saved !== null && saved.trim()) limit = pingLimit(Number(saved))
} catch { /* Keep defaults for private sessions. */ }
range.oninput = () => setLimit(range.valueAsNumber)
numeric.oninput = () => setLimit(numeric.valueAsNumber, true)
numeric.onfocus = () => numeric.select()
numeric.onblur = range.onchange = saveLimit

function moveToPointer(force = false) {
  if (!cursor) return
  const where = playable(scene.view.pick(cursor.x, cursor.y))
  if (!force && (s.networkMs - lastClick < 90 || lastHover && dist(where, lastHover) < .22)) return
  if (force) scene.markMove(where, s.networkMs)
  send('p1', 'move', where)
  lastClick = s.networkMs
  lastHover = where
}

function steering(id: PlayerId) {
  return aims[id] ? { x: 0, z: 0 } : stick(keys, layout()[id])
}
function steer(id: PlayerId) {
  if (!playing() || mouse() || (id === 'p2' && s.mode !== '2p')) return
  const v = steering(id)
  send(id, 'steer', v)
}

function cast(id: PlayerId, skill: Skill, byPointer = false) {
  if (!playing()) return
  if (s.easy) { send(id, skill); return }
  if (byPointer && skill !== 'parry') {
    const aim = mouseAim(displayState(s), scene.view, cursor, skill)
    send(id, skill, aim.target, fromAngle(aim.angle))
  } else if (skill === 'dash') {
    const v = stick(keys, layout()[id])
    send(id, skill, undefined, v.x || v.z ? v : fromAngle(s[id].angle))
  } else send(id, skill)
  if (skill === 'melee') repeatAt[id] = s.networkMs + 455
}

function skillButton(id: PlayerId, skill: Skill) {
  if (s.status === 'idle') { announce(t('Start the duel to use abilities', '开始对决后即可使用技能'), 1000); return }
  if (mouse() && !s.easy && skill !== 'parry') {
    preview = preview === skill ? null : skill
  } else cast(id, skill)
}

function aimStart(id: PlayerId, code: string) {
  if (aims[id]) return
  const v = stick(keys, layout()[id])
  aims[id] = beginAim(s, id, code)
  if (v.x || v.z) steer(id)
}
function aimEnd(id: PlayerId, fire: boolean) {
  const a = aims[id]
  if (!a) return
  const direction = updateAim(a, s, id, keys, 0, false, layout()[id])
  delete aims[id]
  if (fire) send(id, 'ranged', undefined, direction)
  const v = stick(keys, layout()[id])
  if (v.x || v.z) steer(id)
}

function stopFollowing() {
  if (followId === null) return
  const id = followId
  followId = null
  if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
}

function resetInput() {
  keys.clear()
  delete aims.p1; delete aims.p2
  stopFollowing()
  preview = null; cursor = null; lastHover = null
  lastClick = -500; repeatAt = { p1: 0, p2: 0 }
}
function resetDemo() {
  idleSince = performance.now()
  if (!demo) return
  demo = undefined
  synthAudio.setScene('menu')
  app.classList.remove('attracting')
  scene.reset()
  lobbyHud()
}

function idleFrame(time: number, dt: number) {
  if (document.hidden) return
  const delay = demo ? INTERMISSION_MS : IDLE_MS
  if ((!demo || demo.over) && time - idleSince >= delay) {
    demo = new AttractDuel(s.mode)
    synthAudio.setScene('demo')
    app.classList.add('attracting')
    scene.reset()
    dt = Math.min(dt, time - idleSince - delay)
  }
  // Render and play distant cues without running the player's result/score path.
  if (demo && !demo.over) {
    const next = demo.advance(dt)
    scene.events(next)
    if (next.events.length) synthAudio.playEvents(next.events)
    if (demo.over) idleSince = time
  }
  const frame = demo?.state
  const shown = displayState(frame ?? s)
  scene.follow(shown, dt)
  scene.render(shown, dt, [])
  lobbyHud(frame)
}

function menu(mode: GameMode = s.mode) {
  if (s.status !== 'idle' || mode !== s.mode) resetDemo()
  connection.open = false
  if (info.open) info.close()
  if (result.open) result.close()
  resetInput()
  s = createInitialState(20261217, mode, limit, easyPreferred)
  synthAudio.setScene(demo ? 'demo' : 'menu')
  if (!demo) scene.reset()
  setup(s, mouse(), layout(), skillButton)
  refreshLobby(mode)
}

function begin() {
  resetDemo()
  if (board.open) board.close()
  connection.open = false
  if (info.open) info.close()
  if (result.open) result.close()
  synthAudio.setScene('duel')
  const lastPointer = cursor
  resetInput()
  cursor = lastPointer
  saveLimit()
  scene.reset()
  s = startGame(crypto.getRandomValues(new Uint32Array(1))[0], s.mode, limit, easyPreferred)
  last = performance.now()
  setup(s, mouse(), layout(), skillButton)
  refreshLobby(s.mode)
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

function pause(help = false) {
  if (result.open || info.open || editor.open || board.open) return
  resetDemo()
  const running = playing()
  const releasing = PLAYERS.filter(id => layout()[id].move.some(k => keys.has(k)))
  resetInput()
  if (running) for (const id of releasing) steer(id)
  el('info-title').textContent = running && !help ? t('Duel paused', '对局暂停') : t('How to play', '玩法说明')
  el('return-btn').hidden = !running
  el('resume-btn').textContent = running ? t('Resume', '继续对局') : t('Got it', '知道了')
  refreshHelp()
  el('help-content').scrollTop = 0
  info.showModal()
  el('resume-btn').focus({ preventScroll: true })
  info.scrollTop = 0
}

function refreshHelp() {
  const text = el('help-content')
  text.replaceChildren()
  const add = (title: string, copy: string) => {
    const para = document.createElement('p'), lead = document.createElement('b')
    lead.textContent = title + (isChinese() && title.endsWith('。') ? '' : ' ')
    para.append(lead, copy); text.append(para)
  }
  add(t('Lag = Massive Points.', '趁卡顿狂赚高分。'), s.easy ? t(
    'Keep moving, fire a wave or dash through lag spikes to earn network bonuses. Try a psychic parry at 520–999 ms.',
    '高延迟时，走位、剑气和突进都能触发额外加分。试试在 520–999 毫秒时预判弹反！',
  ) : t(
    'High ping and packet loss are your score engine! Moving, dashing, landing hits, and parrying during spikes earn huge anomaly bonuses — try dashing outward near the rim at 400+ ms or landing a 520–999 ms psychic parry.',
    '高延迟与丢包不是惩罚而是加分器！延迟飙升时继续移动、突进、命中与高延迟弹反可触发大量网络异常加分（400 ms 以上贴边外突被拉回场内、520–999 ms 极限弹反均有巨额奖励）。',
  ))
  add(t('Knock out your rival to win.', '击倒即胜。'), t(
    `A KO wins immediately and earns ${COMBAT.ko.toLocaleString('en-US')} bonus points. If both fighters survive 45 seconds, the higher score wins. Each HP is worth ${HP_POINTS} points. Equal scores at time up mean a draw.`,
    `击倒对手立即获胜，额外获得 ${COMBAT.ko.toLocaleString('en-US')} 分。若双方都撑过 45 秒，就比总分。每点剩余生命值计 ${HP_POINTS} 分，总分相同则平局。`,
  ))
  add(t('Watch your blade.', '留意剑气。'), s.easy ? t(
    'Fire during a spike. If your wave freezes in midair or skips straight to a hit, you earn extra points.',
    '延迟飙升时试着发射剑气。剑气停在半空或瞬移命中，都能拿到额外分数。',
  ) : t(
    'Earn bonuses when a wave freezes or skips straight to a hit, a slash lands from out of reach, or different skills fire at once as the connection recovers.',
    '剑气停在半空、瞬移命中、隔空砍中对手，或网络恢复时多个技能一起打出，都能拿到额外分数。',
  ))
  add(t('Make it count.', '抓住时机。'), t(
    'Volley a wave back and forth or finish at 2 HP or less. At 450+ ms, parry in the first 80 ms of your guard for +450 highlight points. The close-up starts at 520 ms.',
    '来回弹同一道剑气，或在只剩 2 点生命值及以下时击倒对手，都有加分。延迟达到 450 毫秒且在防御生效的前 80 毫秒内弹反，额外获得 450 高光分。520 毫秒起有弹反特写。',
  ))
  for (const id of PLAYERS) {
    if (id === 'p2' && s.mode !== '2p') continue
    const controls = layout()[id]
    const names = (codes: string[]) => codes.filter(Boolean).map(keyName).join(t(' or ', ' 或 '))
    const [wave, melee, dash, parry] = ORDER.map(skill => names(controls[skill]))
    if (s.easy) {
      add(t('Easy · Auto-aim.', '新手 · 自动瞄准。'), (mouse()
        ? t(`Right-click to move, ${names(controls.stop)} to stop. `, `右键移动，${names(controls.stop)} 停下。`)
        : t(`Move with ${movementLabel(controls.move)}. `, `${movementLabel(controls.move)} 移动。`)) +
        t(`Tap ${wave} to fire or ${dash} to dash toward your rival. Press ${parry} to parry. The higher the ping, the earlier you press.`,
          `按 ${wave} 发射剑气，${dash} 冲向对手，${parry} 弹反。延迟越高，越要提前按。`))
    } else if (mouse()) {
      add(t('Right-click to move.', '鼠标右键移动。'), t(
        `Hold to follow the cursor. ${names(controls.stop)} stops. Hold ${wave} to aim a sword wave and release to fire. Right-click cancels. ${melee} cleaves, ${dash} dashes and ${parry} parries. Hold ${names(controls.preview)} with a skill to preview it.`,
        `按住右键持续跟随光标，按 ${names(controls.stop)} 停下。按住 ${wave} 瞄准，松开发射剑气，右键取消。${melee} 横斩、${dash} 突进、${parry} 弹反。按住 ${names(controls.preview)} 再按技能键可预览。`,
      ))
    } else {
      add(id.toUpperCase() + ' · ' + movementLabel(controls.move), t(
        `${wave} for sword wave, ${melee} for cleave, ${dash} for dash, ${parry} for parry. Tap the wave key to target your rival. Hold it and use movement keys to aim, ${controls.adjust.map(keyName).join(' / ')} to fine-tune. Release to fire.`,
        `${wave} 剑气、${melee} 横斩、${dash} 突进、${parry} 弹反。轻按剑气键自动瞄准对手，按住时可用移动键瞄准，用 ${controls.adjust.map(keyName).join(' / ')} 微调，松开发射。`,
      ))
    }
  }
  add(t('Camera.', '镜头。'), t(
    'Scroll to zoom.',
    '滚动鼠标滚轮缩放。',
  ))
  if (s.mode === '1p') add(t('Use cover.', '利用草丛。'), t(
    'Your armor fades while you’re hidden in brush. Attacking, taking a hit or getting too close to your rival reveals you.',
    '进入草丛隐蔽时，盔甲会变透明。攻击、受击或离对手太近都会暴露位置。',
  ))
  else add(t('Open arena.', '开阔场地。'), t(
    'Both fighters remain visible in local play.',
    '本地双人模式下，双方始终可见。',
  ))
  add(t('Watch the ping.', '留意延迟。'), t(
    'Both sides share lag spikes. Above 400 ms, packets can drop. Network bonuses pause after 4 seconds without a command. Set Max ping to 0 to disable lag.',
    '双方共享随机延迟，超过 400 毫秒时可能丢包。连续 4 秒没有操作，网络异常加分就会暂停。开局前将延迟上限设为 0 可关闭延迟。',
  ))
  add(t('Fight smart.', '攻防诀窍。'), s.easy ? t(
    'Wave and Dash aim at visible rivals automatically. If your rival hides, you fire straight ahead. Your parry lasts 25% longer.',
    '剑气和突进会自动瞄准可见的对手。对手隐蔽时，你会向正前方出招。你的弹反窗口延长 25%。',
  ) : t(
    'Parry for 330 ms to reflect waves or repel blades. Cleave cuts waves and hits harder on the third swing. Dash sideways to dodge.',
    '弹反有 330 毫秒的生效窗口，可弹回剑气或震退近战对手。横斩可斩断剑气，第三刀伤害更高。侧向突进能躲开攻击。',
  ))
}

el('start-btn').onclick = () => openBindings('start')
el('restart-btn').onclick = begin
el('menu-btn').onclick = () => menu()
el('next-player-btn').onclick = () => {
  clearNicknames()
  menu()
  el('nick-p1').focus({ preventScroll: true })
}
el('mode-1p-btn').onclick = () => { menu('1p'); el('mode-1p-btn').blur() }
el('mode-2p-btn').onclick = () => { menu('2p'); el('mode-2p-btn').blur() }
el('easy-btn').onclick = () => {
  if (s.status !== 'idle' || s.mode !== '1p') return
  easyPreferred = !easyPreferred
  try { localStorage.setItem(easyKey, easyPreferred ? '1' : '0') } catch { /* Session only. */ }
  menu()
  el('easy-btn').blur()
}
el('scheme').onclick = () => {
  mousePreferred = !mousePreferred
  try { localStorage.setItem(schemeKey, mousePreferred ? 'mouse' : 'solo') } catch { /* Session only. */ }
  menu()
  el('scheme').blur()
}
el('bindings-btn').onclick = el('info-bindings').onclick = () => openBindings('edit')

function openBindings(intent: BindingIntent) {
  if (editor.open) return
  resetDemo()
  if (board.open) board.close()
  connection.open = false
  const mode = profile()
  editKeys(mode, layout(), intent, next => {
    const saved = saveProfile(mode, next, layouts[mode])
    layouts[mode] = next
    if (intent === 'start') {
      begin()
    } else {
      updateKeys(next)
      if (info.open) refreshHelp()
      el(info.open ? 'resume-btn' : 'start-btn').focus({ preventScroll: true })
    }
    if (!saved) announce(t('Keys changed for this session only', '按键修改仅在本次会话有效'), 2400)
  })
}

el('pause-btn').onclick = () => pause()
el('help-btn').onclick = () => pause(true)
el('return-btn').onclick = () => menu()
el('close').onclick = el('resume-btn').onclick = () => info.close()
info.addEventListener('close', () => { last = performance.now(); (document.activeElement as HTMLElement)?.blur() })
result.addEventListener('cancel', e => { e.preventDefault(); menu() })
el('mute-btn').onclick = () => {
  const muted = synthAudio.toggleMute()
  el('mute-btn').setAttribute('aria-pressed', String(muted))
  soundLabel()
}
function soundLabel() {
  const muted = el('mute-btn').getAttribute('aria-pressed') === 'true'
  el('mute-btn').setAttribute('aria-label', muted ? t('Enable sound', '开启声音') : t('Mute sound', '静音'))
}

canvas.addEventListener('wheel', e => {
  if (!playing()) return
  e.preventDefault()
  scene.view.manual = clamp(scene.view.manual * Math.exp(-e.deltaY * .0014), .76, 1.43)
}, { passive: false })
function isTextField(target: EventTarget | null) {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
}
window.addEventListener('contextmenu', e => {
  if (!isTextField(e.target)) e.preventDefault()
}, true)

function cancelPreview() {
  if (!preview) return
  for (const code of layout().p1[preview]) keys.delete(code)
  preview = null
}

function locate(e: PointerEvent) { cursor = { x: e.clientX, y: e.clientY } }
function startFollowing(e: PointerEvent) {
  e.preventDefault()
  if (followId !== null) return
  locate(e)
  if (preview) { cancelPreview(); return }
  if (aims.p1) { aimEnd('p1', false); return }
  followId = e.pointerId
  canvas.setPointerCapture(e.pointerId)
  moveToPointer(true)
}

// The HUD still owns left clicks. A right click reaches the arena even on a skill or tool.
function rightPress(e: PointerEvent) {
  if (e.button !== 2 || !playing() || isTextField(e.target)) return
  if (mouse()) startFollowing(e)
  else if (e.target === canvas && aims.p1) aimEnd('p1', false)
}
window.addEventListener('pointerdown', rightPress, true)
window.addEventListener('pointermove', e => {
  const motion = pointerMotion(e, followId)
  if (motion === 'ignore') return
  if (motion === 'press') { rightPress(e); return }
  if (motion === 'release') stopFollowing()
  if (e.target === canvas || (mouse() && playing())) locate(e)
}, true)
function releasePointer(e: PointerEvent) {
  if (e.pointerId === followId) stopFollowing()
}
window.addEventListener('pointerup', releasePointer, true)
window.addEventListener('pointercancel', releasePointer, true)
canvas.addEventListener('lostpointercapture', releasePointer)
canvas.onpointerdown = e => {
  if (!playing() || e.button !== 0) return
  if (e.pointerType === 'touch') { startFollowing(e); return }
  locate(e)
  if (preview) {
    cast('p1', preview, true)
    preview = null
  } else if (!mouse()) cast('p1', 'ranged', true)
}
function syncAudioFocus() {
  synthAudio.setForeground(!document.hidden && document.hasFocus())
}
window.addEventListener('blur', () => {
  synthAudio.setForeground(false)
  if (playing()) pause()
})
window.addEventListener('focus', syncAudioFocus)
document.addEventListener('visibilitychange', syncAudioFocus)
syncAudioFocus()
window.addEventListener('resize', () => {
  scene.resize()
  // Resizing the canvas clears it even when a modal has paused the frame loop.
  if (info.open || result.open || editor.open) {
    const shown = displayState(s)
    scene.follow(shown, 0)
    scene.render(shown, 0, [])
  }
})

// Only a blocking menu interrupts the background. A delayed close event must
// never tear down a new demo (or change the clock of a duel already in play).
for (const dialog of [editor, info]) dialog.addEventListener('close', () => {
  if (s.status === 'idle' && !demo && !editor.open && !info.open) idleSince = performance.now()
})

window.addEventListener('keydown', e => {
  if (e.defaultPrevented) return
  const watching = !!demo
  if (board.open && e.key === 'Escape') {
    e.preventDefault()
    board.close()
    el('board-btn').focus({ preventScroll: true })
    return
  }
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || result.open || info.open || editor.open || board.open) return
  if (connection.open && e.key === 'Escape') {
    connection.open = false
    connection.querySelector('summary')!.focus()
    return
  }
  if (isTextField(e.target) && e.key !== 'Enter') return
  if (playing() && (e.code === 'Space' || e.code.startsWith('Arrow'))) e.preventDefault()
  if (e.repeat) return
  if (e.code === 'KeyM' && s.mode === '1p' && !slotFor(layout(), e.code)) { el('mute-btn').click(); return }
  if (e.key === '?' && s.mode === '1p' && !slotFor(layout(), e.code)) { pause(true); return }
  if (s.status === 'idle') {
    // A control may still have focus from before the exhibition. During the demo
    // Enter always takes over. Otherwise leave keyboard activation to that control.
    const onControl = e.target instanceof HTMLElement && e.target.closest('button,summary')
    if (e.key === 'Enter' && (watching || !onControl)) {
      e.preventDefault()
      openBindings('start')
    }
    return
  }
  if (!playing()) return
  if (e.code === 'Escape') {
    e.preventDefault()
    if (preview) cancelPreview()
    else if (aims.p1 || aims.p2) { aimEnd('p1', false); aimEnd('p2', false) }
    else pause()
    return
  }
  const binding = slotFor(layout(), e.code)
  if (!binding) return
  e.preventDefault()
  keys.add(e.code)
  const { id, action } = binding
  const controls = layout()[id]
  if (action === 'preview' || action === 'adjust') return
  if (action === 'stop') { stopFollowing(); send('p1', 'steer', { x: 0, z: 0 }); return }
  if (action === 'move') {
    const a = aims[id]
    if (a) updateAim(a, s, id, keys, 0, true, controls)
    else steer(id)
    return
  }
  if (s.easy) cast(id, action)
  else if (mouse()) {
    if (controls.preview.some(k => keys.has(k)) || action === 'ranged') preview = action
    else { preview = null; cast('p1', action, true) }
  } else if (action === 'ranged') aimStart(id, e.code)
  else cast(id, action)
})
window.addEventListener('keyup', e => {
  if (!keys.delete(e.code) || !playing()) return
  if (mouse()) {
    if (preview && layout().p1[preview].includes(e.code)) {
      cast('p1', preview, true)
      preview = null
    }
    return
  }
  for (const id of PLAYERS) {
    if (aims[id]?.trigger === e.code) aimEnd(id, true)
    if (layout()[id].move.includes(e.code) && !aims[id]) steer(id)
  }
})

// Run after the controls so a first click on Mute stays silent, and a first
// click on Unmute can unlock Web Audio within that same user activation.
function unlockAudio(e: MouseEvent | KeyboardEvent) {
  if (!e.isTrusted || document.hidden || ('key' in e && (e.repeat || e.isComposing))) return
  // Fullscreen can consume the transient activation before the click bubbles.
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return
  synthAudio.unlock()
}
window.addEventListener('click', unlockAudio)
window.addEventListener('keydown', unlockAudio)

function controls(dt: number) {
  if (followId !== null) moveToPointer()
  for (const id of PLAYERS) {
    if (id === 'p2' && s.mode !== '2p') continue
    const a = aims[id]
    if (a) updateAim(a, s, id, keys, dt, false, layout()[id])
    const melee = layout()[id].melee
    if (!preview && melee.some(k => keys.has(k)) && s.networkMs >= repeatAt[id]) cast(id, 'melee', mouse())
  }
}

function frame(time: number) {
  const dt = Math.max(0, Math.min(250, time - last))
  last = time
  if (!info.open && !result.open && !editor.open) {
    if (s.status === 'idle') idleFrame(time, dt)
    else battleFrame(dt)
  }
  requestAnimationFrame(frame)
}

function battleFrame(dt: number) {
  const guides: Guide[] = []
  if (playing()) {
    controls(dt)
    react(stepGame(s, dt))
    for (const id of PLAYERS) {
      const a = aims[id]
      if (a) guides.push({ id, skill: 'ranged', angle: a.angle })
    }
  }
  const shown = displayState(s)
  scene.follow(shown, dt)
  if (preview) {
    const aim = mouseAim(shown, scene.view, cursor, preview)
    guides.push({ id: 'p1', skill: preview, angle: aim.angle, target: aim.target })
  }
  scene.render(shown, dt, guides)
  hud(s, (id, skill) => skill === preview || skill === 'ranged' && !!aims[id],
    preview && !keys.has(layout().p1[preview][0]) ? t('Left-click to cast  ·  Right-click to cancel', '左键施放  ·  右键取消') : '')
}

// Hidden controls should already have their artwork on the first visible frame.
for (const id of ['skill-art', 'card-portraits']) {
  void el<HTMLImageElement>(id).decode().catch(() => { /* CSS retains its normal load path. */ })
}
scene.names = booth.names
const syncFullscreen = initLobby(() => s.mode)
initLanguage(() => {
  syncFullscreen()
  soundLabel()
  setLimit(limit)
  updateKeys(layout())
  refreshLobby(s.mode)
  if (result.open) refreshResults()
})
menu()
requestAnimationFrame(frame)

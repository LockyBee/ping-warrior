import {
  actionName, alternate, assignKey, defaults, keyName, profileName, skillsFor, slotFor,
  type Action, type Layout, type Profile, type Slot,
} from './bindings'
import { el } from './hud'
import { t } from './i18n'
import { fighterName } from './labels'
import { PLAYERS, type PlayerId } from './types'

export const editor = el<HTMLDialogElement>('keybinds')
const columns = el('bind-columns')
const status = el('bind-status')
const save = el('bind-save')
const guide = el('bind-guide')
export type BindingIntent = 'edit' | 'start'

export function editKeys(profile: Profile, current: Layout, intent: BindingIntent, apply: (next: Layout) => void) {
  const starting = intent === 'start'
  const easy = profile === 'easy-mouse' || profile === 'easy-solo'
  const instruction = starting
    ? t('Select a key to change it. Press Enter when ready.', '点击键位可修改，准备好后按 Enter 进入对决。')
    : t('Select a key and press its replacement. Occupied keys swap places.', '点选键位后按新键。若新键已占用，将交换两个键位。')
  let draft = structuredClone(current)
  let capture: Slot | null = null
  const buttons = new Map<Slot, HTMLButtonElement>()
  const name = (slot: Slot) => (profile === 'shared' ? slot.id.toUpperCase() + ' ' : '') + actionName(slot)
  const codeAt = (slot: Slot) => draft[slot.id][slot.action][slot.index]
  const changed = (slot: Slot) => codeAt(slot) !== current[slot.id][slot.action][slot.index]

  function refresh(message = instruction) {
    for (const [slot, btn] of buttons) {
      const text = keyName(codeAt(slot))
      const waiting = capture === slot
      btn.textContent = waiting ? '…' : text || '+'
      btn.setAttribute('aria-label', name(slot) + (alternate(slot) ? t(' alternate', ' 备用键') : '') + ', ' + (text || t('unbound', '未绑定')))
      btn.setAttribute('aria-pressed', String(waiting))
      btn.classList.toggle('changed', changed(slot))
    }
    status.textContent = message
    status.classList.toggle('listening', !!capture)
  }

  function row(id: PlayerId, action: Action, index = 0) {
    const line = document.createElement('div')
    line.className = 'bind-row'
    const label = document.createElement('span')
    label.textContent = actionName({ id, action, index })
    if (action !== 'move' && action !== 'adjust') {
      const icon = document.createElement('i')
      icon.className = 'bind-icon ' + action
      line.append(icon)
    }
    line.append(label)
    const count = action === 'move' || action === 'adjust' ? 1 : draft[id][action].length
    for (let i = index; i < index + count; i++) {
      const slot = { id, action, index: i }
      const btn = document.createElement('button')
      btn.id = `bind-${id}-${action}-${i}`
      btn.title = alternate(slot) ? t('Alternate key · Backspace to clear', '备用键 · 按退格键清除') : t('Change ', '更改键位 · ') + name(slot)
      btn.onclick = () => {
        capture = capture === slot ? null : slot
        if (!capture) return refresh()
        refresh(t('Press a key for ' + name(slot) + '. Esc cancels.', '请为「' + name(slot) + '」按下新键，按 Esc 取消。') +
          (alternate(slot) ? t(' Backspace clears.', '按退格键清除。') : ''))
      }
      buttons.set(slot, btn)
      line.append(btn)
    }
    return line
  }

  columns.replaceChildren()
  editor.classList.toggle('pre-duel', starting)
  editor.classList.toggle('shared', profile === 'shared')
  save.textContent = starting ? t('Enter arena', '进入对决') : t('Apply', '应用')
  guide.hidden = !starting
  if (easy) guide.textContent = (profile === 'easy-mouse' ? t('Right-click to move. ', '右键移动。') : '') +
    t('Tap Wave or Dash to auto-aim. Parry lasts 25% longer.', '轻按剑气或突进，自动瞄准对手。弹反窗口延长 25%。')
  else guide.textContent = profile === 'mouse'
    ? t('Right-click to move. Hold Wave to aim, release to fire.', '右键移动。按住剑气键瞄准，松开发射。')
    : t('Tap Wave to auto-aim. Hold it and steer with the movement keys.', '轻按剑气键自动瞄准，按住时可用移动键调整方向。')
  el('bind-mode').textContent = profileName(profile)
  for (const id of PLAYERS) {
    if (id === 'p2' && profile !== 'shared') continue
    const column = document.createElement('section')
    column.className = 'bind-player ' + id
    if (profile === 'shared') {
      const title = document.createElement('h2')
      title.textContent = id.toUpperCase() + '  ·  ' + fighterName(id)
      column.append(title)
    }
    for (const skill of skillsFor(easy)) column.append(row(id, skill))
    if (profile === 'mouse' || profile === 'easy-mouse') {
      column.append(row(id, 'stop'))
      if (!easy) column.append(row(id, 'preview'))
    } else {
      const grid = document.createElement('div')
      grid.className = 'bind-movement'
      for (const index of [0, 2, 1, 3]) grid.append(row(id, 'move', index))
      if (!easy) grid.append(row(id, 'adjust', 0), row(id, 'adjust', 1))
      column.append(grid)
    }
    columns.append(column)
  }

  function commit() {
    editor.close()
    apply(draft)
  }

  editor.onkeydown = e => {
    // Holding the lobby Enter key must never skip the confirmation step.
    if (starting && e.key === 'Enter' && !capture) {
      if (e.repeat || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) {
        e.preventDefault()
        return
      }
      if (e.target === el('bind-reset') || e.target === el('bind-cancel') || e.target === el('bind-close')) return
      e.preventDefault()
      commit()
      return
    }
    if (starting && e.key === 'Escape') return // Native dialog cancel discards the draft.
    if (!capture) return
    if (e.code === 'Tab') { capture = null; refresh(); return }
    e.preventDefault()
    if (e.repeat || e.isComposing) return
    if (e.code === 'Escape') { capture = null; refresh(); return }
    if (e.metaKey || e.ctrlKey || e.altKey) return refresh(t('Choose a single key without Ctrl, Alt or Meta.', '请单按一个键，不要同时按住 Ctrl、Alt 或 Meta。'))
    const code = alternate(capture) && e.code === 'Backspace' ? '' : e.code
    const other = code && slotFor(draft, code)
    const result = assignKey(draft, capture, code)
    if (result === 'reserved') return refresh(t('That key is reserved. Try another key or press Esc.', '这是保留键。请换一个键或按 Esc 取消。'))
    if (result === 'occupied') return refresh(t('That key is already taken. Choose an unused key.', '这个键已被占用。请选择空闲键位。'))
    const selected = capture
    capture = null
    if (result === 'swapped' && other) refresh(t('Swapped ' + name(selected) + ' and ' + name(other) + '.',
      '已交换「' + name(selected) + '」和「' + name(other) + '」的键位。'))
    else refresh(code ? name(selected) + '  ·  ' + keyName(code) : t('Alternate key cleared.', '已清除备用键。'))
  }
  el('bind-reset').onclick = () => {
    draft = defaults(profile)
    capture = null
    if (starting) save.focus({ preventScroll: true })
    refresh(starting
      ? t('Default keys restored. Enter the arena to save them.', '已恢复默认键位，进入对决时保存。')
      : t('Default keys restored for this mode. Apply to keep them.', '已恢复当前模式的默认键位，点击「应用」保存。'))
  }
  save.onclick = commit
  el('bind-cancel').onclick = el('bind-close').onclick = () => editor.close()
  refresh()
  editor.showModal()
  const focus = starting ? save : el('bind-p1-ranged-0')
  focus.focus({ preventScroll: true })
  columns.scrollTop = 0
  editor.scrollTop = 0
}

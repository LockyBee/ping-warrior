import { t } from './i18n'
import { skillName } from './labels'
import { PLAYERS, type PlayerId, type Skill } from './types'

export const ORDER = ['ranged', 'melee', 'dash', 'parry'] as const
const EASY_ORDER = ['ranged', 'dash', 'parry'] as const
export function skillsFor(easy: boolean) { return easy ? EASY_ORDER : ORDER }
export type Profile = 'mouse' | 'solo' | 'shared' | 'easy-mouse' | 'easy-solo'
export type Action = Skill | 'move' | 'adjust' | 'stop' | 'preview'
export type Bindings = Record<Action, string[]>
export type Layout = Record<PlayerId, Bindings>
export type Slot = { id: PlayerId; action: Action; index: number }
export function profileName(profile: Profile) {
  if (profile === 'shared') return t('Local 2P · Shared keyboard', '本地双人 · 共用键盘')
  if (profile === 'easy-mouse') return t('Easy · Mouse', '新手 · 键鼠')
  if (profile === 'easy-solo') return t('Easy · Keyboard', '新手 · 键盘')
  return profile === 'mouse' ? t('Solo · Mouse', '单人 · 键鼠') : t('Solo · Keyboard', '单人 · 键盘')
}
const empty: Bindings = { move: [], adjust: [], ranged: [], melee: [], dash: [], parry: [], stop: [], preview: [] }
export const MOUSE: Bindings = {
  ...empty, ranged: ['KeyQ'], melee: ['KeyW'], dash: ['KeyE'], parry: ['KeyR'],
  stop: ['KeyS'], preview: ['ShiftLeft', 'ShiftRight'],
}
export const KEYS: Layout = {
  p1: {
    ...empty, move: ['KeyW', 'KeyA', 'KeyS', 'KeyD'], ranged: ['KeyH'], melee: ['KeyJ'],
    dash: ['KeyK'], parry: ['KeyL', 'Space'], adjust: ['KeyU', 'KeyI'],
  },
  p2: {
    ...empty, move: ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'], ranged: ['Comma', 'Numpad1'],
    melee: ['Period', 'Numpad2'], dash: ['Slash', 'Numpad3'], parry: ['ShiftRight', 'Numpad0'], adjust: ['KeyN', 'KeyM'],
  },
}

export function defaults(profile: Profile): Layout {
  const mouse = profile === 'mouse' || profile === 'easy-mouse'
  const layout = structuredClone({ p1: mouse ? MOUSE : KEYS.p1, p2: profile === 'shared' ? KEYS.p2 : empty })
  // Remove unused slots from capture, conflict detection and live key lookup alike.
  if (profile === 'easy-mouse' || profile === 'easy-solo') {
    layout.p1.melee = []
    layout.p1.preview = []
    layout.p1.adjust = []
  }
  return layout
}

const names = new Map(Object.entries({
  Space: 'Space', ShiftLeft: 'L Shift', ShiftRight: 'R Shift',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']',
  Minus: '-', Equal: '=', Backquote: '`', Backslash: '\\', IntlBackslash: '< >',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadDecimal: 'Num .', NumpadMultiply: 'Num *', NumpadDivide: 'Num /',
  Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn', Insert: 'Ins',
}))
export function keyName(code: string) {
  if (/^Key[A-Z]$|^Digit[0-9]$/.test(code)) return code.slice(-1)
  if (/^Numpad[0-9]$/.test(code)) return 'Num ' + code.slice(-1)
  return names.get(code) ?? ''
}

export function actionName({ action, index }: Slot) {
  if (action === 'move') return [t('Move up', '向上'), t('Move left', '向左'), t('Move down', '向下'), t('Move right', '向右')][index]
  if (action === 'adjust') return [t('Aim left', '向左微调'), t('Aim right', '向右微调')][index]
  if (action === 'stop') return t('Stop moving', '停止移动')
  if (action === 'preview') return t('Preview skill', '预览技能')
  return skillName(action)
}

export function alternate({ action, index }: Slot) {
  return action !== 'move' && action !== 'adjust' && index === 1
}

function slots(layout: Layout) {
  const result: Slot[] = []
  for (const id of PLAYERS) {
    for (const action of Object.keys(layout[id]) as Action[]) {
      layout[id][action].forEach((_, index) => result.push({ id, action, index }))
    }
  }
  return result
}

export function slotFor(layout: Layout, code: string) {
  if (!code) return undefined
  return slots(layout).find(({ id, action, index }) => layout[id][action][index] === code)
}

// Only edit the dialog's draft. Occupied keys trade places, including across
// players, so a swap can't silently disable movement or fire two skills.
export function assignKey(draft: Layout, slot: Slot, code: string) {
  const keys = draft[slot.id][slot.action]
  if (!keyName(code) && !(code === '' && alternate(slot))) return 'reserved'
  if (keys[slot.index] === code) return 'unchanged'
  const conflict = code && slotFor(draft, code)
  if (conflict) {
    if (!keys[slot.index]) return 'occupied'
    draft[conflict.id][conflict.action][conflict.index] = keys[slot.index]
  }
  keys[slot.index] = code
  return conflict ? 'swapped' : 'changed'
}

export function readLayout(profile: Profile, json: string | null): Layout {
  const layout = defaults(profile)
  if (!json) return layout
  try {
    const stored = JSON.parse(json)
    const used = new Set<string>()
    // Rebuild only the known slots, never arbitrary properties from storage.
    for (const slot of slots(layout)) {
      const { id, action, index } = slot
      const values = stored?.[id]?.[action]
      const key = values?.[index]
      if (!Array.isArray(values) || typeof key !== 'string') return defaults(profile)
      if (key === '' ? !alternate(slot) : !keyName(key) || used.has(key)) return defaults(profile)
      if (key) used.add(key)
      layout[id][action][index] = key
    }
    return layout
  } catch { return defaults(profile) }
}

const storageKey = (profile: Profile) => 'ping999_keys_v1_' + profile
export function loadProfile(profile: Profile) {
  try { return readLayout(profile, localStorage.getItem(storageKey(profile))) }
  catch { return defaults(profile) }
}
export function saveProfile(profile: Profile, layout: Layout, current?: Layout) {
  // A player can confirm the existing controls every round without a storage write.
  if (current && slots(layout).every(({ id, action, index }) =>
    layout[id][action][index] === current[id][action][index])) return true
  try {
    localStorage.setItem(storageKey(profile), JSON.stringify(layout))
    return true
  } catch { return false }
}

export function movementLabel(move: string[]) {
  if (move.join() === KEYS.p2.move.join()) return t('Arrows', '方向键')
  const labels = move.map(keyName)
  return labels.every(s => s.length === 1) ? labels.join('') : labels.join(' ')
}

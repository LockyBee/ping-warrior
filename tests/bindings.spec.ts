import { afterEach, describe, expect, it, vi } from 'vitest'
import { assignKey, defaults, keyName, loadProfile, readLayout, saveProfile, slotFor, type Slot } from '../src/bindings'
import { beginAim, pointerMotion, stick, updateAim } from '../src/controls'
import { startGame } from '../src/engine'

const wave: Slot = { id: 'p1', action: 'ranged', index: 0 }
const spare: Slot = { id: 'p2', action: 'parry', index: 1 }

describe('Held pointer movement', () => {
  const move = { pointerType: 'mouse', pointerId: 7, button: -1, buttons: 2 }

  it('follows the secondary button even when the primary is already down', () => {
    expect(pointerMotion({ ...move, button: 2, buttons: 3 }, null)).toBe('press')
    expect(pointerMotion({ ...move, button: 0, buttons: 2 }, 7)).toBe('track')
    expect(pointerMotion({ ...move, button: 2, buttons: 1 }, 7)).toBe('release')
  })

  it('recovers a missed mouse release and never re-arms from hovering after S', () => {
    expect(pointerMotion({ ...move, buttons: 0 }, 7)).toBe('release')
    expect(pointerMotion(move, null)).toBe('track')
    expect(pointerMotion({ ...move, button: 0, buttons: 1 }, null)).toBe('track')
  })

  it('ignores unrelated pointers without breaking touch movement', () => {
    expect(pointerMotion({ ...move, pointerId: 3, buttons: 0 }, 7)).toBe('ignore')
    expect(pointerMotion({ ...move, pointerType: 'touch', buttons: 1 }, 7)).toBe('track')
  })
})

describe('Local key bindings', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each(['mouse', 'solo', 'shared', 'easy-mouse', 'easy-solo'] as const)('only saves edits confirmed for the selected %s profile', profile => {
    const storage = new Map<string, string>()
    const setItem = vi.fn((key: string, value: string) => storage.set(key, value))
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem })
    const current = loadProfile(profile)
    const draft = structuredClone(current)
    expect(assignKey(draft, wave, 'Enter')).toBe('reserved')
    expect(saveProfile(profile, draft, current)).toBe(true)
    expect(setItem).not.toHaveBeenCalled()
    expect(assignKey(draft, wave, 'KeyF')).toBe('changed')
    expect(loadProfile(profile)).toEqual(current)
    expect(saveProfile(profile, draft, current)).toBe(true)
    expect(loadProfile(profile)).toEqual(draft)
    expect(setItem).toHaveBeenCalledTimes(1)
    expect(storage.size).toBe(1)
  })

  it('frees unused keys for Easy without rebinding full controls', () => {
    const mouse = defaults('easy-mouse'), keyboard = defaults('easy-solo')
    expect(slotFor(mouse, 'KeyW')).toBeUndefined()
    expect(slotFor(mouse, 'ShiftLeft')).toBeUndefined()
    expect(slotFor(keyboard, 'KeyJ')).toBeUndefined()
    expect(slotFor(keyboard, 'KeyU')).toBeUndefined()
    expect(slotFor(keyboard, 'KeyW')?.action).toBe('move')
    expect(assignKey(mouse, wave, 'KeyW')).toBe('changed')
    expect(slotFor(defaults('mouse'), 'KeyW')?.action).toBe('melee')
    expect(slotFor(defaults('solo'), 'KeyJ')?.action).toBe('melee')
  })

  it('can confirm unchanged controls when browser storage is unavailable', () => {
    vi.stubGlobal('localStorage', undefined)
    const current = defaults('mouse')
    const draft = structuredClone(current)
    expect(saveProfile('mouse', draft, current)).toBe(true)
    assignKey(draft, wave, 'KeyF')
    expect(saveProfile('mouse', draft, current)).toBe(false)
    expect(slotFor(draft, 'KeyF')).toEqual(wave)
  })

  it('keeps mouse, solo keyboard and shared keyboard changes independent', () => {
    const mouse = defaults('mouse')
    expect(assignKey(mouse, wave, 'KeyF')).toBe('changed')
    expect(slotFor(mouse, 'KeyF')).toEqual(wave)
    expect(slotFor(mouse, 'KeyQ')).toBeUndefined()
    expect(slotFor(mouse, 'ArrowUp')).toBeUndefined()
    expect(defaults('mouse').p1.ranged).toEqual(['KeyQ'])
    expect(defaults('solo').p1.ranged).toEqual(['KeyH'])
    expect(defaults('shared').p1.ranged).toEqual(['KeyH'])
    expect(readLayout('mouse', JSON.stringify(mouse))).toEqual(mouse)
  })

  it('swaps two occupied keys without losing an action, including across players', () => {
    const shared = defaults('shared')
    expect(assignKey(shared, wave, 'ArrowLeft')).toBe('swapped')
    expect(slotFor(shared, 'KeyH')).toEqual({ id: 'p2', action: 'move', index: 1 })
    expect(slotFor(shared, 'ArrowLeft')).toEqual(wave)
    expect(assignKey(shared, wave, 'ArrowLeft')).toBe('unchanged')
    expect(stick(new Set(['KeyH', 'ArrowDown']), shared.p2)).toEqual({ x: -1, z: 1 })
    expect(readLayout('shared', JSON.stringify(shared))).toEqual(shared)
  })

  it('allows clearing an alternate but never strands a primary key', () => {
    const shared = defaults('shared')
    expect(assignKey(shared, spare, '')).toBe('changed')
    expect(slotFor(shared, '')).toBeUndefined()
    expect(slotFor(shared, 'Numpad0')).toBeUndefined()
    expect(assignKey(shared, spare, 'KeyH')).toBe('occupied')
    expect(assignKey(shared, wave, '')).toBe('reserved')
    expect(slotFor(shared, 'KeyH')).toEqual(wave)
    expect(readLayout('shared', JSON.stringify(shared))).toEqual(shared)
    expect(assignKey(shared, spare, 'Numpad6')).toBe('changed')
    expect(keyName(shared.p2.parry[1])).toBe('Num 6')
  })

  it('uses reassigned directions and fine aim while charging the wave', () => {
    const s = startGame(12, '2p', 0)
    const shared = defaults('shared')
    assignKey(shared, { id: 'p1', action: 'move', index: 0 }, 'KeyF')
    assignKey(shared, { id: 'p1', action: 'adjust', index: 1 }, 'Digit1')
    expect(stick(new Set(['KeyW']), shared.p1)).toEqual({ x: 0, z: 0 })
    const aim = beginAim(s, 'p1', 'KeyH')
    updateAim(aim, s, 'p1', new Set(['KeyF']), 1, true, shared.p1)
    expect(aim.angle).toBeCloseTo(-Math.PI / 2)
    updateAim(aim, s, 'p1', new Set(['Digit1']), 100, false, shared.p1)
    expect(aim.angle).toBeCloseTo(-Math.PI / 2 + .24)
  })

  it('rejects broken storage, duplicates, reserved keys and untrusted key labels', () => {
    const shared = defaults('shared')
    for (const raw of [null, '{', '{}', JSON.stringify(defaults('mouse'))]) {
      expect(readLayout('shared', raw)).toEqual(shared)
    }
    for (const code of ['Escape', 'ControlLeft', 'Enter', 'F5', 'KeyM', 'constructor', '<b>']) {
      const invalid = defaults('shared')
      invalid.p1.ranged[0] = code
      expect(readLayout('shared', JSON.stringify(invalid))).toEqual(shared)
    }
    expect(assignKey(shared, wave, 'Escape')).toBe('reserved')
    expect(shared).toEqual(defaults('shared'))
  })
})

import { clamp, point } from './field'
import { SPIKE_MS } from './network'
import type { CommandPacket, FighterState, GameState } from './types'

export const PARRY_STOP = 200
export const FAULT_MS = 320
export const FLASH_GAP = 420
export const SIGNAL_MS = 950
export const SPOTLIGHT_MS = 1080

// A bad link is not proof of loss. Only a packet that has resolved can say who lost what.
export function signalFault(s: GameState, packet?: CommandPacket) {
  const t = s.stageMs, prev = s.signal
  if (!packet && prev && t - prev.at < SIGNAL_MS) return
  const flash = !prev || t - prev.flashAt >= FLASH_GAP
  s.signal = {
    at: t, flashAt: flash ? t : prev.flashAt,
    owner: packet?.owner, kind: packet?.kind, ping: packet?.latencyMs ?? s.currentPingMs,
  }
  if (flash) {
    s.screenShakeMs = Math.max(s.screenShakeMs, packet ? 180 : 135)
    s.events.push({ type: 'link-fault', x: 0, z: 0, atMs: s.elapsedMs, owner: packet?.owner })
  }
}

export function highlightParry(s: GameState, f: FighterState) {
  const epic = f.parryPingMs >= SPIKE_MS
  s.hitStopMs = Math.max(s.hitStopMs, epic ? PARRY_STOP : 65)
  s.screenShakeMs = Math.max(s.screenShakeMs, 160)
  if (epic) {
    s.spotlight = { ...point(f), owner: f.id, at: s.stageMs, ping: f.parryPingMs }
  }
  return epic
}

export function flashPower(s: GameState) {
  if (!s.signal || s.status !== 'playing') return 0
  const age = s.stageMs - s.signal.flashAt
  return Math.max(0, 1 - age / FAULT_MS) ** 1.4
}

function smooth(x: number) {
  const t = clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}

export function focusAmount(age: number) {
  return smooth(age / 105) * (1 - smooth((age - 172) / 365))
}

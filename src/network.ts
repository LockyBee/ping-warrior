import { clamp } from './field'
import { ROUND_DURATION_MS, type CommandPacket, type GameState, type PlayerId } from './types'

export const MAX_PING_MS = 999
export const PING_SAMPLE_MS = 150
export const HIGH_PING_MS = 400
export const SPIKE_MS = 520
export const CRITICAL_MS = 800
export const WAIT_MARK_MS = 180
export const RECEIPT_MS = 550

export function pingLimit(ms: number) {
  return Number.isFinite(ms) ? clamp(Math.round(ms), 0, MAX_PING_MS) : MAX_PING_MS
}

// Connection labels are purely descriptive. Network lag never slows world physics.
const stable = { label: 'Stable', color: '#75f4c0' }
const busy = { label: 'Unstable', color: '#ffda76' }
const congested = { label: 'Congested', color: '#ff994a' }
const critical = { label: 'High ping', color: '#ff6356' }

export function linkAt(ms: number) {
  return ms >= CRITICAL_MS ? critical : ms >= HIGH_PING_MS ? congested : ms >= 120 ? busy : stable
}

// A response can arrive earlier or later than the ping at the time of input.
// Report elapsed time and the observed delay, without peeking at the next spike
// or revealing a dropped command until the simulation resolves it.
export function flight(s: GameState, owner: PlayerId) {
  if (s.status !== 'playing') return null
  let chosen: CommandPacket | undefined, best = 0
  for (const p of s.packets) {
    if (p.owner !== owner) continue
    const move = p.kind === 'move' || p.kind === 'steer'
    if (move && p.id < s[owner].lastMoveId) continue
    if (p.resolvedAtMs !== undefined && s.networkMs - p.resolvedAtMs >= RECEIPT_MS) continue
    const age = (p.resolvedAtMs ?? s.networkMs) - p.sentAtMs
    if (age < WAIT_MARK_MS && (p.executed || p.latencyMs < WAIT_MARK_MS)) continue
    // Keep skills readable while the player holds the mouse to move.
    const priority = (move ? 1 : 3) + (p.executed ? 0 : 1)
    if (priority < best || (priority === best && !move && !p.executed)) continue
    best = priority
    chosen = p
  }
  if (!chosen) return null
  const ms = (chosen.resolvedAtMs ?? s.networkMs) - chosen.sentAtMs
  const status = !chosen.executed ? 'waiting' : chosen.dropped ? 'lost' : 'delay'
  return { packet: chosen, ms, status } as const
}

// Find the newest server tick that has arrived. Adjacent ticks in a sample share
// one return delay. An older sample can still be arriving when a newer one wins.
// This yields gaps and catch-up without ever rewinding the displayed world.
export function visibleThrough(trace: readonly number[], localMs: number) {
  for (let i = Math.min(trace.length - 1, Math.floor(localMs / PING_SAMPLE_MS)); i >= 0; i--) {
    const arrived = localMs - Math.floor(trace[i] / 2)
    if (arrived >= i * PING_SAMPLE_MS) return Math.min(arrived, (i + 1) * PING_SAMPLE_MS - 1)
  }
  return 0
}

// A shared trace keeps a burst independent of frame rate, input spam and AI decisions.
// The wire and both fighters sample the same value at the moment a command is sent.
export function pingTrace(limit: number, random: () => number): readonly number[] {
  const count = Math.floor(ROUND_DURATION_MS / PING_SAMPLE_MS) + 1
  const samples = new Array<number>(count).fill(0)
  if (!limit) return samples
  const base = Math.min(40, limit * .48)
  let drift = 0
  for (let i = 0; i < count; i++) {
    samples[i] = base * (1 + drift)
    drift = clamp(.83 * drift + (random() - .5) * .23, -.34, .46)
  }

  // A queue fills quickly, fluctuates under load and drains more slowly.
  // Each burst has its own onset, peak and duration, separated by quiet stretches.
  const between = (min: number, max: number) => min + Math.floor(random() * (max - min + 1))
  // Give both players a short clean opening, then let them feel a spike before
  // a quick duel can end. A mild burst is always followed by a stronger one.
  let start = between(10, 18)
  let needSpike = true
  while (start < count) {
    const strong: boolean = needSpike || random() < .60
    needSpike = !strong
    const rise = between(1, strong ? 2 : 4)
    const strength = strong ? .68 + random() * .45 : .15 + random() * .45
    const hold = strong ? between(11, 19) : between(4, 10)
    const drain = random() < .42 ? between(1, 3) : between(5, 10)
    // Congestion can clear briefly and build again before fully draining.
    const respite = strong && random() < .82 ? between(3, hold - 4) : Infinity
    const length = rise + hold + drain
    let load = 1
    for (let i = 0; i < length && start + i < count; i++) {
      const envelope = Math.min(1, (i + 1) / rise, (length - i) / drain)
      load = clamp(.66 * load + .34 + (random() - .5) * .17, .77, 1.16)
      const queue = i >= rise + respite && i < rise + respite + 2 ? .16 : 1
      samples[start + i] += (limit - base) * strength * envelope * load * queue
    }
    start += length + between(10, 23)
  }
  return samples.map(ms => clamp(Math.round(ms), 1, limit))
}

import type { Bonus, blankPoints } from './scoring'

export type PlayerId = 'p1' | 'p2'
export type GameMode = '1p' | '2p'
export type Skill = 'melee' | 'ranged' | 'parry' | 'dash'
export type ActionKind = 'move' | 'steer' | Skill
export interface Vec2 { x: number; z: number }
export const PLAYERS = ['p1', 'p2'] as const
export const enemy = (p: PlayerId): PlayerId => p === 'p1' ? 'p2' : 'p1'
export const COLORS = { p1: '#52e3ff', p2: '#ff6454' }
export const NAMES = { p1: 'Aster', p2: 'Vesper' }
export const ROUND_DURATION_MS = 45_000
export const MAX_HP = 10
export const FIGHTER_SPEED = 5.8
export const FIGHTER_RADIUS = .48
export const WAVE_HEIGHT = .86
export const WAVE_SPEED = 9.5
export const WAVE_RADIUS = .59
export const WAVE_WINDUP_MS = 125
export const WAVE_LIFETIME_MS = 4200
export const WAVE_ORIGIN = .54
export const DASH_RANGE = 3.15
export const DASH_MS = 145
export const MELEE_RANGE = 2.45
export const LUNGE = 1.35
export const MELEE_HALF_ARC = 1.33
export const PARRY_WINDOW_MS = 330
export const EASY_PARRY_WINDOW_MS = PARRY_WINDOW_MS * 1.25
export const COOLDOWN = { melee: 485, ranged: 945, parry: 1120, dash: 3850 }

export interface CommandPacket {
  id: number
  owner: PlayerId
  kind: ActionKind
  point?: Vec2
  // A manual shot locks a direction. Assisted shots acquire a target on arrival.
  direction?: Vec2
  // Local send time, then the authoritative tick after the outbound leg.
  sentAtMs: number
  executeAtMs: number
  latencyMs: number
  dropped: boolean
  executed: boolean
  // Local clock when the response is observed, including return-path jitter.
  resolvedAtMs?: number
}
export interface Cast {
  kind: 'melee' | 'ranged'
  start: number
  release: number
  angle: number
  strike: number
  dash: number
}
export interface BotState {
  nextThinkMs: number
  nextAttackMs: number
  nextMoveMs: number
  reacted: number
  lastSeen: Vec2
}
export interface FighterState extends Vec2 {
  ai?: BotState
  // Latched per seat for this duel only, before the simulated network can drop a command.
  hasPlayerInput: boolean
  lastActiveInputMs: number
  // Only on extrapolated display copies. Cover always uses the confirmed position.
  serverPosition?: Vec2
  id: PlayerId
  vx: number
  vz: number
  correction: { from: Vec2; to: Vec2; at: number; outside: boolean } | null
  longestJump: number
  target: Vec2 | null
  steer: Vec2
  lastMoveId: number
  angle: number
  distance: number
  walking: boolean
  hp: number
  score: number
  points: ReturnType<typeof blankPoints>
  lastSkillGlitchMs: number
  combo: number
  maxCombo: number
  cooldown: Record<Skill, number>
  cast: Cast | null
  buffer: CommandPacket | null
  lastSlash: number
  slashAngle: number
  lastShot: number
  dashUntil: number
  dashAngle: number
  edgeRun: { from: Vec2; to: Vec2; start: number; travel: number; syncAtMs: number } | null
  chain: number
  parryActiveUntilMs: number
  parryPingMs: number
  parryScored: boolean
  damageFlashMs: number
  parryFlashMs: number
  perfectParries: number
  maxPingParried: number
  lastLost: boolean
  packetsLost: number
  revealedUntil: number
}
export interface Projectile extends Vec2 {
  id: number
  owner: PlayerId
  velocity: Vec2
  spawnedAtMs: number
  reflectedCount: number
}
export type GameEventType =
  | 'packet-sent' | 'packet-dropped' | 'move-executed' | 'cast-start' | 'melee-slash' | 'ranged-fired'
  | 'parry-start' | 'parry-reflect' | 'damage' | 'match-end'
  | 'dash' | 'slice' | 'bonus' | 'link-fault'
export interface GameEvent extends Vec2 {
  type: GameEventType
  atMs: number
  owner?: PlayerId
  value?: number
  kind?: ActionKind
  bonus?: Bonus
}
export interface FloatingCallout extends Vec2 {
  text: string
  color: string
  createdAtMs: number
}
export type RankTier = keyof typeof import('./ranks').rankLines

export interface Signal {
  at: number
  flashAt: number
  ping: number
  owner?: PlayerId
  kind?: ActionKind
}
export interface Spotlight extends Vec2 {
  at: number
  ping: number
  owner: PlayerId
}
export interface GameState {
  /** An exhibition can end by KO or timeout, but never awards points or a rank. */
  exhibition?: boolean
  status: 'idle' | 'playing' | 'ended'
  mode: GameMode
  easy: boolean
  seed: number
  rngState: number
  nextId: number
  // Local input clock and the latest visible server tick, respectively.
  networkMs: number
  staleMs: number
  elapsedMs: number
  remainingMs: number
  carryMs: number
  maxPingMs: number
  pingTrace: readonly number[]
  currentPingMs: number
  peakPingMs: number
  // The stage clock continues through hit stop, but pauses with the match.
  stageMs: number
  signal: Signal | null
  spotlight: Spotlight | null
  p1: FighterState
  p2: FighterState
  packets: CommandPacket[]
  projectiles: Projectile[]
  winner: PlayerId | 'draw' | null
  winReason: 'ko' | 'timeout' | null
  rank: RankTier
  screenShakeMs: number
  hitStopMs: number
  callouts: FloatingCallout[]
  events: GameEvent[]
}

import { computeRank } from './ranks'
import { PLAYERS, type GameState, type PlayerId, type RankTier } from './types'

export interface LeaderboardEntry {
  callsign: string
  score: number
  maxPingParried: number
  rank: RankTier
  createdAt: number
}

export type Names = Record<PlayerId, string>
const STORAGE_KEY = 'ping999_ring_scores_v1'
const WINS_KEY = 'ping999_ring_wins_v1'
const NAME_KEY = 'ping999_names_v1'
interface Standing {
  callsign: string
  wins: number
  bestScore: number
}
const SAMPLES = [
  { callsign: 'Skywire', score: 18990, wins: 5 },
  { callsign: 'LagMage', score: 12640, wins: 8 },
  { callsign: 'Echo', score: 9990, wins: 2 },
  { callsign: 'Bitcrush', score: 7560, wins: 5 },
  { callsign: 'Cloudburst', score: 4820, wins: 3 },
]

export function callsign(value: string, id: PlayerId) {
  const clean = value.normalize('NFC').replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '').trim().replace(/\s+/gu, ' ')
  return Array.from(clean || id.toUpperCase()).slice(0, 12).join('')
}

function order(a: LeaderboardEntry, b: LeaderboardEntry) {
  return b.score - a.score || (b.maxPingParried || 0) - (a.maxPingParried || 0)
}

function read(key: string) {
  try {
    const value = localStorage.getItem(key)
    return value === null ? null : JSON.parse(value)
  } catch { return null }
}

function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true }
  catch { return false }
}

// Keep real scores under the original storage key. Empty after reset is distinct
// from an uninitialized booth. Examples never compete with players or reach disk.
export class Booth {
  readonly names: Names = { p1: 'P1', p2: 'P2' }
  private scores: LeaderboardEntry[] = []
  private latest = new Set<LeaderboardEntry>()
  // The top ten scores can roll off. A player's win count and personal best must not.
  private standings = new Map<string, Standing>()
  samples = false
  sessionOnly = false

  constructor() {
    const names = read(NAME_KEY)
    for (const id of PLAYERS) {
      if (typeof names?.[id] === 'string') this.names[id] = callsign(names[id], id)
    }
    this.reloadScores()
  }

  private reloadScores() {
    if (this.sessionOnly) return
    const rows = read(STORAGE_KEY)
    const history = read(WINS_KEY)
    this.samples = rows === null && history === null
    this.scores = Array.isArray(rows) ? rows
      .filter(e => typeof e?.callsign === 'string' && Number.isFinite(e.score))
      .sort(order).slice(0, 10) : []
    this.standings.clear()
    if (Array.isArray(history)) {
      for (const row of history) {
        if (typeof row?.callsign === 'string' && Number.isSafeInteger(row.wins) &&
            row.wins >= 0 && Number.isFinite(row.bestScore)) this.standings.set(row.callsign, row)
      }
    }
    // Older score rows have no winner. Recover known personal bests, never infer wins.
    for (const row of this.scores) this.updateStanding(row.callsign, row.score, false)
  }

  private updateStanding(name: string, score: number, won: boolean) {
    const prior = this.standings.get(name)
    this.standings.set(name, {
      callsign: name,
      bestScore: Math.max(score, prior?.bestScore ?? score),
      wins: (prior?.wins ?? 0) + (won ? 1 : 0),
    })
  }

  rename(id: PlayerId, value: string) {
    this.names[id] = callsign(value, id)
    return write(NAME_KEY, this.names)
  }

  clearNames() {
    // The scene and the results card keep references to this object.
    for (const id of PLAYERS) this.names[id] = id.toUpperCase()
    try { localStorage.removeItem(NAME_KEY); return true }
    catch { return false }
  }

  private save() {
    this.samples = false
    const scoresSaved = write(STORAGE_KEY, this.scores)
    const standingsSaved = write(WINS_KEY, [...this.standings.values()])
    this.sessionOnly = !scoresSaved || !standingsSaved
  }

  reset() {
    this.scores = []
    this.standings.clear()
    this.latest.clear()
    this.save()
  }

  record(s: GameState, names: Names) {
    if (s.exhibition || s.status !== 'ended') return
    this.latest.clear()
    const entrants = PLAYERS.filter(id => (id === 'p1' || s.mode === '2p') && s[id].hasPlayerInput)
    // Even an empty save would permanently replace the sample standings.
    if (!entrants.length) return
    this.reloadScores()
    const createdAt = Date.now()
    for (const id of entrants) {
      const entry = {
        callsign: callsign(names[id], id), score: s[id].score, maxPingParried: s[id].maxPingParried,
        rank: computeRank(s, id), createdAt,
      }
      this.updateStanding(entry.callsign, entry.score, s.winner === id)
      this.scores.push(entry)
      this.latest.add(entry)
    }
    this.scores.sort(order).splice(10)
    this.save()
  }

  get top() {
    if (this.samples) return SAMPLES.map(({ callsign, score }) => ({ callsign, score, fresh: false }))
    return this.scores.slice(0, 5).map(row => ({ ...row, fresh: this.latest.has(row) }))
  }

  get mostWins() {
    const rows = this.samples
      ? SAMPLES.map(({ callsign, wins, score }) => ({ callsign, wins, bestScore: score }))
      : [...this.standings.values()].filter(row => row.wins > 0)
    return rows.sort((a, b) => b.wins - a.wins || b.bestScore - a.bestScore).slice(0, 5)
  }
}

import { startExhibition, stepGame } from './engine'
import type { GameMode, GameState } from './types'

export const IDLE_MS = 2000
export const INTERMISSION_MS = 1200

// Only the lobby draws entropy. An explicit seed replays the whole duel,
// including both AI decisions and the same connection trace as a real match.
export class AttractDuel {
  state: GameState

  constructor(mode: GameMode, seed = crypto.getRandomValues(new Uint32Array(1))[0]) {
    this.state = startExhibition(seed, mode)
  }

  get over() { return this.state.status === 'ended' }

  advance(dt: number) {
    this.state = stepGame(this.state, dt)
    return this.state
  }
}

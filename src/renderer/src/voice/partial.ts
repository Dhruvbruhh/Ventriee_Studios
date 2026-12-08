/** How often, while a turn is being heard, to ask the local Whisper server for a partial. */
export const PARTIAL_INTERVAL_MS = 1500

export interface PartialState {
  /** A partial request is in flight; skip ticks until it settles. */
  pending: boolean
  /** When the last partial finished, so we keep the interval between partials. */
  lastAt: number
  /** The turn this partial belongs to; a result is dropped once the turn changes. */
  turnStart: number
}

export const emptyPartialState = (): PartialState => ({ pending: false, lastAt: 0, turnStart: 0 })

/** True when a partial transcription should be sent right now. Pure decision, no side effects. */
export function shouldFirePartial(s: PartialState, now: number, enabled: boolean, hearing: boolean): boolean {
  return enabled && hearing && !s.pending && now - s.lastAt >= PARTIAL_INTERVAL_MS
}

/** A partial result only applies while its turn is still the one being listened to. */
export function isCurrentTurn(s: PartialState, turnStart: number): boolean {
  return s.pending && s.turnStart === turnStart
}

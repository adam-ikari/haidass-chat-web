export type TurnPhase =
  | 'idle'
  | 'listening'
  | 'preparing'
  | 'drafting'
  | 'generating'
  | 'verifying'
  | 'committing'
  | 'done'
  | 'cancelled'
  | 'error'

export interface TurnState {
  id: string
  phase: TurnPhase
  committedText: string
  draftText: string
  terminal: boolean
  invalidTransitions: number
}

export type TurnEvent =
  | { type: 'START'; id: string }
  | { type: 'DRAFT_DELTA'; text: string }
  | { type: 'SEGMENT_STABLE'; text: string }
  | { type: 'PHASE'; phase: 'preparing' | 'drafting' | 'generating' | 'verifying' | 'committing' }
  | { type: 'CANCEL' }
  | { type: 'COMMIT' }
  | { type: 'FAIL' }

const TRANSITIONS: Record<TurnPhase, TurnPhase[]> = {
  idle: ['listening', 'preparing'],
  listening: ['preparing', 'cancelled'],
  preparing: ['drafting', 'generating', 'cancelled', 'error'],
  drafting: ['generating', 'verifying', 'cancelled', 'error'],
  generating: ['verifying', 'committing', 'cancelled', 'error'],
  verifying: ['committing', 'generating', 'cancelled', 'error'],
  committing: ['done', 'error'],
  done: [],
  cancelled: [],
  error: [],
}

const TERMINAL: TurnPhase[] = ['done', 'cancelled', 'error']

export function initialTurn(id: string): TurnState {
  return { id, phase: 'idle', committedText: '', draftText: '', terminal: false, invalidTransitions: 0 }
}

export function transitionTurn(turn: TurnState, event: TurnEvent): TurnState {
  if (turn.terminal) return { ...turn, invalidTransitions: turn.invalidTransitions + 1 }
  if (event.type === 'START') {
    return { ...initialTurn(event.id), phase: 'preparing', terminal: false }
  }
  if (turn.id && event.type !== 'DRAFT_DELTA' && event.type !== 'SEGMENT_STABLE' && turn.id === '') {
    return turn
  }
  if (event.type === 'DRAFT_DELTA') {
    return { ...turn, draftText: event.text }
  }
  if (event.type === 'SEGMENT_STABLE') {
    if (!event.text || turn.committedText.endsWith(event.text)) return turn
    return { ...turn, committedText: turn.committedText + event.text }
  }
  const next: TurnPhase =
    event.type === 'PHASE'
      ? event.phase
      : event.type === 'CANCEL'
        ? 'cancelled'
        : event.type === 'COMMIT'
          ? 'done'
          : event.type === 'FAIL'
            ? 'error'
            : turn.phase
  if (next === turn.phase) return turn
  if (!TRANSITIONS[turn.phase].includes(next)) {
    return { ...turn, invalidTransitions: turn.invalidTransitions + 1 }
  }
  return { ...turn, phase: next, terminal: TERMINAL.includes(next), draftText: next === 'cancelled' ? '' : turn.draftText }
}

export function appendCommitted(turn: TurnState, segment: string): TurnState {
  return transitionTurn(turn, { type: 'SEGMENT_STABLE', text: segment })
}

export function visibleTurnText(turn: TurnState): string {
  return turn.committedText
}

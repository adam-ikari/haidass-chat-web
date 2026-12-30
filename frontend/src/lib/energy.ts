import type { ProactiveFrequency } from './proactive'

/**
 * Continuous background thinking is driven by an energy level (0..100)
 * instead of fixed interval timers.
 *
 * Energy charges during silence toward a frequency-dependent target. A user
 * message resets energy just above the think threshold so the next reflection
 * starts promptly; each thought spends energy and the next wake is the exact
 * time relaxation needs to reach the next threshold. When a stored thought is
 * ready, the next threshold is the proactive-speak threshold; otherwise it is
 * the think threshold. High energy therefore thinks/speaks sooner, low energy
 * rests longer, and disabled proactive chat schedules nothing.
 */
export type EnergyTier = 'high' | 'medium' | 'low' | 'dormant'

export interface EnergyProfile {
  /** Energy the resting mind relaxes toward during silence (must exceed thresholds). */
  target: number
  /** Exponential relaxation time constant toward `target`. */
  tauMs: number
  /** Energy that triggers a background reflection cycle. */
  thinkThreshold: number
  /** Energy that allows a stored thought to be judged for proactive speech. */
  speakThreshold: number
  /** Post-message energy above the think threshold. */
  messageStimulus: number
}

export const ENERGY_MAX = 100
export const ENERGY_MIN_DELAY_MS = 1_800
export const ENERGY_MAX_DELAY_MS = 30 * 60_000
export const ENERGY_STIMULUS_INPUT = 2
export const ENERGY_THINK_COST = 26
export const ENERGY_DECISION_COST = 6
export const ENERGY_SPEAK_COST = 22

export const ENERGY_PROFILES: Record<ProactiveFrequency, EnergyProfile> = {
  high: {
    target: 78,
    tauMs: 55_000,
    thinkThreshold: 56,
    speakThreshold: 58,
    messageStimulus: 8,
  },
  medium: {
    target: 60,
    tauMs: 110_000,
    thinkThreshold: 38,
    speakThreshold: 50,
    messageStimulus: 8,
  },
  low: {
    target: 42,
    tauMs: 420_000,
    thinkThreshold: 24,
    speakThreshold: 32,
    messageStimulus: 6,
  },
}

export function clampEnergy(level: number): number {
  return Math.min(ENERGY_MAX, Math.max(0, level))
}

export function energyTier(level: number): EnergyTier {
  if (level >= 60) return 'high'
  if (level >= 40) return 'medium'
  if (level >= 20) return 'low'
  return 'dormant'
}

/** Relax energy exponentially toward the profile target after `elapsedMs`. */
export function relaxEnergy(
  level: number,
  elapsedMs: number,
  frequency: ProactiveFrequency,
): number {
  const profile = ENERGY_PROFILES[frequency]
  if (elapsedMs <= 0) return clampEnergy(level)
  const decay = Math.exp(-elapsedMs / profile.tauMs)
  return clampEnergy(profile.target + (level - profile.target) * decay)
}

export function stimulateEnergy(level: number, stimulus: number): number {
  return clampEnergy(level + Math.max(0, stimulus))
}

export function spendEnergy(level: number, cost: number): number {
  return clampEnergy(level - Math.max(0, cost))
}

/** Energy right after a user message: enough for one prompt reflection. */
export function energyAfterUserMessage(frequency: ProactiveFrequency): number {
  const profile = ENERGY_PROFILES[frequency]
  return clampEnergy(profile.thinkThreshold + profile.messageStimulus)
}

/** Time for relaxed energy to reach `threshold`; Infinity if it never will. */
export function timeToReachEnergy(
  level: number,
  threshold: number,
  frequency: ProactiveFrequency,
): number {
  const profile = ENERGY_PROFILES[frequency]
  if (level >= threshold) return 0
  if (threshold >= profile.target || level >= profile.target) return Number.POSITIVE_INFINITY
  return profile.tauMs * Math.log((profile.target - level) / (profile.target - threshold))
}

/**
 * Next wake delay: the time relaxation needs to cross the next threshold
 * (speak threshold while a candidate exists, else think threshold). There is
 * no fixed frequency; energy level determines the wait.
 */
export function nextMindDelay(
  level: number,
  frequency: ProactiveFrequency,
  hasCandidate: boolean,
): number {
  const profile = ENERGY_PROFILES[frequency]
  const threshold = hasCandidate ? profile.speakThreshold : profile.thinkThreshold
  const crossing = timeToReachEnergy(level, threshold, frequency)
  if (!Number.isFinite(crossing)) return ENERGY_MAX_DELAY_MS
  if (crossing <= 0) return ENERGY_MIN_DELAY_MS
  return Math.round(
    Math.min(ENERGY_MAX_DELAY_MS, Math.max(ENERGY_MIN_DELAY_MS, crossing + 800)),
  )
}

import type { ProactiveFrequency } from './proactive'
import { getLoadedAgentRuntime } from './agent-runtime'

/**
 * Continuous background thinking is driven by an energy level (0..100).
 * The policy math lives in the agent runtime's `background_mind` module; this
 * file holds only the external profile values and forwards calls to it.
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
  /** Floor for wake delay; realtime keeps the mind continuously active. */
  minDelayMs?: number
}

export const ENERGY_MAX = 100
export const ENERGY_MIN_DELAY_MS = 1_800
export const ENERGY_MAX_DELAY_MS = 30 * 60_000
export const ENERGY_STIMULUS_INPUT = 2
export const ENERGY_THINK_COST = 26
export const ENERGY_DECISION_COST = 6
export const ENERGY_SPEAK_COST = 22

export const ENERGY_PROFILES: Record<ProactiveFrequency, EnergyProfile> = {
  realtime: {
    target: 100,
    tauMs: 9_000,
    thinkThreshold: 32,
    speakThreshold: 40,
    messageStimulus: 20,
    minDelayMs: 600,
  },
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

function mindCall<T>(action: string, payload: Record<string, unknown>, fallback: () => T): T {
  const runtime = getLoadedAgentRuntime()
  if (!runtime) return fallback()
  return runtime.invokeModuleSync<T>('background_mind', action, payload)
}

export function clampEnergy(level: number): number {
  return mindCall<{ level: number }>(
    'clamp',
    { level },
    () => ({ level: Math.min(ENERGY_MAX, Math.max(0, level)) }),
  ).level
}

export function energyTier(level: number): EnergyTier {
  return mindCall<{ tier: EnergyTier }>(
    'tier',
    { level },
    () => {
      if (level >= 60) return { tier: 'high' as const }
      if (level >= 40) return { tier: 'medium' as const }
      if (level >= 20) return { tier: 'low' as const }
      return { tier: 'dormant' as const }
    },
  ).tier
}

/** Relax energy exponentially toward the profile target after `elapsedMs`. */
export function relaxEnergy(
  level: number,
  elapsedMs: number,
  frequency: ProactiveFrequency,
): number {
  const profile = ENERGY_PROFILES[frequency]
  return mindCall<{ level: number }>(
    'relax',
    { level, elapsed_ms: elapsedMs, target: profile.target, tau_ms: profile.tauMs },
    () => {
      const decay =
        elapsedMs <= 0 || profile.tauMs <= 0 ? 1 : Math.exp(-elapsedMs / profile.tauMs)
      const next = profile.target + (level - profile.target) * decay
      return { level: Math.min(ENERGY_MAX, Math.max(0, next)) }
    },
  ).level
}

export function stimulateEnergy(level: number, stimulus: number): number {
  return mindCall<{ level: number }>(
    'stimulate',
    { level, stimulus },
    () => ({ level: clampEnergy(level + Math.max(0, stimulus)) }),
  ).level
}

export function spendEnergy(level: number, cost: number): number {
  return mindCall<{ level: number }>(
    'spend',
    { level, cost },
    () => ({ level: clampEnergy(level - Math.max(0, cost)) }),
  ).level
}

/** Energy right after a user message: enough for one prompt reflection. */
export function energyAfterUserMessage(frequency: ProactiveFrequency): number {
  const profile = ENERGY_PROFILES[frequency]
  return mindCall<{ level: number }>(
    'reset_for_message',
    { think_threshold: profile.thinkThreshold, message_stimulus: profile.messageStimulus },
    () => ({ level: clampEnergy(profile.thinkThreshold + profile.messageStimulus) }),
  ).level
}

/**
 * Next wake delay: the time relaxation needs to cross the next threshold
 * (speak threshold while a candidate exists, else think threshold).
 */
export function nextMindDelay(
  level: number,
  frequency: ProactiveFrequency,
  hasCandidate: boolean,
): number {
  const profile = ENERGY_PROFILES[frequency]
  return mindCall<{ delay_ms: number }>(
    'next_delay',
    {
      level,
      target: profile.target,
      tau_ms: profile.tauMs,
      think_threshold: profile.thinkThreshold,
      speak_threshold: profile.speakThreshold,
      has_candidate: hasCandidate,
      min_delay_ms: profile.minDelayMs ?? ENERGY_MIN_DELAY_MS,
    },
    () => ({ delay_ms: ENERGY_MIN_DELAY_MS }),
  ).delay_ms
}

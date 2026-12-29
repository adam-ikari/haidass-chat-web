import { MODEL_KEY } from './config'

const KEY = `hd-onboard-${MODEL_KEY}`

export function hasSeenOnboarding(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function markOnboardingSeen(): void {
  try {
    localStorage.setItem(KEY, '1')
  } catch {
    // storage disabled: prompt again next time
  }
}

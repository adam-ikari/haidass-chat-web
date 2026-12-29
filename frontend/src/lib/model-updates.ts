import { CALC_MODEL, getSmallModelStatus } from './small-model'
import { getSlowModelStatus } from './slow-model'
import { getStoryModelStatus } from './story-model'
import { getVisionStatus } from './vision'

/** Check downloaded optional content for newer versions without blocking chat. */
export async function hasOutdatedModels(): Promise<boolean> {
  try {
    const statuses = await Promise.all([
      getSlowModelStatus(),
      getStoryModelStatus(),
      getVisionStatus(),
      getSmallModelStatus(CALC_MODEL),
    ])
    return statuses.some((status) => status.outdated)
  } catch {
    return false
  }
}

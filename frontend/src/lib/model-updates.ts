import { CALC_MODEL, getSmallModelStatus } from './small-model'
import { getSlowModelStatus } from './slow-model'
import { getStoryModelStatus } from './story-model'
import { getVisionStatus } from './vision'

/** Check downloaded optional content for newer versions without blocking chat. */
export async function getOutdatedModelSignature(): Promise<string> {
  try {
    const statuses = await Promise.all([
      getSlowModelStatus(),
      getStoryModelStatus(),
      getVisionStatus(),
      getSmallModelStatus(CALC_MODEL),
    ])
    return statuses
      .map((status, index) => (status.outdated ? `${index}:${status.totalBytes}` : ''))
      .filter(Boolean)
      .join(',')
  } catch {
    return ''
  }
}

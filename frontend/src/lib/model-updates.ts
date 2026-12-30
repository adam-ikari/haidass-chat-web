import { CALC_MODEL, getSmallModelStatus } from './small-model'
import { getSlowModelStatus } from './slow-model'
import { SPEECH_MODEL } from './speech-spec'
import { getStoryModelStatus } from './story-model'
import { getVisionStatus } from './vision'

/** Check downloaded optional content for newer versions without blocking chat. */
export async function getOutdatedModelSignature(webGpu = true): Promise<string> {
  try {
    const statuses = await Promise.all([
      webGpu ? getSlowModelStatus() : Promise.resolve(null),
      getStoryModelStatus(),
      getVisionStatus(),
      getSmallModelStatus(CALC_MODEL),
      getSmallModelStatus(SPEECH_MODEL),
    ])
    return statuses
      .map((status, index) => (status?.outdated ? `${index}:${status.totalBytes}` : ''))
      .filter(Boolean)
      .join(',')
  } catch {
    return ''
  }
}

import type { Store } from './store'
import type { DeleteRecordingResult } from '../shared/types'

const DAY = 24 * 60 * 60 * 1000

/** A meeting's audio has had its time once its meeting ended more than `days` days ago; 0 days never. */
export const recordingExpired = (days: number, endedAt: number | null, now: number): boolean =>
  days > 0 && endedAt != null && Number.isFinite(endedAt) && endedAt < now - days * DAY

/**
 * Settings → Storage → "Delete audio after": the audio of every meeting that ended longer ago than that goes,
 * one meeting at a time. Transcripts, notes, summaries and exported copies stay; deleteRecording refuses a meeting
 * that is still recording, has no transcript yet, or whose join failed.
 */
export async function cleanUpRecordings(d: {
  store: Pick<Store, 'db'>
  days: () => number
  hasAudio: (id: string) => boolean
  remove: (id: string, expired: (endedAt: number | null) => boolean) => Promise<DeleteRecordingResult>
  now?: () => number
}): Promise<string[]> {
  const days = d.days()
  if (days <= 0) return []
  const now = d.now?.() ?? Date.now()
  const rows = d.store.db.prepare('SELECT id FROM meetings WHERE trashed_at IS NULL AND ended_at IS NOT NULL AND ended_at < ? ORDER BY ended_at')
    .all(now - days * DAY) as Array<{ id: string }>
  const deleted: string[] = []
  for (const { id } of rows) {
    if (!d.hasAudio(id)) continue
    // read the setting again for each: it may have changed while an earlier one waited for its recorder
    const result = await d.remove(id, endedAt => recordingExpired(d.days(), endedAt, d.now?.() ?? Date.now()))
    if (result === 'deleted') deleted.push(id)
  }
  return deleted
}

import { afterEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore, type Store } from '../src/main/store'
import { deleteRecording } from '../src/main/deleteRecording'
import { hasRecordedAudio } from '../src/main/audio'
import { cleanUpRecordings, recordingExpired } from '../src/main/recordingCleanup'
import { recordingCleanupDays } from '../src/main/settings'

const DAY = 24 * 60 * 60 * 1000, NOW = 1000 * DAY
const roots: string[] = [], stores: Store[] = []
afterEach(() => { stores.splice(0).forEach(s => s.close()); roots.splice(0).forEach(d => rmSync(d, { recursive: true, force: true })) })

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'yogurt-cleanup-')); roots.push(root)
  const store = openStore(join(root, 'yogurt.db')); stores.push(store)
  const dirOf = (id: string) => join(root, id)
  const meeting = (daysAgo: number, { transcript = true, summary = false } = {}) => {
    const endedAt = NOW - daysAgo * DAY
    const m = store.createMeeting({ title: `${daysAgo} days ago`, startedAt: endedAt - 1000, endedAt, eventId: null, app: null, state: 'done', attendees: [] })
    if (transcript) store.addSegments([{ meetingId: m.id, track: 'them', startMs: 0, endMs: 1000, text: 'Hello', speaker: null }])
    if (summary) store.setNotes(m.id, { enhanced: 'Summary' })
    mkdirSync(dirOf(m.id)); for (const f of ['me.m4a', 'them.ogg', 'metadata.json']) writeFileSync(join(dirOf(m.id), f), 'fixture')
    return m.id
  }
  let days = 30
  const removed = vi.fn()
  const run = () => cleanUpRecordings({
    store, days: () => days, now: () => NOW, hasAudio: id => hasRecordedAudio(dirOf(id)),
    remove: (id, expired) => deleteRecording(id, { store, dirOf, busy: () => false, settle: async () => {}, removed, expired }),
  })
  return { store, dirOf, meeting, run, removed, setDays: (d: number) => { days = d } }
}

describe('deleting old audio', () => {
  it('deletes audio of meetings older than the chosen age and keeps their transcript and notes', async () => {
    const s = setup()
    const old = s.meeting(45), recent = s.meeting(10)
    expect(await s.run()).toEqual([old])
    expect(readdirSync(s.dirOf(old))).toEqual(['metadata.json'])
    expect(s.store.segments(old).map(l => l.text)).toEqual(['Hello'])
    expect(existsSync(join(s.dirOf(recent), 'me.m4a'))).toBe(true)
    // nothing left to do: a meeting without audio is skipped, not reported again
    expect(await s.run()).toEqual([])
    expect(s.removed).toHaveBeenCalledTimes(1)
  })
  it('needs no summary, but never deletes audio that has no transcript yet', async () => {
    const s = setup()
    const untranscribed = s.meeting(60, { transcript: false }), summarized = s.meeting(60, { summary: true })
    expect(await s.run()).toEqual([summarized])
    expect(existsSync(join(s.dirOf(untranscribed), 'me.m4a'))).toBe(true)
  })
  it('does nothing when set to Never, and skips trashed meetings', async () => {
    const s = setup()
    const old = s.meeting(400), trashed = s.meeting(400)
    s.store.trashMeeting(trashed)
    s.setDays(0)
    expect(await s.run()).toEqual([])
    expect(existsSync(join(s.dirOf(old), 'me.m4a'))).toBe(true)
    s.setDays(365)
    expect(await s.run()).toEqual([old])
    expect(existsSync(join(s.dirOf(trashed), 'me.m4a'))).toBe(true)
  })
  it('rechecks the age after the recorder settles', async () => {
    const s = setup(); const id = s.meeting(45)
    const result = await deleteRecording(id, { store: s.store, dirOf: s.dirOf, busy: () => false, settle: async () => {}, removed: () => {}, expired: () => false })
    expect(result).toBe('kept')
    expect(existsSync(join(s.dirOf(id), 'me.m4a'))).toBe(true)
  })
})

describe('the age setting', () => {
  it('accepts only the offered choices', () => {
    expect(recordingCleanupDays({})).toBe(0)
    expect(recordingCleanupDays({ deleteRecordingsAfterDays: 30 })).toBe(30)
    for (const bad of [1, -7, NaN, Infinity]) expect(recordingCleanupDays({ deleteRecordingsAfterDays: bad })).toBe(0)
  })
  it('counts from when the meeting ended', () => {
    expect(recordingExpired(7, NOW - 8 * DAY, NOW)).toBe(true)
    expect(recordingExpired(7, NOW - 6 * DAY, NOW)).toBe(false)
    expect(recordingExpired(7, null, NOW)).toBe(false)
    expect(recordingExpired(0, 0, NOW)).toBe(false)
  })
})

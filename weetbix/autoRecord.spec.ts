// Teams calls record by themselves (rebrand.mjs). Run on the renamed copy by build.sh: upstream's source doesn't do this.
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { quit } from './e2e'

const teams = { bundleId: 'com.microsoft.teams2', name: 'Microsoft Teams' }
const zoom = { bundleId: 'us.zoom.xos', name: 'zoom.us' }
const start = Date.now() - 60_000
const event = { id: 'ev1', title: 'Design review', start, end: start + 30 * 60_000, attendees: [], url: 'https://teams.microsoft.com/l/1' }

const fake = <T = unknown>(app: ElectronApplication, fn: string, arg?: unknown) =>
  app.evaluate((_e, [fn, arg]) => (globalThis as unknown as Record<string, Record<string, (a?: unknown) => unknown>>).__fake__[fn as string](arg), [fn, arg] as const) as Promise<T>
const cards = (app: ElectronApplication) => app.windows().filter((w) => !w.isClosed() && w.url().includes('#prompt')).length
const route = async (app: ElectronApplication) => (await fake<{ route: string }>(app, 'main')).route
const recording = async (app: ElectronApplication) => (await fake<{ view: { kind: string } | null }>(app, 'widget')).view?.kind === 'recording'

async function launch(settings: object = {}) {
  const userData = mkdtempSync(join(tmpdir(), 'weetbix-e2e-'))
  writeFileSync(join(userData, 'settings.json'), JSON.stringify(settings))
  const app = await electron.launch({ args: [join(import.meta.dirname, '../out/main/index.js')], env: { ...process.env, YOGURT_FAKE: '1', YOGURT_USER_DATA: userData } })
  await expect((await app.firstWindow()).getByTestId('home')).toBeVisible()
  return app
}
const signals = (app: ElectronApplication, micApps: object[], events: object[] = []) => fake(app, 'signals', { micApps, events })
async function hangUp(app: ElectronApplication, events: object[] = []) {
  await fake(app, 'silence', 60_000)
  await signals(app, [], events)
  await fake(app, 'advance', 5_000)
  await expect.poll(() => recording(app)).toBe(false)
}

test('a Teams call records with no question and without opening the note, and stops when the call ends', async () => {
  const app = await launch()
  try {
    const before = await route(app)
    await signals(app, [teams])
    await expect.poll(() => recording(app)).toBe(true)
    expect(cards(app)).toBe(0)
    expect(await route(app)).toBe(before)
    await hangUp(app)
  } finally { await quit(app) }
})

test('joining the same calendar meeting again records again', async () => {
  const app = await launch()
  try {
    await signals(app, [teams], [event])
    await expect.poll(() => recording(app)).toBe(true)
    await hangUp(app, [event])
    await fake(app, 'silence', 0)
    // NEW_CALL_MS off the mic, then back: a new call
    await fake(app, 'advance', 130_000)
    await signals(app, [teams], [{ ...event, start: event.start }])
    await expect.poll(() => recording(app)).toBe(true)
  } finally { await quit(app) }
})

test('Zoom still asks, and nothing records with meeting reminders off', async () => {
  const app = await launch()
  try {
    await signals(app, [zoom])
    await expect.poll(() => cards(app)).toBe(1)
    expect(await recording(app)).toBe(false)
  } finally { await quit(app) }
  const off = await launch({ meetingReminders: 'off' })
  try {
    await signals(off, [teams])
    await fake(off, 'advance', 3_000)
    expect(await recording(off)).toBe(false)
  } finally { await quit(off) }
})

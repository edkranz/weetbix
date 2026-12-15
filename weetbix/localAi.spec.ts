// Summaries and Ask off (localAi.mjs): records and transcribes only. Run on the renamed copy by build.sh.
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openFromCorner } from './cornerNavigation'

const profile = (settings: object = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'weetbix-e2e-'))
  writeFileSync(join(dir, 'settings.json'), JSON.stringify(settings))
  return dir
}
async function launch(userData: string) {
  const app = await electron.launch({ args: [join(import.meta.dirname, '../out/main/index.js')], env: { ...process.env, YOGURT_FAKE: '1', YOGURT_USER_DATA: userData } })
  const page = await app.firstWindow()
  await expect(page.getByTestId('home')).toBeVisible()
  return { app, page }
}
const models = (userData: string, kind: string) => existsSync(join(userData, 'models', kind)) ? readdirSync(join(userData, 'models', kind)).filter((f) => /\.(gguf|bin)$/.test(f)) : []
const saved = (userData: string) => JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8'))
const quit = (app: ElectronApplication) => app.close()

/** an AI app: one request to the helper Claude starts */
function claude(userData: string) {
  const child = spawn(join(import.meta.dirname, '../resources/bin/yogurt-mcp'), [], { env: { ...process.env, YOGURT_USER_DATA: userData, YOGURT_MCP_NO_LAUNCH: '1' } })
  const replies = new Map<number, any>()
  let buf = '', next = 1
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (d: string) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); replies.set(m.id, m); buf = buf.slice(i + 1) } })
  const send = async (method: string, params: object = {}) => {
    const id = next++
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    await expect.poll(() => replies.has(id)).toBe(true)
    return replies.get(id).result
  }
  return { send, tool: (name: string, args: object) => send('tools/call', { name, arguments: args }), close: () => child.stdin.end() }
}

test('turned off, its models stay unused until removed, and are not downloaded again', async () => {
  const userData = profile()
  const first = await launch(userData)
  try {
    // the stand-in Mac is a bigger one: it gets a first notes model, then a better one
    await expect.poll(() => [models(userData, 'llm').length, models(userData, 'embed').length]).toEqual([2, 1])
    await openFromCorner(first.page, 'settings-open', 'storage', 'models')
    await expect(first.page.getByTestId('local-ai-toggle')).toHaveAttribute('aria-checked', 'true')
    await first.page.getByTestId('local-ai-toggle').click()
    await expect(first.page.getByTestId('local-ai')).toContainText('Restarting Weetbix')
    expect(saved(userData).localAi).toBe(false)
  } finally { await quit(first.app) }

  const second = await launch(userData)
  try {
    await openFromCorner(second.page, 'settings-open', 'storage', 'models')
    await expect(second.page.getByTestId('local-ai-toggle')).toHaveAttribute('aria-checked', 'false')
    const rows = second.page.locator('.settings-model-row')
    for (const purpose of ['Writes summaries and answers questions.', 'Writes summaries and answers questions.', 'Helps you search across meetings.']) {
      const row = rows.filter({ hasText: purpose }), before = await row.count()
      await row.first().getByRole('button').click()
      await second.page.getByTestId('model-remove-confirm').locator('.danger').click()
      await expect(row).toHaveCount(before - 1)
    }
    expect([...models(userData, 'llm'), ...models(userData, 'embed')]).toEqual([])
    // the speech models are in use: nothing offers to remove them
    await expect(rows.filter({ hasText: 'In use' }).first()).toBeVisible()
    expect(models(userData, 'asr').length).toBeGreaterThan(0)
  } finally { await quit(second.app) }

  const third = await launch(userData)
  try {
    await third.page.waitForTimeout(2_000)
    expect([...models(userData, 'llm'), ...models(userData, 'embed')]).toEqual([])
  } finally { await quit(third.app) }
})

test('off: a meeting is transcribed, nothing waits for a model, Ask is gone, and Claude writes the summary and title', async () => {
  const userData = profile({ localAi: false, aiApps: true, aiAppChanges: true })
  const { app, page } = await launch(userData)
  const ai = claude(userData)
  try {
    await expect(page.getByTestId('nav-home')).toBeVisible()
    await expect(page.getByTestId('nav-chat')).toHaveCount(0)
    await page.getByTestId('new-note').or(page.getByTestId('past-empty').getByRole('button')).first().click()
    await expect(page.getByTestId('note-state')).toHaveAttribute('data-state', 'recording')
    const id = (await page.evaluate(() => (window as any).yogurt.nav.current())).slice('/note/'.length)
    const lines = () => page.evaluate((id) => (window as any).yogurt.transcript.get(id), id).then((l: unknown[]) => l.length)
    await expect.poll(lines, { timeout: 30_000 }).toBeGreaterThanOrEqual(2)
    await expect(page.getByTestId('chat-open')).toHaveCount(0)
    await page.getByTestId('note-stop').click()
    await page.getByRole('tab', { name: 'Summary', exact: true }).click()
    await expect(page.getByTestId('summary-manual')).toContainText('An AI app connected to Weetbix can write one.')
    await expect(page.getByTestId('summary-manual').getByRole('button')).toHaveCount(0)

    const hello = await ai.send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Claude', version: '1' } })
    expect(hello.instructions).toContain('Its own AI is off')
    const tools = (await ai.send('tools/list')).tools.map((t: { name: string }) => t.name)
    expect(tools).toEqual(expect.arrayContaining(['get_transcript', 'set_summary', 'rename_meeting']))
    expect(tools).not.toContain('ask')
    expect(tools).not.toContain('rewrite_summary')
    expect((await ai.tool('ask', { question: 'What was decided?' })).isError).toBe(true)
    expect((await ai.tool('get_transcript', { id })).content[0].text).toMatch(/^\[\d\d:\d\d\] /)
    expect((await ai.tool('set_summary', { id, markdown: '## Decisions\n\n- Ship on Friday' })).isError).toBeFalsy()
    expect((await ai.tool('rename_meeting', { id, title: 'Release plan' })).isError).toBeFalsy()
    await expect(page.getByTestId('note-enhanced')).toContainText('Ship on Friday')
    await expect(page.getByTestId('note-title')).toHaveText('Release plan')
  } finally { ai.close(); await quit(app) }
})

test('off: a meeting left without a summary by an earlier launch is not left waiting', async () => {
  const userData = profile()
  const first = await launch(userData)
  let id = ''
  try {
    await first.page.getByTestId('new-note').or(first.page.getByTestId('past-empty').getByRole('button')).first().click()
    await expect(first.page.getByTestId('note-state')).toHaveAttribute('data-state', 'recording')
    id = (await first.page.evaluate(() => (window as any).yogurt.nav.current())).slice('/note/'.length)
    await expect.poll(() => first.page.evaluate((id) => (window as any).yogurt.transcript.get(id), id).then((l: unknown[]) => l.length), { timeout: 30_000 }).toBeGreaterThanOrEqual(2)
  } finally { first.app.process().kill('SIGKILL') }
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ ...saved(userData), localAi: false }))
  const second = await launch(userData)
  try {
    await expect.poll(() => second.page.evaluate((id) => (window as any).yogurt.notes.get(id), id).then((n: { status: string }) => n.status)).toBe('idle')
  } finally { await quit(second.app) }
})

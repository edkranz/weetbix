/**
 * Settings → Storage → Models → "Summaries and Ask on this computer". Off (settings.json localAi: false), the app only
 * records and transcribes: the notes model and the search model are neither downloaded nor used, so the models list lets
 * them be removed, Ask is hidden, and meetings wait for a summary and title from the person or an AI app (MCP). It is
 * read once at launch into the environment, which the windows' preload sees too, so changing it restarts the app.
 */
const OFF = "process.env.WEETBIX_LOCAL_AI === 'off'"
const HIDDEN = 'window.yogurt.models.aiOff'

/** new files in the copy: [from weetbix/, to] */
export const files = [['src/LocalAi.tsx', 'app/src/renderer/src/components/LocalAi.tsx']]

/** [file, text, replacement] */
export const rules = [
  // the setting, and the switch
  ['app/src/main/settings.ts', '  summaryTiming?: SummaryTiming\n', '  summaryTiming?: SummaryTiming\n  /** Weetbix: false keeps the notes and search models off this computer */\n  localAi?: boolean\n'],
  ['app/src/main/index.ts', 'function createSetup(): SetupController {\n', `function createSetup(): SetupController {
  // a restart inherits the last launch's environment, so it is cleared too
  if (loadSettings(join(userDataDir(), 'settings.json')).localAi === false) process.env.WEETBIX_LOCAL_AI = 'off'
  else delete process.env.WEETBIX_LOCAL_AI
`],
  ['app/src/main/index.ts', "  ipcMain.handle('models:list', () => modelStorage.list())\n", `  ipcMain.handle('models:list', () => modelStorage.list())
  ipcMain.handle('models:set-ai', (event, on: unknown) => {
    if (event.sender !== win?.webContents || typeof on !== 'boolean') return 'failed'
    if (activeMeeting() || transcribing()) return 'recording'
    updateSettings(settingsFile, { localAi: on ? undefined : false })
    if (!isFake()) { app.relaunch(relaunchOptions(process.platform, app.isPackaged, process.execPath, process.env.APPIMAGE)); app.quit() }
    return 'restarting'
  })
`],
  ['app/src/preload/index.ts', "    list: () => ipcRenderer.invoke('models:list'),\n", `    list: () => ipcRenderer.invoke('models:list'),\n    aiOff: ${OFF},\n    setAi: on => ipcRenderer.invoke('models:set-ai', on),\n`],
  ['app/src/shared/types.ts', '    list(): Promise<ModelInventory>\n', "    list(): Promise<ModelInventory>\n    aiOff: boolean\n    setAi(on: boolean): Promise<'restarting' | 'recording' | 'failed'>\n"],
  ['app/src/renderer/src/components/ModelsSettings.tsx', "import { notesPercent } from '../notesSetup'\n", "import { notesPercent } from '../notesSetup'\nimport { LocalAi } from './LocalAi'\n"],
  ['app/src/renderer/src/components/ModelsSettings.tsx', '    {failed && <SettingsStatus role="alert">', '    <LocalAi />\n    {failed && <SettingsStatus role="alert">'],

  // the models: no room kept for them, not found on disk, never downloaded
  ['app/src/main/setup.ts', 'await this.checkDisk([...waitFor, ...(hasUpgrade ? [] : [starterItem]), embedItem])', `await this.checkDisk([...waitFor, ...(${OFF} ? [] : [...(hasUpgrade ? [] : [starterItem]), embedItem])])`],
  ['app/src/main/setup.ts', '      if (hasUpgrade) {\n', `      if (hasUpgrade && !(${OFF})) {\n`],
  ['app/src/main/setup.ts', '      this.startNotes(starterItem, embedItem)\n', `      if (!(${OFF})) this.startNotes(starterItem, embedItem)\n`],

  // nothing waits for them: no model work is queued (telling voices apart uses another model), summaries are by hand
  ['app/src/main/notes/queue.ts', 'const done = new Promise<void>((yes, no) => { resolve = yes; reject = no })\n', `const done = new Promise<void>((yes, no) => { resolve = yes; reject = no })\n      if (${OFF} && kind !== 'voices') { resolve(); return done }\n`],
  ['app/src/main/settings.ts', "s.summaryTiming === 'manual' ? 'manual'", "s.localAi === false || s.summaryTiming === 'manual' ? 'manual'"],
  ['app/src/main/notes/index.ts', '  const queueWrite = (id: string, note?: string, allowPartial = false) => {\n', `  const queueWrite = (id: string, note?: string, allowPartial = false) => {
    if (${OFF}) { const m = p.store.meeting(id); if (m) finish(m, 'idle'); return Promise.resolve() }
`],
  // without this, a summary whose people changed would be tried again every few seconds
  ['app/src/main/notes/index.ts', 'if (p.store.meeting(id)?.summaryManual) { p.send(view(id)); return }', `if (${OFF} || p.store.meeting(id)?.summaryManual) { p.send(view(id)); return }`],

  // Ask: its page, its panel on a note, its shortcuts and its place in search
  ['app/src/renderer/src/components/Workspace.tsx', "    { route: '/chat', label: t('Ask'), Icon: AskBubble },\n", `    ...(${HIDDEN} ? [] : [{ route: '/chat', label: t('Ask'), Icon: AskBubble }]),\n`],
  ['app/src/renderer/src/components/Workspace.tsx', "if (over === 'blocked') return", `if (over === 'blocked' || ${HIDDEN}) return`],
  ['app/src/renderer/src/App.tsx', "Digit2: '/chat', ", `...(${HIDDEN} ? {} : { Digit2: '/chat' }), `],
  ['app/src/renderer/src/components/Shortcuts.tsx', "[t('Ask'), '⌘2'], ", `...(${HIDDEN} ? [] : [[t('Ask'), '⌘2']]), `],
  ['app/src/renderer/src/components/Shortcuts.tsx', "[t('Show or hide Ask Yogurt'), '⌘J'], ", `...(${HIDDEN} ? [] : [[t('Show or hide Ask Yogurt'), '⌘J']]), `],
  ['app/src/renderer/src/screens/Note.tsx', '<div className="note-floating-ask"><Ask id={id} recording={recording} anchor={chatAnchor} onSource={onSource} /></div>', `<div className="note-floating-ask">{!${HIDDEN} && <Ask id={id} recording={recording} anchor={chatAnchor} onSource={onSource} />}</div>`],
  ['app/src/renderer/src/components/Search.tsx', "].filter(c => (!c.id.startsWith('theme-')", `].filter(c => !(${HIDDEN} && c.id === 'chat') && (!c.id.startsWith('theme-')`],
  ['app/src/renderer/src/components/Search.tsx', 'if (running || !query.trim()) return', `if (running || !query.trim() || ${HIDDEN}) return`],
  ['app/src/renderer/src/components/Search.tsx', 'const enterAsks = queryFailed', `const enterAsks = ${HIDDEN} ? false : queryFailed`],
  ['app/src/renderer/src/components/Search.tsx', "{!!typed && primaryHint !== t('Ask')", `{!!typed && !${HIDDEN} && primaryHint !== t('Ask')`],
  ['app/src/renderer/src/components/Search.tsx', '{!!q.trim() && <button type="button" className="workspace-button"', `{!!q.trim() && !${HIDDEN} && <button type="button" className="workspace-button"`],

  ['app/src/renderer/src/searchRanking.ts', 'export function isSearchQuestion(query: string): boolean {\n', `export function isSearchQuestion(query: string): boolean {\n  if (${HIDDEN}) return false\n`],
  ['app/src/main/trayMenu.ts', '    ask, sep, open,', `    ...(${OFF} ? [] : [ask, sep]), open,`],

  // summaries: nothing offers to write one here
  ['app/src/renderer/src/screens/Note.tsx', 'const generation = summaryAction(', `const generation = ${HIDDEN} ? undefined : summaryAction(`],
  ['app/src/renderer/src/screens/Note.tsx', `<p>{t('You can generate a summary when you are ready.')}</p>
        <button type="button" className="workspace-button primary" disabled={disabled} onClick={onGenerate}>{t('Generate summary')}</button>`, `<p>{${HIDDEN} ? 'No summary yet. An AI app connected to Yogurt can write one.' : t('You can generate a summary when you are ready.')}</p>
        {!${HIDDEN} && <button type="button" className="workspace-button primary" disabled={disabled} onClick={onGenerate}>{t('Generate summary')}</button>}`],
  ['app/src/renderer/src/screens/Settings.tsx', 'const summaryDescription = ', `const summaryDescription = ${HIDDEN} ? 'Off. Turn it on in Storage, Models.' : `],
  ['app/src/renderer/src/screens/Settings.tsx', "disabled={!prefs || general.busy('summary-timing-retry')}", `disabled={!prefs || ${HIDDEN} || general.busy('summary-timing-retry')}`],

  // AI apps: the two tools that need the model go, and the others are told whose job summaries are
  ['app/src/main/mcp/server.ts', "  const listed = mcpTools(d.platform ?? 'darwin')\n", `  const listed = mcpTools(d.platform ?? 'darwin').filter((x) => !(${OFF} && ['ask', 'rewrite_summary'].includes(x.name)))\n`],
  ['app/src/main/mcp/server.ts', 'if (!tool) return said(', 'if (!tool || !listed.some((x) => x.name === name)) return said('],
  ['app/src/main/mcp/server.ts', 'and bring in meetings from other notes apps (create_meeting)."', `and bring in meetings from other notes apps (create_meeting)."
            + (${OFF} ? ' Its own AI is off: no meeting gets a summary or a better title unless you write it, from get_transcript, with set_summary and rename_meeting.' : '')`],
  ['app/src/main/mcp/importMeeting.ts', "'Yogurt writes it once its notes model has downloaded'", `(${OFF} ? 'none: its own AI is off, so write it with set_summary' : 'Yogurt writes it once its notes model has downloaded')`],
]

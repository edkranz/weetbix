// Turns a throwaway copy of the Yogurt source into Weetbix: node weetbix/rebrand.mjs <copy> <version>
// Run by build.sh, never on the checkout itself: the repository keeps upstream's files untouched, so syncing the fork
// doesn't conflict. Every exact rule must match; if upstream moves one of them the build stops here, rather than
// shipping an app that is half renamed or that updates itself back to Yogurt.
import { copyFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import * as localAi from './localAi.mjs'

const [copy, version] = process.argv.slice(2)
if (!copy || !/^\d+\.\d+\.\d+$/.test(version ?? '')) { console.error('usage: node weetbix/rebrand.mjs <copy> <version>'); process.exit(1) }
const root = resolve(copy)
if (!existsSync(join(root, '.weetbix-copy'))) { console.error(`${root} is not a copy made by weetbix/build.sh`); process.exit(1) }
const { name, slug, appId, repo, teamId, autoRecord } = JSON.parse(readFileSync(new URL('config.json', import.meta.url), 'utf8'))

const UPSTREAM_APP_ID = 'so.yogurt.app'
const UPSTREAM_TEAM_ID = '2JNSQVN3N8'

/** [file, text, replacement], before the name changes */
const EXACT = [
  // where installed copies look for new versions, and where the app's links go
  ['app/electron-builder.yml', 'owner: FrigadeHQ', `owner: ${repo.split('/')[0]}`],
  ['app/electron-builder.yml', 'repo: yogurt', `repo: ${repo.split('/')[1]}`],
  ['app/electron-builder.yml', 'extraMetadata:\n  name: yogurt', `extraMetadata:\n  name: ${slug}`],
  ['app/electron-builder.yml', `appId: ${UPSTREAM_APP_ID}`, `appId: ${appId}`],
  ['app/src/main/updates.ts', 'https://github.com/FrigadeHQ/yogurt/releases', `https://github.com/${repo}/releases`],
  ['app/src/shared/project.ts', "projectWebsite = 'https://yogurt.so'", `projectWebsite = 'https://github.com/${repo}'`],
  ['app/src/shared/project.ts', 'https://github.com/FrigadeHQ/yogurt', `https://github.com/${repo}`],
  ['app/src/renderer/src/components/cornerMenuModel.ts', "projectWebsite + '/updates'", "projectRepository + '/releases'"],
  ['app/src/renderer/src/components/cornerMenuModel.ts', "projectWebsite + '/discord'", "'https://yogurt.so/discord'"],
  // the helper AI apps start opens the app by its id
  ['app/native/yogurt-mcp/main.swift', UPSTREAM_APP_ID, appId],
  // release-mac.sh checks what it built
  ['app/scripts/release-mac.sh', UPSTREAM_APP_ID, appId],
  ['app/scripts/release-mac.sh', UPSTREAM_TEAM_ID, teamId],
  ['app/resources/about/Credits.html', 'Made by the team at', 'A personal fork of <a href="https://github.com/FrigadeHQ/yogurt">Yogu&#114;t</a>, made by the team at'],
]

/**
 * Calls in these apps (config.json autoRecord, by the names in app/src/main/detect.ts) record by themselves: no "Take
 * notes?" card, and Weetbix's window stays where it is. Everything else is upstream's: the recording stops when the call
 * ends, one stopped by hand doesn't start again in the same call, and Settings → meeting reminders Off turns this off too.
 * A calendar meeting that has its recording already (left and joined again) gets a second note, since startMeeting only
 * opens the first. If it can't start, the card asks as before.
 */
const OFFER = 'offer: (p) => { if (!preCall.armed()) prompts.offer(p) }'
EXACT.push(['app/src/main/index.ts', OFFER, `offer: (p) => {
      if (preCall.armed()) return
      if (!p.app || !(${JSON.stringify(autoRecord)} as string[]).includes(p.app)) { prompts.offer(p); return }
      const title = p.title || t('{app} call', { app: p.app })
      try {
        startMeeting({ title, event: p.event, app: p.app })
        if (!activeMeeting()) startMeeting({ title, event: null, app: p.app })
        console.info(\`CALL auto-record app=\${p.app}\`)
      } catch (e) { console.error('auto-record failed', e); prompts.offer(p) }
    }`])

EXACT.push(...localAi.rules)
for (const [from, to] of localAi.files) copyFileSync(new URL(from, import.meta.url), join(root, to))

/** files and folders the name changes in: what goes into the Mac app, and the scripts that build and check it */
const NAMED = [
  'app/src', 'app/native/yogurt-mac', 'app/native/yogurt-audio', 'app/native/yogurt-mcp', 'app/resources/about',
  'app/electron-builder.yml', 'app/package.json', 'app/scripts/release-mac.sh', 'app/scripts/sign.cjs',
]
const TEXT = /\.(ts|tsx|js|cjs|mjs|json|html|css|swift|plist|yml|sh)$/
// "Yogurt" as a word, in any language's grammar (Yogurtin, Yogurt가), after a \n in a string too; never part of an
// identifier or a file name (YogurtApi, AboutYogurt). Lowercase yogurt stays: it names files, the yogurt:// link, the
// iPhone app's protocol and the share server, which all still have to match upstream's.
const NAME = /(?:(?<![A-Za-z0-9_])|(?<=\\[nt]))Yogurt(?![A-Z0-9_])/g
const LEFT = /\w*Yogurt\w*/g
const IDENTIFIER = /^(?:[A-Za-z]\w*Yogurt\w*|Yogurt[A-Z]\w*)$/

const files = (path) => statSync(path).isDirectory()
  ? readdirSync(path).flatMap((f) => files(join(path, f)))
  : TEXT.test(path) ? [path] : []

const problems = []
for (const [file, from, to] of EXACT) {
  const path = join(root, file)
  const text = existsSync(path) ? readFileSync(path, 'utf8') : ''
  if (!text.includes(from)) { problems.push(`${file} no longer has: ${from}`); continue }
  writeFileSync(path, text.replaceAll(from, () => to))
}

let changed = 0
for (const path of NAMED.flatMap((p) => files(join(root, p)))) {
  const before = readFileSync(path, 'utf8')
  const after = before.replace(NAME, () => { changed++; return name })
  if (after !== before) writeFileSync(path, after)
  for (const [word] of after.matchAll(LEFT)) if (!IDENTIFIER.test(word)) problems.push(`${path.slice(root.length + 1)} still says ${word}`)
  if (after.includes('FrigadeHQ') && !path.endsWith('Credits.html')) problems.push(`${path.slice(root.length + 1)} still points at FrigadeHQ`)
}

const pkgFile = join(root, 'app/package.json')
const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
pkg.version = version
writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n')
if (pkg.productName !== name) problems.push(`app/package.json productName is ${pkg.productName}`)

if (problems.length) {
  console.error(`The rename needs updating for this version of Yogurt (weetbix/rebrand.mjs):\n- ${[...new Set(problems)].join('\n- ')}`)
  process.exit(1)
}
console.log(`${name} ${version}: changed the name in ${changed} places`)

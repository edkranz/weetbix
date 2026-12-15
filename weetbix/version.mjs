// Weetbix's version: upstream's, with a two-digit build number on the end. Yogurt 0.3.119 gives 0.3.11900, 0.3.11901…
// It is always higher than the release before, so installed copies see it as an update, and it says which Yogurt it is.
//   node weetbix/version.mjs            → the first build of this Yogurt
//   node weetbix/version.mjs --next     → the next one, after the releases on GitHub (needs gh)
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function nextVersion(upstream, released) {
  const [major, minor, patch] = upstream.split('.').map(Number)
  const first = patch * 100
  const used = released.map((t) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(t)?.slice(1).map(Number))
    .filter((v) => v && v[0] === major && v[1] === minor && v[2] >= first && v[2] < first + 100).map((v) => v[2])
  const build = used.length ? Math.max(...used) + 1 : first
  if (build >= first + 100) throw new Error(`100 builds of Yogurt ${upstream} already: sync the fork first`)
  return `${major}.${minor}.${build}`
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'))
  const released = process.argv[2] === '--next'
    ? execFileSync('gh', ['api', `repos/${read('config.json').repo}/releases`, '--paginate', '--jq', '.[].tag_name'], { encoding: 'utf8' }).split('\n')
    : []
  console.log(nextVersion(read('../app/package.json').version, released))
}

// What Weetbix's specs share. Copied next to upstream's specs by try.sh and build.sh.
import type { ElectronApplication } from '@playwright/test'

/**
 * Quits the app a spec started. On a busy computer (GitHub's Macs) Electron can stall in its very last step, after the app
 * has saved everything and said "APP quitting": it waits on background threads that get no processor time. Waiting along
 * fails a spec that had already passed, so after a while the app is stopped instead.
 */
export async function quit(app: ElectronApplication, wait = 10_000) {
  const child = app.process()
  const closed = app.close()
  let timer: NodeJS.Timeout | undefined
  const stuck = new Promise<true>((resolve) => { timer = setTimeout(() => resolve(true), wait) })
  if (await Promise.race([closed, stuck])) {
    console.log(`the app had not quit after ${wait / 1000} s: stopped it`)
    child.kill('SIGKILL')
    await closed.catch(() => {})
  }
  clearTimeout(timer)
}

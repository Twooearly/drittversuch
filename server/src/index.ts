import { mkdir } from 'node:fs/promises'
import { buildApp } from './app.ts'
import { Deletions } from './deletion.ts'
import { loadConfig } from './config.ts'
import { fetchGrades, watcherLane } from './nak.ts'
import { Push } from './push.ts'
import { Releases } from './releases.ts'
import { Vaults } from './vault.ts'
import { Watcher } from './watcher.ts'

const config = loadConfig()
await mkdir(config.dataDir, { recursive: true, mode: 0o700 })

const push = new Push(config.dataDir, config.vapidSubject)
await push.init()

const vaults = new Vaults(config.dataDir)
const deletions = new Deletions(config.dataDir, vaults)
await deletions.init()

const releases = new Releases(config.dataDir)
await releases.init()

const app = await buildApp(config, push, { vaults, deletions, releases, watcherHealthy: () => watcher.healthy() })

const watcher = new Watcher({
  dataDir: config.dataDir,
  accounts: config.accounts,
  fetch: (account, sessionDir) => fetchGrades(config.nakBin, account, sessionDir, watcherLane),
  notify: (payload) => push.notify(payload),
  log: (message) => app.log.info(message),
  releases,
})

await app.listen({ port: config.port, host: config.host })
watcher.start(config.watchIntervalMin)
const stopDeletions = deletions.start((message) => app.log.error(message))

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    watcher.stop()
    stopDeletions()
    void app.close().then(() => process.exit(0))
  })
}

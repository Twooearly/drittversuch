import { mkdir } from 'node:fs/promises'
import { buildApp } from './app.ts'
import { loadConfig } from './config.ts'
import { fetchGrades } from './nak.ts'
import { Push } from './push.ts'
import { Watcher } from './watcher.ts'

const config = loadConfig()
await mkdir(config.dataDir, { recursive: true, mode: 0o700 })

const push = new Push(config.dataDir, config.vapidSubject)
await push.init()

const app = await buildApp(config, push)

const watcher = new Watcher({
  dataDir: config.dataDir,
  accounts: config.accounts,
  fetch: (account, sessionDir) => fetchGrades(config.nakBin, account, sessionDir),
  notify: (payload) => push.notify(payload),
  log: (message) => app.log.info(message),
})

await app.listen({ port: config.port, host: config.host })
watcher.start(config.watchIntervalMin)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    watcher.stop()
    void app.close().then(() => process.exit(0))
  })
}

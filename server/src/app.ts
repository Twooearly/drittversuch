import { timingSafeEqual } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import rateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyError, type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify'
import { type Config, isValidLogin, normalizeLogin } from './config.ts'
import { NakError, type NakModule, fetchGrades, fetchPlan, fetchZenturie } from './nak.ts'
import type { Push } from './push.ts'
import { COUNT_GROUP, COUNT_TOKEN, Counts } from './counts.ts'
import { Members } from './members.ts'
import { Releases } from './releases.ts'
import { Deletions } from './deletion.ts'
import { SECURITY_HEADERS, Throttle, ipKey, isPushEndpoint, maskIds, maskUrl, trustHops } from './security.ts'
import { MAX_DATA, VAULT_ID, Vaults } from './vault.ts'

function same(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null)

export interface AppDeps {
  vaults?: Vaults
  deletions?: Deletions
  releases?: Releases
  members?: Members
  counts?: Counts
  watcherHealthy?: () => boolean
}

export async function buildApp(config: Config, push: Push, deps: AppDeps = {}): Promise<FastifyInstance> {
  const vaults = deps.vaults ?? new Vaults(config.dataDir)
  const deletions = deps.deletions ?? new Deletions(config.dataDir, vaults)
  if (!deps.deletions) await deletions.init()
  const releases = deps.releases ?? new Releases(config.dataDir)
  if (!deps.releases) await releases.init()
  const members = deps.members ?? new Members(config.dataDir)
  if (!deps.members) await members.init()
  const counts = deps.counts ?? new Counts(config.dataDir)
  if (!deps.counts) await counts.init()

  const app = Fastify({
    trustProxy: trustHops(config.trustProxy),
    bodyLimit: 64 * 1024,
    // Protokolliert werden nur Methode, Pfad und Status – nie Inhalte oder Header
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      serializers: {
        req: (req) => ({ method: req.method, url: maskUrl(req.url) }),
        res: (res) => ({ status: res.statusCode }),
      },
    },
  })

  app.addHook('onRequest', async (_req, reply) => {
    reply.headers(SECURITY_HEADERS)
  })

  await app.register(rateLimit, { global: true, max: 600, timeWindow: '1 minute' })

  // Nach außen nur eine Kennung: Fehlertexte können Dateipfade oder Teile der Anfrage enthalten
  app.setErrorHandler((err: FastifyError, req, reply) => {
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500
    if (status === 500) req.log.error({ code: err.code, reason: maskIds(String(err.message)) }, 'Interner Fehler')
    return reply.code(status).send({ error: status === 429 ? 'rate' : status === 500 ? 'server' : 'input' })
  })
  // Der eingebaute Handler protokolliert die volle Adresse
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'not-found' }))

  // Falsche Codes zählen über alle Routen zusammen; danach ist die Adresse auch mit richtigem Code gesperrt, sonst ließe sich weiterraten
  const wrongCodes = new Throttle(30, 15 * 60_000)
  // Fehlgeschlagene CIS-Logins je Konto, egal von welcher Adresse
  const failedLogins = new Throttle(5, 15 * 60_000)
  const newVaults = new Throttle(60, 60 * 60_000)

  const invited = async (req: FastifyRequest, reply: FastifyReply) => {
    const ip = ipKey(req.ip)
    if (wrongCodes.blocked(ip)) return reply.code(429).send({ error: 'rate' })
    const code = req.headers['x-drittversuch-code']
    if (typeof code !== 'string' || !same(code, config.inviteCode)) {
      wrongCodes.take(ip)
      return reply.code(403).send({ error: 'code' })
    }
  }

  app.get('/api/config', async () => ({ vapidPublicKey: push.publicKey }))

  app.post('/api/code', { preHandler: invited, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (_req, reply) => reply.code(204).send())

  // Relay: Login rein, Noten raus. Der Sitzungsordner lebt nur für diesen einen Abruf.
  // Großzügig je Adresse: im Hochschul-WLAN teilen sich alle eine. Gegen Raten hilft die Grenze je Konto.
  app.post('/api/grades', { preHandler: invited, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    const user = normalizeLogin(text(body.user, 100) ?? '')
    const pass = text(body.pass, 300)
    if (!isValidLogin(user) || !pass) return reply.code(400).send({ error: 'input' })
    // Vorab zählen, damit auch gleichzeitige Versuche erfasst sind; zurück gibt es ihn bei allem außer einem abgelehnten Login
    if (!failedLogins.take(user)) return reply.code(429).send({ error: 'rate' })
    await mkdir(config.relayDir, { recursive: true, mode: 0o700 })
    const dir = await mkdtemp(path.join(config.relayDir, 's-'))
    // Erst aufräumen, dann antworten: reply.send() im catch würde sonst vor dem Löschen rausgehen
    const result = await fetchGrades(config.nakBin, { user, pass }, dir)
      .then(async (modules): Promise<{ modules: NakModule[]; plan?: Record<string, number> } | { error: 'zenturie' }> => {
        // Zenturie nur beim ersten Login eines Accounts prüfen, in derselben CIS-Sitzung
        if (config.zenturie && !members.has(user)) {
          const zenturie = await fetchZenturie(config.nakBin, { user, pass }, dir)
          if (zenturie.toLowerCase() !== config.zenturie.toLowerCase()) return { error: 'zenturie' as const }
          await members.add(user)
        }
        // Studienplan fürs Sammelheft nur auf Wunsch (ändert sich kaum); fehlt er, kommen die Noten trotzdem
        if (body.plan !== true) return { modules }
        const plan = await fetchPlan(config.nakBin, { user, pass }, dir).catch(() => undefined)
        return { modules, plan }
      })
      .catch((e: unknown) => ({ error: e instanceof NakError && e.kind === 'login' ? ('login' as const) : e instanceof NakError && e.kind === 'busy' ? ('busy' as const) : ('cis' as const) }))
    if (!('error' in result) || result.error !== 'login') failedLogins.refund(user)
    await rm(dir, { recursive: true, force: true })
    if ('error' in result) return reply.code({ login: 401, zenturie: 403, busy: 503, cis: 502 }[result.error]).send(result)
    // Neue Noten aus diesem Login an alle anderen mit dem Modul melden; die Antwort wartet nicht darauf
    const own = text(body.endpoint, 2000) ?? undefined
    void releases
      .fromLogin(result.modules)
      .then((fresh) => Promise.all(fresh.map((m) => push.notify({ type: 'new-ticket', module_nr: m.module_nr, title: m.title }, false, own))))
      .then((sent) => sent.length && req.log.info(`Neue Note über einen Login: ${sent.reduce((a, b) => a + b, 0)} Benachrichtigung(en) verschickt.`))
      .catch((e: Error) => req.log.error(`Meldung über einen Login fehlgeschlagen (${e.name})`))
    reply.header('cache-control', 'no-store')
    // Erst nach erfolgreichem CIS-Login: so kann sich niemand als Testnutzer ausgeben
    return { ...result, tester: config.testUsers.has(user) }
  })

  app.post('/api/subscribe', { preHandler: invited, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = (req.body ?? {}) as { subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }; modules?: unknown }
    const endpoint = text(body.subscription?.endpoint, 2000)
    const p256dh = text(body.subscription?.keys?.p256dh, 200)
    const auth = text(body.subscription?.keys?.auth, 200)
    if (!endpoint || !p256dh || !auth || !isPushEndpoint(endpoint)) return reply.code(400).send({ error: 'input' })
    const modules = Array.isArray(body.modules) ? body.modules.filter((m): m is string => typeof m === 'string' && m.length <= 40).slice(0, 300) : []
    if (!(await push.add({ endpoint, keys: { p256dh, auth } }, modules))) return reply.code(503).send({ error: 'full' })
    return reply.code(204).send()
  })

  app.delete('/api/subscribe', { preHandler: invited, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const endpoint = text((req.body as { endpoint?: unknown } | undefined)?.endpoint, 2000)
    if (endpoint) await push.remove(endpoint)
    return reply.code(204).send()
  })

  // Geräte-Sync: nur Chiffretext unter einer ID, die das Gerät aus dem Login ableitet
  const vaultId = (req: FastifyRequest): string | null => {
    const id = (req.params as { id?: string }).id ?? ''
    return VAULT_ID.test(id) ? id : null
  }

  app.get('/api/vault/:id', { preHandler: invited, config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async (req, reply) => {
    const id = vaultId(req)
    if (!id) return reply.code(400).send({ error: 'input' })
    reply.header('cache-control', 'no-store')
    // Bei einer Anmeldung schickt das Gerät ?login=1. Die ID kennt nur, wer den CIS-Login kennt.
    const login = (req.query as { login?: string }).login === '1'
    if (deletions.isGone(id)) {
      // Gelöscht: ein altes Gerät meldet sich ab, eine neue Anmeldung fängt von vorn an
      if (!login) return reply.code(410).send({ error: 'gone' })
      await deletions.revive(id)
      return reply.code(404).send({ error: 'none' })
    }
    let cancelled = false
    if (deletions.isPending(id)) {
      // Löschung beantragt: angemeldete Geräte werden abgemeldet; wer sich neu anmeldet, bricht den Antrag ab
      if (!login) return reply.code(410).send({ error: 'pending' })
      cancelled = await deletions.cancel(id)
    }
    const entry = await vaults.get(id)
    if (!entry) return reply.code(404).send({ error: 'none' })
    return { rev: entry.rev, data: entry.data, ...(cancelled ? { cancelledDeletion: true } : {}) }
  })

  app.put(
    '/api/vault/:id',
    { preHandler: invited, bodyLimit: MAX_DATA + 4096, config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const id = vaultId(req)
      const body = (req.body ?? {}) as { data?: unknown; rev?: unknown }
      const data = text(body.data, MAX_DATA)
      const rev = typeof body.rev === 'number' && Number.isInteger(body.rev) && body.rev >= 0 ? body.rev : null
      if (!id || !data || rev === null || !/^[A-Za-z0-9+/]+=*$/.test(data)) return reply.code(400).send({ error: 'input' })
      if (deletions.isGone(id)) {
        // Nur eine frische Anmeldung (rev 0) darf neu anfangen; ein altes Gerät darf den gelöschten Stand nicht zurückbringen
        if (rev !== 0) return reply.code(410).send({ error: 'gone' })
        await deletions.revive(id)
      }
      // Abgemeldete Geräte dürfen bis zur Löschung nichts mehr schreiben
      if (deletions.isPending(id)) return reply.code(410).send({ error: 'pending' })
      if (rev === 0 && !(await vaults.has(id)) && !newVaults.take(ipKey(req.ip))) return reply.code(429).send({ error: 'rate' })
      const result = await vaults.put(id, data, rev)
      if (result.ok) return { rev: result.rev }
      if ('full' in result) return reply.code(503).send({ error: 'full' })
      return reply.code(409).send(result.current ? { rev: result.current.rev, data: result.current.data } : { rev: 0 })
    },
  )

  app.delete('/api/vault/:id', { preHandler: invited, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const id = vaultId(req)
    if (!id) return reply.code(400).send({ error: 'input' })
    await vaults.remove(id)
    return reply.code(204).send()
  })

  // Löschantrag: meldet sofort alle Geräte ab, gelöscht wird nach 30 Tagen; erneutes Anmelden bricht ab
  app.post('/api/deletion', { preHandler: invited, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = (req.body ?? {}) as { vaultId?: unknown }
    if (typeof body.vaultId !== 'string' || !VAULT_ID.test(body.vaultId)) return reply.code(400).send({ error: 'input' })
    const request = await deletions.request(body.vaultId)
    if (!request) return reply.code(503).send({ error: 'full' })
    return { dueAt: request.dueAt }
  })

  // Zenturie-Zähler: wer ein Los zu einem Prüfungstermin hat und wer es schon geöffnet hat – anonym, ohne Noten
  app.post('/api/zenturie', { preHandler: invited, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = (req.body ?? {}) as { group?: unknown; token?: unknown; opened?: unknown }
    const group = text(body.group, 64)
    const token = text(body.token, 64)
    if (!group || !token || !COUNT_GROUP.test(group) || !COUNT_TOKEN.test(token)) return reply.code(400).send({ error: 'input' })
    const result = await counts.mark(group, token, body.opened === true)
    if (!result) return reply.code(503).send({ error: 'full' })
    reply.header('cache-control', 'no-store')
    return result
  })

  // Selbsttest aus den Einstellungen: nur an das eigene Gerät
  app.post('/api/push/test', { preHandler: invited, config: { rateLimit: { max: 3, timeWindow: '1 minute' } } }, async (req, reply) => {
    const endpoint = text((req.body as { endpoint?: unknown } | undefined)?.endpoint, 2000)
    if (!endpoint) return reply.code(400).send({ error: 'input' })
    const result = await push.test(endpoint)
    if (result === 'sent') return reply.code(204).send()
    return reply.code(result === 'unknown' ? 404 : 502).send({ error: result })
  })

  // Zum Ausprobieren: Benachrichtigung an alle Geräte (nur mit ADMIN_TOKEN)
  app.post('/api/admin/test-push', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req, reply) => {
    const token = String(req.headers.authorization ?? '').replace(/^Bearer /, '')
    if (!config.adminToken || !same(token, config.adminToken)) return reply.code(403).send({ error: 'admin' })
    const body = (req.body ?? {}) as { module_nr?: unknown; title?: unknown }
    const sent = await push.notify(
      { type: 'new-ticket', module_nr: text(body.module_nr, 40) ?? 'TEST', title: text(body.title, 200) ?? 'Testmodul' },
      body.module_nr === undefined,
    )
    return { sent, subscriptions: push.count }
  })

  app.get('/api/health', async () => ({ ok: true }))
  // Für einen Uptime-Monitor: 503, wenn der Watcher keine Noten mehr abrufen kann
  app.get('/api/health/watcher', async (_req, reply) => {
    const ok = deps.watcherHealthy?.() ?? true
    return reply.code(ok ? 200 : 503).send({ ok })
  })

  if (existsSync(config.webDir)) {
    await app.register(fastifyStatic, {
      root: config.webDir,
      setHeaders(res, file) {
        // Gehashte Dateien dürfen ewig im Cache liegen, alles andere wird jedes Mal geprüft
        res.header('cache-control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache')
      },
    })
  }

  return app
}

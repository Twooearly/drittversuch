import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Writable } from 'node:stream'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { type AppDeps, buildApp } from '../src/app.ts'
import type { Config } from '../src/config.ts'
import { Lane } from '../src/nak.ts'
import { Push } from '../src/push.ts'
import { Throttle, ipKey, isPushEndpoint, maskIds, maskUrl, trustHops } from '../src/security.ts'
import { readJson, writeJson } from '../src/store.ts'
import { Vaults } from '../src/vault.ts'
import { Watcher } from '../src/watcher.ts'

const tmp = () => mkdtemp(path.join(os.tmpdir(), 'drittversuch-sec-'))
const headers = { 'x-drittversuch-code': 'geheim' }

async function setup(hops = 1, deps: AppDeps = {}) {
  process.env.LOG_LEVEL = 'silent'
  const dataDir = await tmp()
  const push = new Push(dataDir, 'mailto:test@example.org', async () => {})
  await push.init()
  const config: Config = {
    port: 0, host: '127.0.0.1', dataDir, relayDir: path.join(dataDir, 'relay'), webDir: path.join(dataDir, 'none'),
    nakBin: fileURLToPath(new URL('../dev/fake-nak.mjs', import.meta.url)), inviteCode: 'geheim', adminToken: 'admin',
    watchIntervalMin: 15, accounts: [], testUsers: new Set(), vapidSubject: 'mailto:test@example.org', trustProxy: hops, zenturie: '',
  }
  return { app: await buildApp(config, push, deps), dataDir }
}

test('Falsche Codes: Sperre über alle Routen, auch für den richtigen Code, aber nur für diese Adresse', async () => {
  const { app } = await setup()
  const from = (ip: string) => ({ 'x-forwarded-for': ip })
  for (let i = 0; i < 30; i++) {
    const method = i % 2 ? 'GET' : 'DELETE'
    const url = i % 2 ? `/api/vault/${'a'.repeat(64)}` : '/api/subscribe'
    assert.equal((await app.inject({ method, url, headers: { 'x-drittversuch-code': `x${i}`, ...from('1.1.1.1') } })).statusCode, 403)
  }
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/subscribe', headers: { ...headers, ...from('1.1.1.1') } })).statusCode, 429)
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/subscribe', headers: { ...headers, ...from('2.2.2.2') } })).statusCode, 204)
  await app.close()
})

test('Gefälschtes X-Forwarded-For umgeht kein Limit', async () => {
  const { app } = await setup()
  const codes: number[] = []
  for (let i = 0; i < 12; i++) {
    codes.push((await app.inject({ method: 'POST', url: '/api/code', headers: { ...headers, 'x-forwarded-for': `9.9.9.${i}, 1.1.1.1` } })).statusCode)
  }
  assert.deepEqual(codes.slice(10), [429, 429])
  const trust = trustHops(1)
  assert.equal(trust('172.18.0.1', 0), true)
  assert.equal(trust('::ffff:172.18.0.1', 0), true)
  assert.equal(trust('8.8.8.8', 0), false)
  assert.equal(trust('172.18.0.1', 1), false)
  assert.equal(trustHops(0)('127.0.0.1', 0), false)
  await app.close()
})

test('Admin-Test-Push ist begrenzt', async () => {
  const { app } = await setup()
  const codes: number[] = []
  for (let i = 0; i < 6; i++) codes.push((await app.inject({ method: 'POST', url: '/api/admin/test-push', headers: { authorization: 'Bearer x' } })).statusCode)
  assert.deepEqual(codes, [403, 403, 403, 403, 403, 429])
  await app.close()
})

test('CIS-Login: fünf Fehlversuche je Konto über alle Adressen, auch gleichzeitig und in anderer Schreibweise', async () => {
  const { app } = await setup()
  const login = (user: string, pass: string, i: number) =>
    app.inject({ method: 'POST', url: '/api/grades', headers: { ...headers, 'x-forwarded-for': `8.8.8.${i}` }, payload: { user, pass } })
  const res = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((i) => login(i % 2 ? '12345' : ' 12345@NORDAKADEMIE.de', 'falsch', i)))
  assert.deepEqual(res.map((r) => r.statusCode).sort(), [401, 401, 401, 401, 401, 429, 429, 429])
  assert.equal((await login('12345', 'p', 20)).statusCode, 429)
  assert.equal((await login('54321', 'p', 21)).statusCode, 200)
  // Ausfälle und Erfolge zählen nicht als Fehlversuch
  for (let i = 0; i < 6; i++) assert.equal((await login('777', i % 2 ? 'kaputt' : 'p', 30 + i)).statusCode, i % 2 ? 502 : 200)
  assert.equal((await login('evil@example.org', 'p', 40)).statusCode, 400)
  await app.close()
})

test('Push-Adressen: nur echte Push-Dienste', async () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-by3p.notify.windows.com/w/?token=x'])
    assert.ok(isPushEndpoint(ok), ok)
  for (const bad of ['https://127.0.0.1:8799/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://fcm.googleapis.com.evil.de/x', 'https://evilpush.apple.com/x', 'https://a@fcm.googleapis.com/x', 'https://[::1]/x', 'https://notify.windows.com.evil.de/', 'x'])
    assert.ok(!isPushEndpoint(bad), bad)
  const { app, dataDir } = await setup()
  const res = await app.inject({ method: 'POST', url: '/api/subscribe', headers, payload: { subscription: { endpoint: 'https://127.0.0.1/x', keys: { p256dh: 'p', auth: 'a' } } } })
  assert.equal(res.statusCode, 400)
  // Alte, unzulässige Einträge werden nicht mehr angesprochen
  await writeFile(path.join(dataDir, 'subscriptions.json'), JSON.stringify([{ endpoint: 'https://10.0.0.1/x', keys: { p256dh: 'p', auth: 'a' }, modules: [], createdAt: '' }]))
  const push = new Push(dataDir, 'mailto:test@example.org', async () => {})
  await push.init()
  assert.equal(push.count, 0)
  await app.close()
})

test('Ein hängender Push-Dienst hält den Watcher nicht an', async () => {
  const dataDir = await tmp()
  const push = new Push(dataDir, 'mailto:test@example.org', () => new Promise(() => {}), 50)
  await push.init()
  await push.add({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'p', auth: 'a' } }, ['I1'])
  let grade = ''
  const watcher = new Watcher({
    dataDir, accounts: [{ id: 'o', user: 'u', pass: 'p' }], log: () => {}, notify: (p) => push.notify(p),
    fetch: async () => [{ module_nr: 'I1', title: 't', grade, status: '' }],
  })
  await watcher.tick()
  grade = '1,0'
  assert.deepEqual(await watcher.tick(), ['I1'])
})

test('Eine kaputte seen.json beendet den Server nicht', async () => {
  const dataDir = await tmp()
  await writeFile(path.join(dataDir, 'seen.json'), '{kaputt')
  const logs: string[] = []
  const watcher = new Watcher({ dataDir, accounts: [{ id: 'o', user: 'u', pass: 'p' }], log: (m) => void logs.push(m), notify: async () => 0, fetch: async () => [] })
  watcher.start(1)
  for (let i = 0; i < 100 && !logs.length; i++) await new Promise((r) => setTimeout(r, 10))
  watcher.stop()
  assert.match(logs[0], /fehlgeschlagen/)
})

test('Schreiben: gleichzeitig ohne Fehler, der letzte Stand gewinnt, kaputte Dateien gelten nicht als leer', async () => {
  const dir = await tmp()
  const file = path.join(dir, 'x.json')
  await Promise.all([...Array(60).keys()].map((n) => writeJson(file, { n })))
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { n: 59 })
  assert.deepEqual(await readdir(dir), ['x.json'])
  assert.equal(await readJson(path.join(dir, 'fehlt.json'), 'leer'), 'leer')
  await writeFile(file, '{kaputt')
  await assert.rejects(readJson(file, null))
})

test('Ablagen: Anzahl und Gesamtgröße sind begrenzt, auch gleichzeitig und nach einem Neustart', async () => {
  const dir = await tmp()
  const id = (n: number) => String(n).padStart(64, '0')
  const vaults = new Vaults(dir, { count: 3, total: 1000 })
  const res = await Promise.all([1, 2, 3, 4, 5].map((n) => vaults.put(id(n), 'QUJD', 0)))
  assert.equal(res.filter((r) => r.ok).length, 3)
  assert.ok(res.some((r) => 'full' in r))
  const again = new Vaults(dir, { count: 3, total: 1000 })
  assert.deepEqual(await again.put(id(9), 'QUJD', 0), { ok: false, full: true })
  const kept = (await readdir(path.join(dir, 'vaults')))[0].slice(0, 64)
  assert.deepEqual(await again.put(kept, 'A'.repeat(2000), 1), { ok: false, full: true })
  assert.deepEqual(await again.put(kept, 'QUJE', 1), { ok: true, rev: 2 })
  await again.remove(kept)
  assert.equal((await again.put(id(9), 'QUJD', 0)).ok, true)
})

test('Warteschlange: begrenzt, hält die Parallelität ein und läuft danach weiter', async () => {
  const lane = new Lane(2, 2)
  let active = 0
  let peak = 0
  const job = async () => {
    peak = Math.max(peak, ++active)
    await new Promise((r) => setTimeout(r, 10))
    active--
  }
  const res = await Promise.allSettled([1, 2, 3, 4, 5].map(() => lane.run(job)))
  assert.deepEqual(res.map((r) => r.status), ['fulfilled', 'fulfilled', 'fulfilled', 'fulfilled', 'rejected'])
  await lane.run(job)
  assert.equal(peak, 2)
})

test('Throttle und IP-Schlüssel', () => {
  const t = new Throttle(2, 1000, 3)
  assert.deepEqual([t.take('a', 0), t.take('a', 1), t.take('a', 2)], [true, true, false])
  assert.equal(t.take('a', 1001), true)
  for (let i = 0; i < 50; i++) t.take(`k${i}`, 0)
  assert.ok((t as unknown as { entries: Map<string, unknown> }).entries.size <= 3)
  assert.equal(ipKey('2001:db8::1'), ipKey('2001:db8:0:0:ffff::2'))
  assert.notEqual(ipKey('2001:db8::1'), ipKey('2001:db8:0:1::1'))
  assert.equal(ipKey('::ffff:1.2.3.4'), '1.2.3.4')
})

test('Header, Fehler und Protokoll verraten nichts', async () => {
  const { app, dataDir } = await setup()
  const id = 'c'.repeat(64)
  const health = await app.inject({ method: 'GET', url: '/api/health' })
  for (const h of ['content-security-policy', 'strict-transport-security', 'x-content-type-options', 'x-frame-options', 'referrer-policy']) assert.ok(health.headers[h], h)
  // Ablage unlesbar: 500 ohne Pfad
  await app.inject({ method: 'PUT', url: `/api/vault/${id}`, headers, payload: { data: 'QUJD', rev: 0 } })
  await writeFile(path.join(dataDir, 'vaults', `${id}.json`), '{kaputt')
  const broken = await app.inject({ method: 'GET', url: `/api/vault/${id}`, headers })
  assert.equal(broken.statusCode, 500)
  assert.deepEqual(broken.json(), { error: 'server' })
  const bad = await app.inject({ method: 'POST', url: '/api/grades', headers: { ...headers, 'content-type': 'application/json' }, payload: '{"pass":"geheimespasswort' })
  assert.equal(bad.statusCode, 400)
  assert.ok(!bad.body.includes('geheimespasswort'))
  await app.close()

  for (const url of [`/api/vault/${id}?login=1`, `/api/%76ault/${id}`, `/api/vault/${'%63'.repeat(64)}`, '/?code=geheim', `/api/vault/${id}/x`])
    assert.ok(!/c{32}|(%63){32}|geheim/.test(maskUrl(url)), maskUrl(url))
  assert.ok(!maskIds(`ENOENT /data/vaults/${id}.json`).includes('ccc'))
})

test('Echtes Protokoll enthält weder Ablage-ID noch Code', async () => {
  const lines: string[] = []
  const { spawn } = await import('node:child_process')
  const dataDir = await tmp()
  const port = 20_000 + Math.floor(Math.random() * 20_000)
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/index.ts', import.meta.url))], {
    env: { PATH: process.env.PATH, DATA_DIR: dataDir, RELAY_DIR: path.join(dataDir, 'r'), PORT: String(port), INVITE_CODE: 'geheim', VAPID_SUBJECT: 'mailto:a@test.de' },
  })
  child.stdout.pipe(new Writable({ write: (c, _e, cb) => (lines.push(String(c)), cb()) }))
  try {
    const base = `http://127.0.0.1:${port}`
    for (let i = 0; i < 100; i++) {
      if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) break
      await new Promise((r) => setTimeout(r, 50))
    }
    const id = 'd'.repeat(64)
    for (const p of [`/api/vault/${id}?login=1`, `/api/%76ault/${id}`, `/api/vault/${id}/x`, `/api/vaultx/${id}?code=geheim`, `/api/vault/${id}%zz`, `/%zz/${id}`]) await (await fetch(base + p, { headers })).text()
    const log = lines.join('')
    assert.match(log, /vault/)
    assert.ok(!/d{32}|geheim/.test(log), log)
  } finally {
    child.kill()
  }
})

test('Watcher-Health: schlägt Abruf über vier Takte fehl, meldet der Endpoint 503', async () => {
  const dataDir = await tmp()
  let fail = false
  const watcher = new Watcher({
    dataDir, accounts: [{ id: 'o', user: 'u', pass: 'p' }], log: () => {}, notify: async () => 0,
    fetch: async () => { if (fail) throw new Error('login'); return [] },
  })
  await watcher.tick()
  assert.ok(watcher.healthy(Date.now() + 59 * 60_000))
  fail = true
  await watcher.tick()
  assert.ok(!watcher.healthy(Date.now() + 61 * 60_000))
  fail = false
  await watcher.tick()
  assert.ok(watcher.healthy(Date.now() + 59 * 60_000))
  const { app } = await setup(1, { watcherHealthy: () => false })
  assert.equal((await app.inject({ method: 'GET', url: '/api/health/watcher' })).statusCode, 503)
})

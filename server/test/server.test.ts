import assert from 'node:assert/strict'
import { chmod, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildApp } from '../src/app.ts'
import { type Config, parseTestUsers } from '../src/config.ts'
import type { NakModule } from '../src/nak.ts'
import { DELETION_DAYS, Deletions } from '../src/deletion.ts'
import { Push, type PushPayload, type Subscription } from '../src/push.ts'
import { Releases } from '../src/releases.ts'
import { Vaults } from '../src/vault.ts'
import { Watcher } from '../src/watcher.ts'

const fakeNak = fileURLToPath(new URL('../dev/fake-nak.mjs', import.meta.url))
const tmp = () => mkdtemp(path.join(os.tmpdir(), 'drittversuch-test-'))
const mod = (nr: string, grade: string, over: Partial<NakModule> = {}): NakModule => ({
  module_nr: nr, title: `Modul ${nr}`, grade, grade_value: grade ? Number(grade.replace(',', '.')) : null, attempt: 1, status: grade ? 'bestanden' : 'offen', ...over,
})

async function setup(over: Partial<Config> = {}) {
  const dataDir = await tmp()
  const sent: { sub: Subscription; payload: PushPayload }[] = []
  const push = new Push(dataDir, 'mailto:test@example.org', async (sub, payload) => {
    if (sub.endpoint.includes('gone')) throw Object.assign(new Error('gone'), { statusCode: 410 })
    sent.push({ sub, payload: JSON.parse(payload) })
  })
  await push.init()
  const config: Config = {
    port: 0, host: '127.0.0.1', dataDir, relayDir: path.join(dataDir, 'relay'), webDir: path.join(dataDir, 'none'), nakBin: fakeNak, inviteCode: 'geheim', adminToken: 'admin',
    watchIntervalMin: 15, accounts: [], testUsers: parseTestUsers('222', '111@nordakademie.de'), vapidSubject: 'mailto:test@example.org', trustProxy: 1, zenturie: '', ...over,
  }
  process.env.LOG_LEVEL = 'silent'
  const vaults = new Vaults(dataDir)
  const deletions = new Deletions(dataDir, vaults)
  await deletions.init()
  const app = await buildApp(config, push, { vaults, deletions })
  return { app, push, sent, dataDir, config, deletions }
}

const sub = (name: string) => ({ endpoint: `https://fcm.googleapis.com/${name}`, keys: { p256dh: 'p', auth: 'a' } })

test('Relay: liefert Noten, verlangt den Code und räumt den Sitzungsordner auf', async () => {
  const { app, config } = await setup()

  const denied = await app.inject({ method: 'POST', url: '/api/grades', payload: { user: '333', pass: 'p' } })
  assert.equal(denied.statusCode, 403)

  const ok = await app.inject({ method: 'POST', url: '/api/grades', headers: { 'x-drittversuch-code': 'geheim' }, payload: { user: '333', pass: 'p' } })
  assert.equal(ok.statusCode, 200)
  const { modules } = ok.json() as { modules: NakModule[] }
  assert.equal(modules.length, 4)
  const allowed = ['attempt', 'credits', 'entry_date', 'grade', 'grade_value', 'module_nr', 'status', 'title']
  for (const m of modules) assert.ok(Object.keys(m).every((k) => allowed.includes(k)))
  assert.ok(!ok.body.includes('Erika'), 'der Name aus der Übersicht verlässt den Server nicht')

  assert.equal(ok.json().plan, undefined, 'Studienplan nur auf Wunsch')
  const withPlan = await app.inject({ method: 'POST', url: '/api/grades', headers: { 'x-drittversuch-code': 'geheim' }, payload: { user: '333', pass: 'p', plan: true } })
  assert.deepEqual(withPlan.json().plan, { I101: 1, I102: 1, I151: 2 })

  const wrong = await app.inject({ method: 'POST', url: '/api/grades', headers: { 'x-drittversuch-code': 'geheim' }, payload: { user: '333', pass: 'falsch' } })
  assert.equal(wrong.statusCode, 401)
  const down = await app.inject({ method: 'POST', url: '/api/grades', headers: { 'x-drittversuch-code': 'geheim' }, payload: { user: '333', pass: 'kaputt' } })
  assert.equal(down.statusCode, 502)

  assert.deepEqual(await readdir(config.relayDir), [], 'kein Sitzungsordner bleibt liegen')
  await app.close()
})

test('Testnutzer: nur Betreiber und TEST_USERS, und nur mit gültigem Login', async () => {
  const { app } = await setup()
  const login = (user: string, pass = 'p') => app.inject({ method: 'POST', url: '/api/grades', headers: { 'x-drittversuch-code': 'geheim' }, payload: { user, pass } })
  assert.equal((await login('111@nordakademie.de')).json().tester, true)
  assert.equal((await login('222@nordakademie.de')).json().tester, true)
  assert.equal((await login('333@nordakademie.de')).json().tester, false)
  const wrong = await login('111@nordakademie.de', 'falsch')
  assert.equal(wrong.statusCode, 401)
  assert.equal(wrong.json().tester, undefined)
  // Ohne Einträge gibt es keine Testnutzer, auch nicht über leere Listenplätze
  assert.equal(parseTestUsers(' , ', undefined).size, 0)
  await app.close()
})

test('Push: nur Geräte mit dem Modul, abgelaufene Adressen fliegen raus', async () => {
  const { app, push, sent, dataDir } = await setup()
  const headers = { 'x-drittversuch-code': 'geheim' }
  for (const [name, modules] of [['a', ['I151', 'I152']], ['b', ['I152']], ['gone', ['I151']]] as const) {
    const res = await app.inject({ method: 'POST', url: '/api/subscribe', headers, payload: { subscription: sub(name), modules } })
    assert.equal(res.statusCode, 204)
  }
  assert.equal(push.count, 3)

  const n = await push.notify({ type: 'new-ticket', module_nr: 'I151', title: 'Rechnernetze' })
  assert.equal(n, 1)
  assert.equal(sent[0].sub.endpoint, 'https://fcm.googleapis.com/a')
  assert.deepEqual(sent[0].payload, { type: 'new-ticket', module_nr: 'I151', title: 'Rechnernetze' })
  assert.equal(push.count, 2)

  const stored = await readFile(path.join(dataDir, 'subscriptions.json'), 'utf8')
  assert.ok(!stored.includes('gone'))

  await app.inject({ method: 'DELETE', url: '/api/subscribe', headers, payload: { endpoint: sub('b').endpoint } })
  assert.equal(push.count, 1)

  // Selbsttest: nur an das eigene Gerät, unbekannte Adressen bekommen 404
  sent.length = 0
  const self = await app.inject({ method: 'POST', url: '/api/push/test', headers, payload: { endpoint: sub('a').endpoint } })
  assert.equal(self.statusCode, 204)
  assert.deepEqual(sent.map((s) => [s.sub.endpoint, s.payload]), [['https://fcm.googleapis.com/a', { type: 'test' }]])
  const unknown = await app.inject({ method: 'POST', url: '/api/push/test', headers, payload: { endpoint: 'https://fcm.googleapis.com/x' } })
  assert.equal(unknown.statusCode, 404)
  const noCode = await app.inject({ method: 'POST', url: '/api/push/test', payload: { endpoint: sub('a').endpoint } })
  assert.equal(noCode.statusCode, 403)

  const admin = await app.inject({ method: 'POST', url: '/api/admin/test-push', headers: { authorization: 'Bearer admin' }, payload: {} })
  assert.equal((admin.json() as { sent: number }).sent, 1)
  const noAdmin = await app.inject({ method: 'POST', url: '/api/admin/test-push', payload: {} })
  assert.equal(noAdmin.statusCode, 403)
  await app.close()
})

test('Watcher: erster Lauf ist still, danach meldet er neue und geänderte Noten genau einmal', async () => {
  const dataDir = await tmp()
  let modules = [mod('I101', '1,7'), mod('I151', '')]
  const announced: PushPayload[] = []
  const watcher = new Watcher({
    dataDir,
    accounts: [{ id: 'owner', user: 'u', pass: 'p' }],
    fetch: async () => modules,
    notify: async (p) => (announced.push(p), 1),
    log: () => {},
  })

  assert.deepEqual(await watcher.tick(), [])
  assert.deepEqual(await watcher.tick(), [])

  modules = [mod('I101', '1,7'), mod('I151', '2,3')]
  assert.deepEqual(await watcher.tick(), ['I151'])
  assert.deepEqual(await watcher.tick(), [])
  assert.deepEqual(announced[0], { type: 'new-ticket', module_nr: 'I151', title: 'Modul I151' })

  // geänderte Note zählt als neu; ein Wiederholungsversuch betrifft nur Einzelne und wird nicht gemeldet
  modules = [mod('I101', '1,3'), mod('I151', '2,3', { attempt: 2 })]
  assert.deepEqual(await watcher.tick(), ['I101'])

  // Auf der Platte liegen nur Hashes
  const seen = await readFile(path.join(dataDir, 'seen.json'), 'utf8')
  assert.ok(!/1,3|2,3|1\.3|2\.3|Modul/.test(seen))
})

test('Watcher: Versuche getrennt, leere Ausgangslage, alte Einträge und fehlgeschlagenes Speichern', async () => {
  const dataDir = await tmp()
  const file = path.join(dataDir, 'seen.json')
  let modules: NakModule[] = []
  let pushes = 0
  const watcher = new Watcher({ dataDir, accounts: [{ id: 'o', user: 'u', pass: 'p' }], fetch: async () => modules, notify: async () => ++pushes, log: () => {} })
  await watcher.tick()
  // Zwei Zeilen für dasselbe Modul; die leere Antwort davor zählt nicht als Ausgangslage
  modules = [mod('I1', '5,0'), mod('I1', '3,0', { attempt: 2 })]
  for (let i = 0; i < 3; i++) assert.deepEqual(await watcher.tick(), [])
  // Ohne attempt steht der Versuch nur im Text
  modules = [mod('I1', '5,0'), mod('I1', '5,0 (2.Versuch)', { grade_value: 5, attempt: undefined })]
  assert.deepEqual(await watcher.tick(), [])
  modules = [mod('I1', '1,0')]
  assert.deepEqual(await watcher.tick(), ['I1'])
  assert.deepEqual(await watcher.tick(), [])

  // Einträge aus der Zeit vor „Modulnummer:Hash“ melden sich nach dem Update nicht neu
  const state = JSON.parse(await readFile(file, 'utf8'))
  const [key, hash] = Object.entries<string>(state.accounts.o)[0]
  state.accounts.o = { [key.split(':')[0]]: hash }
  await writeFile(file, JSON.stringify(state))
  modules = [mod('I1', '5,0')]
  assert.deepEqual(await watcher.tick(), [])

  // Nicht gespeichert heißt nicht gemeldet
  const before = pushes
  modules = [mod('I1', '1,0')]
  await chmod(dataDir, 0o500)
  try {
    await assert.rejects(watcher.tick())
  } finally {
    await chmod(dataDir, 0o700)
  }
  assert.equal(pushes, before)
})

test('nak: nur die echte Ablehnung zählt als falscher Login', async () => {
  const { fetchGrades } = await import('../src/nak.ts')
  const bin = path.join(await tmp(), 'nak')
  for (const [text, kind] of [
    ['CIS login: login failed — wrong credentials?', 'login'],
    ['CIS login: fetch login page: EOF', 'unavailable'],
    ['CIS login: post login: unexpected status 502', 'unavailable'],
  ]) {
    await writeFile(bin, `#!/bin/sh\necho '${text}' >&2\nexit 1\n`)
    await chmod(bin, 0o700)
    await assert.rejects(fetchGrades(bin, { user: 'u', pass: 'p' }, path.dirname(bin)), { kind })
  }
})

test('30 Leute hinter einer Adresse bekommen alle ihre Noten', async () => {
  const { app } = await setup()
  const res = await Promise.all(
    Array.from({ length: 30 }, (_, i) => app.inject({ method: 'POST', url: '/api/grades', headers: { 'x-drittversuch-code': 'geheim' }, payload: { user: String(1000 + i), pass: 'p' } })),
  )
  assert.ok(res.every((r) => r.statusCode === 200))
  await app.close()
})

test('Watcher: ein CIS-Ausfall verschickt nichts und verliert keinen Stand', async () => {
  const dataDir = await tmp()
  let fail = false
  let modules = [mod('I101', '1,7')]
  const announced: string[] = []
  const watcher = new Watcher({
    dataDir,
    accounts: [{ id: 'owner', user: 'u', pass: 'p' }],
    fetch: async () => {
      if (fail) throw new Error('CIS nicht erreichbar')
      return modules
    },
    notify: async (p) => (announced.push(p.module_nr), 1),
    log: () => {},
  })
  await watcher.tick()
  fail = true
  assert.deepEqual(await watcher.tick(), [])
  fail = false
  modules = [mod('I101', '1,7'), mod('I102', '4,0')]
  assert.deepEqual(await watcher.tick(), ['I102'])
  assert.deepEqual(announced, ['I102'])
})

test('Fixture-Wechsel über das echte Binary-Interface löst eine Meldung aus', async () => {
  const dataDir = await tmp()
  const fixture = path.join(dataDir, 'fixture.json')
  const write = (grade: string) =>
    writeFile(fixture, JSON.stringify({ overview: { modules: [{ module_nr: 'I151', title: 'Rechnernetze', grade, grade_value: grade ? 2.0 : null, status: grade ? 'bestanden' : 'offen' }] } }))
  process.env.NAK_FAKE_FIXTURE = fixture
  const { fetchGrades } = await import('../src/nak.ts')
  const announced: string[] = []
  const watcher = new Watcher({
    dataDir,
    accounts: [{ id: 'owner', user: 'u', pass: 'p' }],
    fetch: (account, dir) => fetchGrades(fakeNak, account, dir),
    notify: async (p) => (announced.push(p.title), 1),
    log: () => {},
  })
  await write('')
  await watcher.tick()
  await write('2,0')
  await watcher.tick()
  delete process.env.NAK_FAKE_FIXTURE
  assert.deepEqual(announced, ['Rechnernetze'])
})

test('Login meldet frische Noten an die anderen mit dem Modul: einmal, nicht sich selbst, keine alten, nicht doppelt mit dem Watcher', async () => {
  const { app, sent, dataDir } = await setup()
  const headers = { 'x-drittversuch-code': 'geheim' }
  for (const [name, modules] of [['ich', ['W1', 'W2']], ['du', ['W1', 'W2', 'I101']], ['fremd', ['X9']]] as const)
    await app.inject({ method: 'POST', url: '/api/subscribe', headers, payload: { subscription: sub(name), modules } })
  const day = (offset: number) => new Date(Date.now() - offset * 86_400_000).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
  const fixture = path.join(dataDir, 'login.json')
  process.env.NAK_FAKE_FIXTURE = fixture
  const login = async (modules: Partial<NakModule>[]) => {
    await writeFile(fixture, JSON.stringify({ overview: { modules } }))
    const res = await app.inject({ method: 'POST', url: '/api/grades', headers, payload: { user: '444', pass: 'p', endpoint: sub('ich').endpoint } })
    assert.equal(res.statusCode, 200)
    await new Promise((r) => setTimeout(r, 50))
  }
  try {
    await login([
      { module_nr: 'W1', title: 'Wahl 1', grade: '2,0', attempt: 1, status: 'bestanden', entry_date: day(1) },
      { module_nr: 'W2', title: 'Wahl 2', grade: '1,0', attempt: 1, status: 'bestanden', entry_date: day(30) },
      { module_nr: 'I101', title: 'Ohne Datum', grade: '1,0', attempt: 1, status: 'bestanden' },
      { module_nr: 'W3', title: 'Offen', grade: '', status: 'offen', entry_date: day(0) },
    ])
    assert.deepEqual(sent.map((s) => [s.sub.endpoint, s.payload.module_nr]), [['https://fcm.googleapis.com/du', 'W1']])
    // Zweiter Login mit derselben Note (auch mit anderem Wert) meldet nichts mehr
    await login([{ module_nr: 'W1', title: 'Wahl 1', grade: '3,0', attempt: 1, status: 'bestanden', entry_date: day(0) }])
    assert.equal(sent.length, 1)
  } finally {
    delete process.env.NAK_FAKE_FIXTURE
  }
  await app.close()

  // Watcher und Login teilen sich den Stand
  const releases = new Releases(dataDir)
  await releases.init()
  let modules = [mod('W1', ''), mod('I1', '1,0')]
  const announced: string[] = []
  const watcher = new Watcher({ dataDir, accounts: [{ id: 'o', user: 'u', pass: 'p' }], fetch: async () => modules, notify: async (p) => (announced.push(p.module_nr), 1), log: () => {}, releases })
  await watcher.tick()
  modules = [mod('W1', '2,0'), mod('I1', '1,0')]
  assert.deepEqual(await watcher.tick(), [])
  assert.deepEqual(announced, [])
  // Was der Watcher kennt (auch aus der Ausgangslage), meldet ein Login nicht
  assert.deepEqual(await releases.fromLogin([mod('I1', '2,0', { entry_date: day(0) })]), [])
  // Eine spätere Korrektur derselben Note meldet der Watcher wieder
  modules = [mod('W1', '1,7'), mod('I1', '1,0')]
  assert.deepEqual(await watcher.tick(), ['W1'])
})

test('Veröffentlicht heißt: dieser Prüfungstermin; Anerkennungen und Transfermodule melden nichts und blockieren nichts', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'drittversuch-rel-'))
  const today = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
  const fresh = (nr: string, over: Partial<NakModule> = {}) => mod(nr, 'bestanden', { entry_date: today, ...over })
  // Alter Eintrag vom ersten Termin verschluckt keinen Erstversuch am späteren Termin
  await writeFile(path.join(dataDir, 'released.json'), JSON.stringify({ 'A1|1': 'relay' }))
  const releases = new Releases(dataDir)
  await releases.init()
  assert.deepEqual((await releases.fromLogin([fresh('A1', { exam_date: '01.12.2026' })])).map((m) => m.module_nr), ['A1'])
  // Anerkannt und TM: nicht gemeldet, nicht gemerkt
  assert.deepEqual(await releases.fromLogin([fresh('A2', { recognized: true }), fresh('TM1', { exam_date: '01.12.2026' })]), [])
  // Die echte Klausur in A2 meldet sich danach trotzdem
  assert.deepEqual((await releases.fromLogin([fresh('A2', { exam_date: '01.12.2026' })])).map((m) => m.module_nr), ['A2'])
  // Zweiter Termin im selben Modul, auch mit gleicher Versuchszahl (andere Person): eigene Meldung
  assert.deepEqual((await releases.fromLogin([fresh('A2', { exam_date: '02.12.2026' })])).map((m) => m.module_nr), ['A2'])
  // Derselbe Termin bei jemand anderem (anderer Versuch): nicht noch einmal
  assert.deepEqual(await releases.fromLogin([fresh('A2', { exam_date: '02.12.2026', attempt: 2 })]), [])
  // Wiederholungstermin: keine Meldung an alle mit dem Modul
  assert.deepEqual(await releases.fromLogin([fresh('A4', { exam_date: '01.12.2026', attempt: 2 })]), [])

  // Watcher: TM und Anerkennung lösen keine Meldung aus
  let modules = [mod('TM2', ''), mod('A3', '')]
  const announced: string[] = []
  const watcher = new Watcher({ dataDir, accounts: [{ id: 'o', user: 'u', pass: 'p' }], fetch: async () => modules, notify: async (p) => (announced.push(p.module_nr), 1), log: () => {}, releases })
  await watcher.tick()
  modules = [mod('TM2', 'bestanden'), mod('A3', '1,0', { recognized: true })]
  assert.deepEqual(await watcher.tick(), [])
  assert.deepEqual(announced, [])
})

test('Zenturie: nur beim ersten Login geprüft, fremde Zenturie abgelehnt, gespeichert nur als Hash', async () => {
  const { app, dataDir } = await setup({ zenturie: 'i23a' })
  const fixture = path.join(dataDir, 'z.json')
  process.env.NAK_FAKE_FIXTURE = fixture
  const login = async (user: string, zenturie: string) => {
    await writeFile(fixture, JSON.stringify({ zenturie, overview: { modules: [] } }))
    return app.inject({ method: 'POST', url: '/api/grades', headers: { 'x-drittversuch-code': 'geheim' }, payload: { user, pass: 'p' } })
  }
  try {
    assert.equal((await login('444', 'I23a')).statusCode, 200)
    // Schon geprüft: kein zweiter Blick, auch wenn sich die Antwort ändert
    assert.equal((await login('444', 'B24b')).statusCode, 200)
    const other = await login('555', 'B24b')
    assert.equal(other.statusCode, 403)
    assert.deepEqual(other.json(), { error: 'zenturie' })
    // Abgelehnt heißt nicht gemerkt
    assert.equal((await login('555', 'B24b')).statusCode, 403)
  } finally {
    delete process.env.NAK_FAKE_FIXTURE
  }
  const stored = await readFile(path.join(dataDir, 'members.json'), 'utf8')
  assert.equal(JSON.parse(stored).logins.length, 1)
  assert.ok(!stored.includes('444'))
  await app.close()
})

test('Sync-Ablage: nur gültige IDs, rev schützt vor Überschreiben, Inhalt bleibt Chiffretext', async () => {
  const { app, dataDir } = await setup()
  const headers = { 'x-drittversuch-code': 'geheim' }
  const id = 'a'.repeat(64)
  const url = `/api/vault/${id}`

  assert.equal((await app.inject({ method: 'GET', url })).statusCode, 403)
  assert.equal((await app.inject({ method: 'GET', url: '/api/vault/zu-kurz', headers })).statusCode, 400)
  assert.equal((await app.inject({ method: 'GET', url, headers })).statusCode, 404)

  const first = await app.inject({ method: 'PUT', url, headers, payload: { data: 'QUJD', rev: 0 } })
  assert.equal(first.statusCode, 200)
  assert.deepEqual(first.json(), { rev: 1 })

  // Ein zweites Gerät mit veraltetem Stand bekommt 409 und den aktuellen Stand zum Zusammenführen
  const stale = await app.inject({ method: 'PUT', url, headers, payload: { data: 'WFla', rev: 0 } })
  assert.equal(stale.statusCode, 409)
  assert.deepEqual(stale.json(), { rev: 1, data: 'QUJD' })

  const second = await app.inject({ method: 'PUT', url, headers, payload: { data: 'WFla', rev: 1 } })
  assert.deepEqual(second.json(), { rev: 2 })
  assert.deepEqual((await app.inject({ method: 'GET', url, headers })).json(), { rev: 2, data: 'WFla' })

  // Gleichzeitige Schreiber: genau einer gewinnt
  const race = await Promise.all([1, 2, 3].map(() => app.inject({ method: 'PUT', url, headers, payload: { data: 'UkFDRQ==', rev: 2 } })))
  assert.deepEqual(race.map((r) => r.statusCode).sort(), [200, 409, 409])

  assert.equal((await app.inject({ method: 'PUT', url, headers, payload: { data: 'kein base64!', rev: 3 } })).statusCode, 400)
  assert.equal((await app.inject({ method: 'PUT', url, headers, payload: { data: 'QUJD', rev: -1 } })).statusCode, 400)

  // Pfad-Tricks landen nie im Dateisystem
  assert.equal((await app.inject({ method: 'GET', url: '/api/vault/..%2F..%2Fvapid', headers })).statusCode, 400)

  // So schickt es der Browser: ohne Body und ohne content-type
  assert.equal((await app.inject({ method: 'DELETE', url, headers })).statusCode, 204)
  assert.equal((await app.inject({ method: 'GET', url, headers })).statusCode, 404)
  assert.deepEqual(await readdir(path.join(dataDir, 'vaults')), [])
  await app.close()
})

test('Löschantrag: meldet sofort alle Geräte ab, erneutes Anmelden bricht ab, nach 30 Tagen ist die Ablage weg', async () => {
  const { app, deletions } = await setup()
  const headers = { 'x-drittversuch-code': 'geheim' }
  const id = 'b'.repeat(64)
  const url = `/api/vault/${id}`
  await app.inject({ method: 'PUT', url, headers, payload: { data: 'QUJD', rev: 0 } })

  assert.equal((await app.inject({ method: 'POST', url: '/api/deletion', payload: { vaultId: id } })).statusCode, 403)
  assert.equal((await app.inject({ method: 'POST', url: '/api/deletion', headers, payload: {} })).statusCode, 400)
  const res = await app.inject({ method: 'POST', url: '/api/deletion', headers, payload: { vaultId: id } })
  assert.equal(res.statusCode, 200)
  const days = (Date.parse((res.json() as { dueAt: string }).dueAt) - Date.now()) / 86_400_000
  assert.ok(Math.abs(days - DELETION_DAYS) < 0.01, `fällig in ${days} Tagen`)

  // Sofort: angemeldete Geräte bekommen 410 und dürfen nichts mehr schreiben
  const old = await app.inject({ method: 'GET', url, headers })
  assert.equal(old.statusCode, 410)
  assert.deepEqual(old.json(), { error: 'pending' })
  assert.equal((await app.inject({ method: 'PUT', url, headers, payload: { data: 'WFla', rev: 1 } })).statusCode, 410)

  // Erneute Anmeldung: Antrag abgebrochen, alles wieder da
  const back = await app.inject({ method: 'GET', url: `${url}?login=1`, headers })
  assert.deepEqual(back.json(), { rev: 1, data: 'QUJD', cancelledDeletion: true })
  assert.equal(deletions.isPending(id), false)
  assert.equal((await app.inject({ method: 'GET', url, headers })).statusCode, 200)
  assert.equal(await deletions.runDue(Date.now() + 31 * 86_400_000), 0)

  // Neuer Antrag, diesmal ohne Rückkehr
  await app.inject({ method: 'POST', url: '/api/deletion', headers, payload: { vaultId: id } })
  assert.equal(await deletions.runDue(), 0)
  assert.equal(await deletions.runDue(Date.now() + 30 * 86_400_000 + 1000), 1)
  assert.deepEqual((await app.inject({ method: 'GET', url, headers })).json(), { error: 'gone' })
  assert.equal((await app.inject({ method: 'PUT', url, headers, payload: { data: 'QUJD', rev: 1 } })).statusCode, 410)
  // Neue Anmeldung nach der Löschung: leer, aber ein Neuanfang ist möglich
  assert.equal((await app.inject({ method: 'GET', url: `${url}?login=1`, headers })).statusCode, 404)
  assert.equal((await app.inject({ method: 'PUT', url, headers, payload: { data: 'TkVV', rev: 0 } })).statusCode, 200)
  assert.deepEqual((await app.inject({ method: 'GET', url, headers })).json(), { rev: 1, data: 'TkVV' })
  await app.close()
})

test('Eine gescheiterte Löschung steht ohne Ablage-ID im Protokoll', async () => {
  const dataDir = await tmp()
  const vaults = new Vaults(dataDir)
  vaults.remove = async () => {
    throw Object.assign(new Error('geheim'), { code: 'EACCES' })
  }
  const deletions = new Deletions(dataDir, vaults)
  await deletions.request('e'.repeat(64), 0)
  const log = await new Promise<string>((resolve) => {
    const stop = deletions.start((m) => (stop(), resolve(m)))
  })
  assert.equal(log, 'Löschung fehlgeschlagen (EACCES)')
})

test('Zenturie-Zähler: je Person einmal, Platz beim Öffnen, Unsinn wird abgelehnt', async () => {
  const { app } = await setup()
  const headers = { 'x-drittversuch-code': 'geheim' }
  const mark = (token: string, opened = false, group = 'I151|1') =>
    app.inject({ method: 'POST', url: '/api/zenturie', headers, payload: { group, token, opened } })
  const a = 'a'.repeat(64)
  const b = 'b'.repeat(64)
  assert.deepEqual((await mark(a)).json(), { got: 1, opened: 0, rank: 0 })
  assert.deepEqual((await mark(a)).json(), { got: 1, opened: 0, rank: 0 })
  assert.deepEqual((await mark(b, true)).json(), { got: 2, opened: 1, rank: 1 })
  assert.deepEqual((await mark(a, true)).json(), { got: 2, opened: 2, rank: 2 })
  assert.deepEqual((await mark(a, true)).json(), { got: 2, opened: 2, rank: 2 })
  assert.deepEqual((await mark(a, false, 'I151|2')).json(), { got: 1, opened: 0, rank: 0 })
  assert.equal((await mark('kurz')).statusCode, 400)
  assert.equal((await mark(a, false, '__proto__')).statusCode, 400)
  assert.equal((await app.inject({ method: 'POST', url: '/api/zenturie', payload: { group: 'I151|1', token: a } })).statusCode, 403)
  await app.close()
})

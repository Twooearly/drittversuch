import { beforeEach, expect, it, vi } from 'vitest'
import type { ApiModule } from './types'

const api = vi.hoisted(() => ({ fetchGrades: vi.fn(), getVault: vi.fn(), putVault: vi.fn(), deleteVault: vi.fn() }))
vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), ...api }))
vi.mock('./push', () => ({ disablePush: async () => {}, refreshSubscription: async () => {} }))
vi.mock('idb-keyval', () => ({ get: async () => undefined, set: async () => {}, clear: async () => {} }))
// Schlüssel ohne die langsame Ableitung; die Verschlüsselung selbst prüft vault.test.ts
vi.mock('./vault', async (original) => ({
  ...(await original<typeof import('./vault')>()),
  deriveVault: async (c: { pass: string }) => ({ id: c.pass, master: 'ab' }),
}))

const { ApiError } = await import('./api')
const { getState, saveProgress, update } = await import('./store')
const { forgetSynced, pushAll, sync } = await import('./sync')

const mod: ApiModule = { module_nr: 'I1', title: 't', grade: '1,7', grade_value: 1.7, attempt: 1, status: 'bestanden' }
const login = (pass: string) => ({ user: '1', pass })
const offline = async () => {
  throw new ApiError('network')
}

beforeEach(() => {
  forgetSynced()
  for (const fn of Object.values(api)) fn.mockReset()
  api.fetchGrades.mockResolvedValue({ modules: [mod] })
  api.getVault.mockResolvedValue(null)
  api.putVault.mockResolvedValue({ ok: true, rev: 1 })
  api.deleteVault.mockResolvedValue(undefined)
  update({ creds: login('alt'), vault: { id: 'alt', master: 'ab' }, known: [], tickets: [], loginFailed: false })
})

it('Passwortwechsel: löscht die alte Ablage, wenn alles übernommen ist', async () => {
  await sync(login('neu'))
  expect(api.deleteVault).toHaveBeenCalledWith('alt', '')
  expect(getState().tickets).toHaveLength(1)
})

it('Passwortwechsel: behält die alte Ablage, wenn das Schreiben der neuen scheitert', async () => {
  api.putVault.mockImplementation(offline)
  await sync(login('neu'))
  expect(api.deleteVault).not.toHaveBeenCalled()
})

it('Passwortwechsel: behält die alte Ablage, wenn sie nicht gelesen werden konnte', async () => {
  api.getVault.mockImplementation((id: string) => (id === 'alt' ? offline() : Promise.resolve(null)))
  await sync(login('neu'))
  expect(api.putVault).toHaveBeenCalled()
  expect(api.deleteVault).not.toHaveBeenCalled()
})

it('Passwortwechsel: dauernde Konflikte gelten nicht als gespeichert', async () => {
  api.putVault.mockResolvedValue({ ok: false, current: null })
  await sync(login('neu'))
  expect(api.deleteVault).not.toHaveBeenCalled()
})

it('ein neues Passwort wartet auf den laufenden Abgleich und wird dann benutzt', async () => {
  const quiet = sync()
  await Promise.all([quiet, sync(login('neu'))])
  expect(api.fetchGrades.mock.calls.map(([c]) => c.pass)).toEqual(['alt', 'neu'])
})

it('mit abgelehntem Login wird nicht weiter probiert', async () => {
  update({ loginFailed: true })
  await expect(sync()).rejects.toMatchObject({ kind: 'login' })
  expect(api.fetchGrades).not.toHaveBeenCalled()
})

it('Abmelden: meldet, wenn der Stand nicht hochgeladen werden konnte; nach einem Löschantrag nicht', async () => {
  api.putVault.mockImplementation(offline)
  await expect(pushAll()).rejects.toThrow()
  api.putVault.mockRejectedValue(new ApiError('pending'))
  await pushAll()
})

it('Rubbeln im offenen Los nimmt keinen Fortschritt vom anderen Gerät zurück', async () => {
  await sync()
  const [t] = getState().tickets
  update({ tickets: [{ ...t, revealed: [true, false, false], pullsDone: 3 }] })
  saveProgress(t.id, { revealed: [false, true, false] })
  saveProgress(t.id, { pullsDone: 1 })
  expect(getState().tickets[0]).toMatchObject({ revealed: [true, true, false], pullsDone: 3 })
})

it('Push-Abo nur für noch nicht bestandene Module', async () => {
  api.fetchGrades.mockResolvedValue({
    modules: [mod, { ...mod, module_nr: 'I2', grade: '5,0', grade_value: 5, status: 'nicht bestanden' }, { ...mod, module_nr: 'I3', grade: '', status: 'offen' }],
  })
  await sync(login('alt'))
  expect(getState().modules).toEqual(['I2', 'I3'])
})

import { ApiError, deleteVault, fetchGrades, getVault, putVault } from './api'
import { gradeKey, newGrades } from './grades'
import { disablePush, refreshSubscription } from './push'
import { addTickets, getState, update, wipe } from './store'
import { createTicket } from './tickets'
import type { Creds } from './types'
import { count } from './zenturie'
import { type VaultKeys, type VaultPayload, deriveVault, mergeKnown, mergeTickets, open, samePayload, seal, ticketIdentity } from './vault'

let running: Promise<number> | null = null

/**
 * Abgleich: erst den verschlüsselten Stand der anderen Geräte holen und einmischen, dann die Noten über den
 * Relay holen und für jede neue ein Los anlegen, zum Schluss den gemeinsamen Stand zurückschreiben.
 * Beim allerersten Abruf (auf keinem Gerät gibt es schon einen Stand) wird jede vorhandene Note ein nachgeholtes Los.
 */
export function sync(creds?: Creds): Promise<number> {
  if (!creds) {
    if (running) return running
    // Mit abgelehntem Login nicht weiter probieren: jeder Versuch zählt als Fehlversuch und würde das Konto sperren
    if (getState().loginFailed) return Promise.reject(new ApiError('login'))
  }
  // Eine Anmeldung darf sich nicht an einen laufenden Abgleich mit dem alten Passwort hängen
  const next = (running ? running.catch(() => {}).then(() => run(creds)) : run(creds)).finally(() => {
    if (running === next) running = null
  })
  running = next
  return next
}

async function run(override?: Creds): Promise<number> {
  const { creds: stored, vault } = getState()
  const creds = override ?? stored
  if (!creds) return 0
  // Bei einer Anmeldung neu ableiten (anderes Passwort = andere Ablage), sonst die gespeicherten Schlüssel
  const keys = override || !vault ? await deriveVault(creds) : vault

  // Erst den Stand der anderen Geräte – sonst würde ein neues Gerät alles als nachgeholt anlegen
  let pulled = false
  let oldMerged = false
  let rev = 0
  try {
    // Neues Passwort = neue Ablage: vorher den letzten Stand aus der alten einmischen, damit nichts verloren geht
    if (vault && vault.id !== keys.id) oldMerged = await vaultOp(() => pull(vault)).then(() => true, () => false)
    // Bei einer Anmeldung: ein offener Löschantrag wird damit abgebrochen
    rev = await vaultOp(() => pull(keys, !!override))
    pulled = true
  } catch (e) {
    const reason = removal(e)
    if (reason) {
      await endSession(reason)
      return 0
    }
    /* offline oder Ablage unlesbar: Noten trotzdem holen, aber nichts zurückschreiben */
  }

  let fresh = 0
  let failure: unknown = null
  try {
    fresh = await collect(creds, keys, rev)
  } catch (e) {
    failure = e
    if (!override && e instanceof ApiError && e.kind === 'login') update({ loginFailed: true })
  }

  if (pulled && getState().vault?.id === keys.id) {
    const pushed = await vaultOp(() => push(keys)).then(
      () => true,
      async (e) => {
        const reason = removal(e)
        if (reason) await endSession(reason)
        return false
      },
    )
    // Die alte Ablage erst löschen, wenn ihr Inhalt sicher in der neuen liegt
    if (vault && vault.id !== keys.id && oldMerged && pushed) void deleteVault(vault.id, getState().code).catch(() => {})
  }
  if (failure) throw failure
  return fresh
}

async function collect(creds: Creds, keys: VaultKeys, rev: number): Promise<number> {
  const { code, pushEndpoint, plan: oldPlan } = getState()
  // Studienplan fürs Sammelheft nur einmal holen: er ändert sich kaum
  const { modules, tester = false, plan } = await fetchGrades(creds, code, pushEndpoint, !oldPlan)
  // Erst jetzt steht fest, dass der Login stimmt – dann gehören auch die Schlüssel dazu
  const { known, modules: oldModules, vault } = getState()
  // Push nur für noch offene Module: wer bestanden hat, braucht keine Meldung zum nächsten Termin
  const moduleNrs = modules.filter((m) => m.status !== 'bestanden').map((m) => m.module_nr).sort()
  const first = known === null
  const fresh = newGrades(known ?? [], modules)
  // Ergänzte frühere Versuche sind immer nachgeholt
  const shown = new Set(modules.map(gradeKey))
  const tickets = await Promise.all(fresh.map(async (m) => createTicket(m, { ...(await ticketIdentity(keys, gradeKey(m))), backfill: first || !shown.has(gradeKey(m)) })))

  // Lose vor `known` speichern: bricht es dazwischen ab, legt der nächste Abgleich sie noch einmal an statt nie
  addTickets(tickets)
  update({
    creds,
    loginFailed: false,
    tester,
    // Wer kein Testnutzer (mehr) ist, behält auch keine Probe-Lose
    ...(tester ? {} : { tickets: getState().tickets.filter((t) => !t.demo) }),
    modules: moduleNrs,
    catalog: modules.map((m) => ({ nr: m.module_nr, title: m.title, recognized: m.recognized })),
    ...(plan ? { plan } : {}),
    known: [...(known ?? []), ...fresh.map(gradeKey)],
    ...(vault?.id !== keys.id ? { vault: keys, vaultRev: rev } : {}),
  })
  // Zenturie-Zähler: „hat das Los“; nachgeholte zählen nicht (count prüft das)
  for (const t of tickets) void count(t, false)
  if (moduleNrs.join() !== oldModules.join()) void refreshSubscription()
  return fresh.length
}

// ───────── Ablage auf dem Server ─────────

/** Stand, der zuletzt mit dem Server übereinstimmte – dann muss nichts geschrieben werden */
let synced: { id: string; payload: VaultPayload } | null = null
let queue: Promise<unknown> = Promise.resolve()

/** Holen und Schreiben nacheinander, damit sich die Revisionen nicht überholen */
function vaultOp<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn)
  queue = next.catch(() => {})
  return next
}

function localPayload(): VaultPayload | null {
  const { known, tickets } = getState()
  if (known === null) return null
  return { v: 1, known, tickets: tickets.filter((t) => !t.demo) }
}

function absorb(keys: VaultKeys, remote: VaultPayload, rev: number): void {
  const { known, tickets, vault } = getState()
  update({
    known: mergeKnown(known, remote.known),
    tickets: mergeTickets(tickets, remote.tickets),
    // Revision nur merken, wenn die Ablage zu den gespeicherten Schlüsseln gehört
    ...(vault?.id === keys.id ? { vaultRev: rev } : {}),
  })
  synced = { id: keys.id, payload: remote }
}

/**
 * Warum ein Gerät abgemeldet wurde – das Onboarding erklärt es danach einmal:
 *  requested: hier wurde die Löschung beantragt
 *  pending:   auf einem anderen Gerät wurde die Löschung beantragt
 *  gone:      die Löschung ist ausgeführt
 */
export type EndReason = 'requested' | 'pending' | 'gone'
export const END_NOTICE = 'drittversuch:abgemeldet'

function removal(e: unknown): EndReason | null {
  return e instanceof ApiError && (e.kind === 'pending' || e.kind === 'gone') ? e.kind : null
}

/** Abmelden und lokal alles löschen, mit Hinweis für das Onboarding */
export async function endSession(reason: EndReason): Promise<void> {
  // Merker vor dem Löschen setzen: wipe() zeigt sofort das Onboarding, und das liest ihn beim Aufbau
  try {
    sessionStorage.setItem(END_NOTICE, reason)
  } catch {
    /* Hinweis ist nur Kosmetik */
  }
  await disablePush()
  forgetSynced()
  await wipe()
  location.hash = '#/'
}

let cancelledDeletion = false

/** Hat die letzte Anmeldung einen Löschantrag abgebrochen? (einmal abfragbar) */
export function takeCancelledDeletion(): boolean {
  const was = cancelledDeletion
  cancelledDeletion = false
  return was
}

/** Holt und mischt ein; gibt die Revision zurück (0 = noch keine Ablage) */
async function pull(keys: VaultKeys, login = false): Promise<number> {
  const blob = await getVault(keys.id, getState().code, login)
  if (blob?.cancelledDeletion) cancelledDeletion = true
  if (!blob) {
    if (getState().vault?.id === keys.id) update({ vaultRev: 0 })
    return 0
  }
  absorb(keys, await open(keys, blob.data), blob.rev)
  return blob.rev
}

async function push(keys: VaultKeys, keepalive = false): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const payload = localPayload()
    if (!payload) return
    if (synced?.id === keys.id && samePayload(payload, synced.payload)) return
    const { code, vaultRev } = getState()
    const result = await putVault(keys.id, code, await seal(keys, payload), vaultRev, keepalive)
    if (result.ok) {
      update({ vaultRev: result.rev })
      synced = { id: keys.id, payload }
      return
    }
    // Ein anderes Gerät war schneller: dessen Stand einmischen und nochmal
    if (result.current) absorb(keys, await open(keys, result.current.data), result.current.rev)
    else update({ vaultRev: 0 })
  }
  throw new ApiError('network')
}

let timer: ReturnType<typeof setTimeout> | undefined

/** Nach dem Rubbeln: kurz sammeln, dann hochladen */
export function schedulePush(delay = 1500): void {
  clearTimeout(timer)
  timer = setTimeout(() => void flushPush(), delay)
}

/** Sofort hochladen, z.B. wenn die App in den Hintergrund geht */
export function flushPush(keepalive = false): Promise<void> {
  clearTimeout(timer)
  const keys = getState().vault
  if (!keys || running) return Promise.resolve()
  return vaultOp(() => push(keys, keepalive)).catch(() => {})
}

/** Vor dem Abmelden: alles hochladen; wirft, wenn das nicht geklappt hat */
export async function pushAll(): Promise<void> {
  clearTimeout(timer)
  await running?.catch(() => {})
  const keys = getState().vault
  if (!keys) return
  await vaultOp(() => push(keys)).catch((e) => {
    // Löschung beantragt oder ausgeführt: hochladen geht nicht mehr und soll auch nicht
    if (!removal(e)) throw e
  })
}

/** Beim Abmelden: der Stand im Speicher gehört zur alten Person */
export function forgetSynced(): void {
  clearTimeout(timer)
  synced = null
}

export function syncErrorKind(e: unknown): ApiError['kind'] {
  return e instanceof ApiError ? e.kind : 'network'
}

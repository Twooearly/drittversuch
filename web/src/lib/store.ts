import { clear, get, set } from 'idb-keyval'
import { useEffect, useState } from 'preact/hooks'
import { migrateTicket } from './tickets'
import type { Creds, Settings, Ticket } from './types'
import type { VaultKeys } from './vault'

export interface State {
  ready: boolean
  code: string
  creds: Creds | null
  /** null = noch nie abgeglichen (der erste Abruf macht jede vorhandene Note zum nachgeholten Los) */
  known: string[] | null
  modules: string[]
  tickets: Ticket[]
  settings: Settings
  onboarded: boolean
  pushEndpoint: string | null
  /** Schlüssel für den Geräte-Sync, abgeleitet aus dem Login */
  vault: VaultKeys | null
  /** Zuletzt bekannte Revision der Sync-Ablage auf dem Server */
  vaultRev: number
  /** Das CIS hat den gespeicherten Login abgelehnt (z.B. Passwort geändert) */
  loginFailed: boolean
  /** Darf sich Probe-Lose geben (sagt der Server bei jedem Abgleich) */
  tester: boolean
  /** Alle Module aus der Leistungsübersicht, auch ohne Note (Plätze im Sammelheft) */
  catalog: HeftModule[]
  /** Studienplan: Modulnummer → Prüfungssemester; null = noch nicht geholt */
  plan: Record<string, number> | null
}

export interface HeftModule {
  nr: string
  title: string
  recognized?: boolean
}

const PERSISTED = ['code', 'creds', 'known', 'modules', 'tickets', 'settings', 'onboarded', 'pushEndpoint', 'vault', 'vaultRev', 'loginFailed', 'tester', 'catalog', 'plan'] as const
/** Name im Gerätespeicher; bleibt trotz Umbenennung, damit vorhandene Stände erhalten bleiben */
const storageKey = (key: string) => `naklos:${key}`
type PersistedKey = (typeof PERSISTED)[number]

let state: State = {
  ready: false,
  code: '',
  creds: null,
  known: null,
  modules: [],
  tickets: [],
  settings: { sound: true, haptics: true },
  onboarded: false,
  pushEndpoint: null,
  vault: null,
  vaultRev: 0,
  loginFailed: false,
  tester: false,
  catalog: [],
  plan: null,
}

const listeners = new Set<() => void>()

export function getState(): State {
  return state
}

export function update(patch: Partial<State>): void {
  state = { ...state, ...patch }
  for (const key of Object.keys(patch) as (keyof State)[]) {
    if ((PERSISTED as readonly string[]).includes(key)) {
      // Speichern darf die Oberfläche nie blockieren (z.B. privates Fenster)
      set(storageKey(key), state[key]).catch(() => {})
    }
  }
  listeners.forEach((fn) => fn())
}

export async function loadState(): Promise<void> {
  const patch: Partial<State> = {}
  await Promise.all(
    PERSISTED.map(async (key: PersistedKey) => {
      try {
        const value = await get(storageKey(key))
        if (value !== undefined) (patch as Record<string, unknown>)[key] = value
      } catch {
        /* ohne Speicher läuft die App mit Standardwerten */
      }
    }),
  )
  if (patch.tickets) patch.tickets = patch.tickets.map(migrateTicket)
  state = { ...state, ...patch, ready: true }
  listeners.forEach((fn) => fn())
}

export function updateTicket(id: string, patch: Partial<Ticket>): void {
  update({ tickets: state.tickets.map((t) => (t.id === id ? { ...t, ...patch } : t)) })
}

/** Fortschritt aus dem offenen Los: kann nur wachsen, auch wenn währenddessen ein anderes Gerät etwas aufgedeckt hat */
export function saveProgress(id: string, p: { revealed?: boolean[]; pullsDone?: number }): void {
  const t = state.tickets.find((x) => x.id === id)
  if (!t) return
  updateTicket(id, { revealed: t.revealed.map((r, i) => r || !!p.revealed?.[i]), pullsDone: Math.max(t.pullsDone, p.pullsDone ?? 0) })
}

/** Neue Lose vorn einfügen; ein Los für eine Note, die schon eins hat, kommt nicht doppelt */
export function addTickets(tickets: Ticket[]): void {
  const have = new Set(state.tickets.filter((t) => !t.demo).map((t) => t.key))
  const add = tickets.filter((t) => (t.demo ? state.tester : !have.has(t.key)))
  if (add.length) update({ tickets: [...add, ...state.tickets] })
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export async function wipe(): Promise<void> {
  try {
    await clear()
  } catch {
    /* nichts zu löschen */
  }
  state = { ...state, creds: null, known: null, modules: [], tickets: [], onboarded: false, pushEndpoint: null, vault: null, vaultRev: 0, loginFailed: false, tester: false, catalog: [], plan: null }
  listeners.forEach((fn) => fn())
}

export function useStore(): State {
  const [, force] = useState(0)
  useEffect(() => {
    const fn = () => force((n) => n + 1)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])
  return state
}

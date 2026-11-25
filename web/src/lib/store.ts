import { clear, get, set } from 'idb-keyval'
import { useEffect, useState } from 'preact/hooks'
import type { Creds, Settings, Ticket } from './types'

export interface State {
  ready: boolean
  code: string
  creds: Creds | null
  /** null = noch nie abgeglichen (erster Abruf legt keine Lose an) */
  known: string[] | null
  modules: string[]
  tickets: Ticket[]
  settings: Settings
  onboarded: boolean
  pushEndpoint: string | null
}

const PERSISTED = ['code', 'creds', 'known', 'modules', 'tickets', 'settings', 'onboarded', 'pushEndpoint'] as const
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
      set(`naklos:${key}`, state[key]).catch(() => {})
    }
  }
  listeners.forEach((fn) => fn())
}

export async function loadState(): Promise<void> {
  const patch: Partial<State> = {}
  await Promise.all(
    PERSISTED.map(async (key: PersistedKey) => {
      try {
        const value = await get(`naklos:${key}`)
        if (value !== undefined) (patch as Record<string, unknown>)[key] = value
      } catch {
        /* ohne Speicher läuft die App mit Standardwerten */
      }
    }),
  )
  state = { ...state, ...patch, ready: true }
  listeners.forEach((fn) => fn())
}

export function updateTicket(id: string, patch: Partial<Ticket>): void {
  update({ tickets: state.tickets.map((t) => (t.id === id ? { ...t, ...patch } : t)) })
}

export function addTickets(tickets: Ticket[]): void {
  if (tickets.length) update({ tickets: [...tickets, ...state.tickets] })
}

export async function wipe(): Promise<void> {
  try {
    await clear()
  } catch {
    /* nichts zu löschen */
  }
  state = { ...state, creds: null, known: null, modules: [], tickets: [], onboarded: false, pushEndpoint: null }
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

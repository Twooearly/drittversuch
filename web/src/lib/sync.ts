import { ApiError, fetchGrades } from './api'
import { gradeKey, hasGrade, newGrades } from './grades'
import { refreshSubscription } from './push'
import { addTickets, getState, update } from './store'
import { createTicket } from './tickets'
import type { Creds } from './types'

let running: Promise<number> | null = null

/**
 * Holt die Noten über den Relay und legt für jede neue ein Los an.
 * Der allererste Abruf legt nur die Ausgangslage fest: was schon da ist, wird kein Los.
 */
export function sync(creds?: Creds): Promise<number> {
  running ??= run(creds).finally(() => {
    running = null
  })
  return running
}

async function run(override?: Creds): Promise<number> {
  const { creds: stored, code, known, modules: oldModules } = getState()
  const creds = override ?? stored
  if (!creds) return 0
  const { modules } = await fetchGrades(creds, code)

  const moduleNrs = modules.map((m) => m.module_nr).sort()
  const modulesChanged = moduleNrs.join() !== oldModules.join()

  if (known === null) {
    update({ creds, modules: moduleNrs, known: modules.filter(hasGrade).map(gradeKey) })
    return 0
  }

  const fresh = newGrades(known, modules)
  update({ creds, modules: moduleNrs, known: [...known, ...fresh.map(gradeKey)] })
  addTickets(fresh.map((m) => createTicket(m)))
  if (modulesChanged) void refreshSubscription()
  return fresh.length
}

export function syncErrorKind(e: unknown): ApiError['kind'] {
  return e instanceof ApiError ? e.kind : 'network'
}

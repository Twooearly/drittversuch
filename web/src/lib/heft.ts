import { isFailed } from './grades'
import type { HeftModule } from './store'
import { openTicketFor } from './tickets'
import type { Ticket } from './types'

/** card: bestanden und gerubbelt · pack: Los wartet · failed: durchgefallen, wird vom nächsten Versuch überklebt · recognized: anerkannt, ohne Los · empty: noch offen */
export type Slot =
  | { module: HeftModule; kind: 'card' | 'pack' | 'failed'; ticket: Ticket }
  | { module: HeftModule; kind: 'recognized' | 'empty' }

/** Seite je Prüfungssemester; null = nicht im Studienplan (Transfer, Wahlpflicht, unbekannt), kommt ans Ende */
export interface Page {
  semester: number | null
  slots: Slot[]
}

export function slotOf(module: HeftModule, tickets: readonly Ticket[]): Slot {
  const mine = tickets.filter((t) => !t.demo && t.moduleNr === module.nr)
  const passed = mine.find((t) => t.done && !isFailed(t.value, t.status))
  if (passed) return { module, kind: 'card', ticket: passed }
  const open = openTicketFor(mine, module.nr)
  if (open) return { module, kind: 'pack', ticket: open }
  const failed = mine.filter((t) => t.done).sort((a, b) => b.attempt - a.attempt)[0]
  if (failed) return { module, kind: 'failed', ticket: failed }
  return { module, kind: module.recognized ? 'recognized' : 'empty' }
}

export function heftPages(catalog: readonly HeftModule[], plan: Record<string, number> | null, tickets: readonly Ticket[]): Page[] {
  // Noch kein Abgleich mit Modulliste (z.B. offline nach dem Update): wenigstens die Module mit Los
  const modules = catalog.length ? catalog : [...new Map(tickets.filter((t) => !t.demo).map((t) => [t.moduleNr, { nr: t.moduleNr, title: t.title }])).values()]
  const pages = new Map<number | null, Slot[]>()
  for (const m of modules) {
    const sem = plan?.[m.nr] ?? null
    pages.set(sem, [...(pages.get(sem) ?? []), slotOf(m, tickets)])
  }
  return [...pages]
    .map(([semester, slots]) => ({ semester, slots }))
    .sort((a, b) => (a.semester ?? Infinity) - (b.semester ?? Infinity))
}

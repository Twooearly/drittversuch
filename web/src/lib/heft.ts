import { isFailed } from './grades'
import type { HeftModule } from './store'
import { openTicketFor } from './tickets'
import type { Ticket } from './types'

/** card: bestanden und gerubbelt · pack: Los wartet · recognized: anerkannt, ohne Los · empty: noch offen oder durchgefallen */
export type Slot =
  | { module: HeftModule; kind: 'card' | 'pack'; ticket: Ticket }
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

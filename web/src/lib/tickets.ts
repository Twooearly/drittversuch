import { SCALE, SYMBOL_FAIL, SYMBOL_PASS, attemptOf, gradeKey, labelOf, numericValue } from './grades'
import { randomSeed, rng } from './rng'
import type { ApiModule, Ticket, TicketKind } from './types'

const SYMBOLS = ['★', '♣', '♦', '♥', '7', '☘'] as const

/** Nachbarpaare im 3x3-Raster (waagerecht und senkrecht) */
const ADJACENT_3X3: [number, number][] = [
  [0, 1], [1, 2], [3, 4], [4, 5], [6, 7], [7, 8],
  [0, 3], [3, 6], [1, 4], [4, 7], [2, 5], [5, 8],
]

type Rng = ReturnType<typeof rng>

function isNumeric(label: string): boolean {
  return (SCALE as readonly string[]).includes(label)
}

/** Eine bessere Note in der Nähe – der Beinahe-Treffer, der wehtut */
function teaser(real: string, r: Rng): string {
  const i = SCALE.indexOf(real as (typeof SCALE)[number])
  if (i <= 0) return SCALE[1]
  const from = Math.max(0, i - 3)
  return SCALE[from + r.int(i - from)]
}

function neighbour(label: string, r: Rng): string {
  const i = SCALE.indexOf(label as (typeof SCALE)[number])
  const options = [SCALE[i - 1], SCALE[i + 1]].filter(Boolean)
  return r.pick(options)
}

function distinctDecoys(exclude: string[], n: number, r: Rng, pool: readonly string[]): string[] {
  return r.shuffle(pool.filter((g) => !exclude.includes(g))).slice(0, n)
}

export function buildGrid3(real: string, r: Rng): string[] {
  const pool: readonly string[] = isNumeric(real) ? SCALE : [...SYMBOLS, SYMBOL_PASS, SYMBOL_FAIL]
  const near = isNumeric(real) ? teaser(real, r) : distinctDecoys([real], 1, r, pool)[0]
  const [pairB, single1, single2] = distinctDecoys([real, near], 3, r, pool)
  const cells: string[] = new Array(9).fill('')
  const [a, b] = r.pick(ADJACENT_3X3)
  cells[a] = near
  cells[b] = near
  const rest = r.shuffle([real, real, real, pairB, pairB, single1, single2])
  for (let i = 0; i < 9; i++) if (!cells[i]) cells[i] = rest.pop()!
  return cells
}

/**
 * Ergebnisse je Zug. Nur der letzte Zug zeigt drei Gleiche. Davor wechseln sich Beinahe-Treffer
 * mit beliebigen Noten und Züge ohne jedes Paar ab – die echte Note taucht vorher nur manchmal auf,
 * damit man sie nicht aus dem Verlauf ablesen kann.
 */
export function buildPulls(real: string, r: Rng): string[][] {
  const count = 2 + r.int(4) // 2–5 Züge
  const pulls: string[][] = []
  let lastPair = ''
  for (let k = 0; k < count - 1; k++) {
    if (r.next() < 0.3) {
      pulls.push(r.shuffle(SCALE).slice(0, 3))
      lastPair = ''
      continue
    }
    const candidates = SCALE.filter((g) => g !== lastPair && g !== real)
    const a = lastPair !== real && r.next() < 0.22 ? real : r.pick(candidates)
    const b = r.next() < 0.6 ? neighbour(a, r) : r.pick(SCALE.filter((g) => g !== a))
    const miss = [a, a, b]
    pulls.push(r.next() < 0.6 ? miss : r.shuffle(miss))
    lastPair = a
  }
  pulls.push([real, real, real])
  return pulls
}

/** Bandit mit ✓ und ✗: jeder Zug davor zeigt zwei Gleiche und das andere; welches das Paar ist, ist Zufall */
export function buildSymbolPulls(real: string, r: Rng): string[][] {
  const count = 2 + r.int(4) // 2–5 Züge
  const pulls: string[][] = []
  for (let k = 0; k < count - 1; k++) {
    const a = r.pick([SYMBOL_PASS, SYMBOL_FAIL])
    const miss = [a, a, a === SYMBOL_PASS ? SYMBOL_FAIL : SYMBOL_PASS]
    pulls.push(r.next() < 0.6 ? miss : r.shuffle(miss))
  }
  pulls.push([real, real, real])
  return pulls
}

/** Roulette: jeder Dreh landet mit 35 % auf der grünen III (dann nochmal), höchstens zweimal; der letzte zeigt das Ergebnis */
export function buildSpins(r: Rng): string[][] {
  const spins: string[][] = []
  while (spins.length < 2 && r.next() < 0.35) spins.push(['III'])
  spins.push(['ergebnis'])
  return spins
}

/** Zahl-Noten: 3x3, Bandit oder Roulette. ✓/✗-Noten: Bandit mit Haken und Kreuz oder Roulette auf Rot/Schwarz. */
function pickKind(numeric: boolean, r: Rng): TicketKind {
  return r.pick(numeric ? (['grid3', 'slot', 'roulette'] as const) : (['slot', 'roulette'] as const))
}

export interface TicketOptions {
  kind?: TicketKind
  seed?: number
  /** Feste ID (Sync: auf allen Geräten gleich); sonst aus Seed und Zeit */
  id?: string
  demo?: boolean
  backfill?: boolean
  now?: number
}

/** "24.06.2025" → Zeitstempel (Mittag, damit Zeitzonen das Datum nicht verschieben) */
export function parseEntryDate(text?: string): number | undefined {
  const hit = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec((text ?? '').trim())
  if (!hit) return undefined
  const ts = new Date(Number(hit[3]), Number(hit[2]) - 1, Number(hit[1]), 12).getTime()
  return Number.isNaN(ts) ? undefined : ts
}

/**
 * Reihenfolge auf dem Stapel, oberstes zuerst: angefangene (oder schon ausgepackte) Lose, dann neue Noten (neueste zuerst),
 * dann nachgeholte (älteste zuerst – man rubbelt sich chronologisch durchs Studium).
 */
export function stackOrder(tickets: readonly Ticket[]): Ticket[] {
  const started = (t: Ticket) => !!t.unwrapped || t.revealed.some(Boolean) || t.pullsDone > 0
  const rank = (t: Ticket) => (started(t) ? 0 : t.backfill ? 2 : 1)
  return tickets
    .filter((t) => !t.done)
    .sort((a, b) => {
      const r = rank(a) - rank(b)
      if (r) return r
      if (rank(a) === 2) return (a.gradedAt ?? a.createdAt) - (b.gradedAt ?? b.createdAt) || a.moduleNr.localeCompare(b.moduleNr)
      return b.createdAt - a.createdAt
    })
}

/** Das oberste offene Los eines Moduls; eine Nummer kann mehrere durch Komma getrennte enthalten (wie beim Push) */
export function openTicketFor(tickets: readonly Ticket[], moduleNr: string): Ticket | undefined {
  const parts = (nr: string) => nr.split(',').map((s) => s.trim())
  const wanted = new Set(parts(moduleNr))
  return stackOrder(tickets).find((t) => !t.demo && parts(t.moduleNr).some((nr) => wanted.has(nr)))
}

/** Noch in der Goldfolie: weder ausgepackt noch angerubbelt (ältere Lose kennen das Feld nicht) */
export function isWrapped(t: Ticket): boolean {
  return !t.unwrapped && !t.done && !t.revealed.some(Boolean) && t.pullsDone === 0
}

export function createTicket(m: ApiModule, opts: TicketOptions = {}): Ticket {
  const seed = opts.seed ?? randomSeed()
  const r = rng(seed)
  const label = labelOf(m)
  const numeric = isNumeric(label)
  const kind: TicketKind = opts.kind ?? pickKind(numeric, r)
  const cells = kind === 'grid3' ? buildGrid3(label, r) : []
  const pulls = kind === 'slot' ? (numeric ? buildPulls(label, r) : buildSymbolPulls(label, r)) : kind === 'roulette' ? buildSpins(r) : []
  const serial = `NAK-${String(seed % 1000000).padStart(6, '0')}-${String(r.int(100)).padStart(2, '0')}`
  return {
    id: opts.id ?? `${seed.toString(36)}-${(opts.now ?? Date.now()).toString(36)}`,
    key: gradeKey(m),
    moduleNr: m.module_nr,
    title: m.title,
    label,
    gradeText: m.grade,
    value: numericValue(m),
    status: m.status,
    credits: m.credits ?? '',
    attempt: attemptOf(m),
    kind,
    seed,
    serial,
    cells,
    pulls,
    revealed: cells.map(() => false),
    pullsDone: 0,
    done: false,
    createdAt: opts.now ?? Date.now(),
    gradedAt: parseEntryDate(m.entry_date),
    backfill: opts.backfill || undefined,
    demo: opts.demo,
  }
}

/**
 * Das Paar-Los („Doppelt gemoppelt“) gibt es nicht mehr: gespeicherte werden zum 3x3-Los. Die Felder kommen aus dem
 * Seed, also auf allen Geräten gleich. Fertige bleiben fertig, angefangene beginnen ausgepackt von vorn.
 */
export function migrateTicket(t: Ticket): Ticket {
  if ((t.kind as string) !== 'pair') return t
  const cells = buildGrid3(t.label, rng(t.seed))
  return { ...t, kind: 'grid3', cells, revealed: cells.map(() => t.done), unwrapped: !isWrapped(t) || undefined }
}

const DEMO_MODULES = ['Angewandte Glückstheorie', 'Rubbelkunde I', 'Statistik des Zufalls', 'Losrecht & Ethik']

export function createDemoTicket(kind?: TicketKind, grade?: string): Ticket {
  const seed = randomSeed()
  // eigener Zufall für Note und Titel: derselbe Seed bestimmt sonst auch die Los-Art, und beides hinge zusammen
  const r = rng(randomSeed())
  // Ohne Vorgabe eine Note, die zur Los-Art passt: 3x3 nur Zahlen
  const symbols = [SYMBOL_PASS, SYMBOL_FAIL]
  const g = grade ?? r.pick(kind === 'grid3' ? SCALE : [...SCALE, ...symbols])
  const symbol = symbols.includes(g)
  const value = symbol ? null : Number(g.replace(',', '.'))
  const failed = symbol ? g === SYMBOL_FAIL : value! > 4
  return createTicket(
    {
      module_nr: `DEMO${r.int(900) + 100}`,
      title: r.pick(DEMO_MODULES),
      grade: symbol ? (failed ? 'nicht bestanden' : 'bestanden') : g,
      grade_value: value,
      attempt: 1,
      status: failed ? 'nicht bestanden' : 'bestanden',
      credits: '5',
    },
    { kind, seed, demo: true },
  )
}

const DEMO_STACK = [
  'Rechnernetze', 'Algorithmen und Datenstrukturen', 'Mathematik I', 'Grundlagen der Wirtschaftsinformatik', 'Statistik',
  'Datenbanken', 'Buchführung', 'Software Engineering', 'Recht', 'Betriebssysteme', 'Projektmanagement', 'IT-Sicherheit',
  'Marketing', 'Theoretische Informatik', 'Controlling', 'Englisch', 'Einführung in die Programmierung mit Java', 'Logistik',
  'Investition und Finanzierung', 'Wissenschaftliches Arbeiten',
]

/** Viele Probe-Lose mit verschiedenen Modulen; jedes dritte ist nachgeholt (nur für Testnutzer) */
export function createDemoStack(count: number): Ticket[] {
  const now = Date.now()
  return Array.from({ length: count }, (_, i) => ({
    ...createDemoTicket(),
    title: DEMO_STACK[i % DEMO_STACK.length],
    moduleNr: `I${101 + i}`,
    createdAt: now - i * 1000,
    ...(i % 3 === 2 ? { backfill: true, gradedAt: now - (90 - i) * 86_400_000 } : {}),
  }))
}

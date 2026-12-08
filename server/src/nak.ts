import { execFile } from 'node:child_process'

export interface NakModule {
  module_nr: string
  title: string
  grade: string
  grade_value?: number | null
  attempt?: number
  status: string
  credits?: string
  entry_date?: string
  /** Prüfungsdatum: zusammen mit der Modulnummer der Termin, gleich für alle, die ihn geschrieben haben */
  exam_date?: string
  /** „*“ im CIS: anerkannt, nicht geschrieben */
  recognized?: boolean
}

export type NakErrorKind = 'login' | 'unavailable' | 'busy'

export class NakError extends Error {
  kind: NakErrorKind
  constructor(kind: NakErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}

const TIMEOUT_MS = 45_000

/** Begrenzt gleichzeitige Abrufe und die Warteschlange davor */
export class Lane {
  private active = 0
  private waiting: (() => void)[] = []
  private parallel: number
  private maxWaiting: number

  constructor(parallel: number, maxWaiting: number) {
    this.parallel = parallel
    this.maxWaiting = maxWaiting
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.parallel) {
      if (this.waiting.length >= this.maxWaiting) throw new NakError('busy', 'Zu viele Abrufe gleichzeitig')
      // Wer geweckt wird, übernimmt den Platz des Vorgängers
      await new Promise<void>((resolve) => this.waiting.push(resolve))
    } else this.active++
    try {
      return await fn()
    } finally {
      const next = this.waiting.shift()
      if (next) next()
      else this.active--
    }
  }
}

/** Der Watcher hat einen eigenen Platz, damit ihn viele Abrufe der App nicht aufhalten */
export const relayLane = new Lane(3, 30)
export const watcherLane = new Lane(1, 5)

/**
 * Führt ein nak-Werkzeug aus und gibt die JSON-Antwort zurück. Der Prozess bekommt nur das Nötigste
 * an Umgebung; NAK_READONLY sperrt jede Schreibaktion im CIS.
 */
function runNak(nakBin: string, tool: string, creds: { user: string; pass: string }, dataDir: string, lane: Lane): Promise<unknown> {
  return lane.run(
    () =>
      new Promise<unknown>((resolve, reject) => {
        execFile(
          nakBin,
          ['tool', tool],
          {
            timeout: TIMEOUT_MS,
            maxBuffer: 16 * 1024 * 1024,
            env: {
              PATH: process.env.PATH ?? '',
              HOME: dataDir,
              NAK_DATA_DIR: dataDir,
              NAK_DOWNLOAD_DIR: dataDir,
              NAK_READONLY: '1',
              NAK_TZ: 'Europe/Berlin',
              CIS_USER: creds.user,
              CIS_PASS: creds.pass,
              ...(process.env.CIS_BASE_URL ? { CIS_BASE_URL: process.env.CIS_BASE_URL } : {}),
              ...(process.env.NAK_FAKE_FIXTURE ? { NAK_FAKE_FIXTURE: process.env.NAK_FAKE_FIXTURE } : {}),
            },
          },
          (error, stdout, stderr) => {
            if (error) {
              // stderr kann nichts Persönliches außer dem Fehlertext enthalten; trotzdem nur klassifizieren
              // Nur genau die Ablehnung von nak (ErrLoginRejected); beim Aktualisieren von nak prüfen, ob sie noch so heißt
              const login = String(stderr).includes('login failed — wrong credentials?')
              reject(new NakError(login ? 'login' : 'unavailable', login ? 'CIS-Login abgelehnt' : 'CIS nicht erreichbar'))
              return
            }
            try {
              resolve(JSON.parse(stdout))
            } catch {
              reject(new NakError('unavailable', 'Unerwartete Antwort von nak'))
            }
          },
        )
      }),
  )
}

/** Ruft die Leistungsübersicht ab */
export async function fetchGrades(nakBin: string, creds: { user: string; pass: string }, dataDir: string, lane: Lane = relayLane): Promise<NakModule[]> {
  const modules = ((await runNak(nakBin, 'cis_grades', creds, dataDir, lane)) as { overview?: { modules?: NakModule[] } } | null)?.overview?.modules
  if (!Array.isArray(modules)) throw new NakError('unavailable', 'Unerwartete Antwort von nak')
  return modules.map(pick)
}

/** Zenturie aus „Wer bin ich“ (cis_status); nur dieses Feld wird übernommen. Im selben Ordner wie fetchGrades nutzt nak dessen Sitzung. */
export async function fetchZenturie(nakBin: string, creds: { user: string; pass: string }, dataDir: string, lane: Lane = relayLane): Promise<string> {
  const zenturie = ((await runNak(nakBin, 'cis_status', creds, dataDir, lane)) as { zenturie?: unknown } | null)?.zenturie
  if (typeof zenturie !== 'string' || !zenturie.trim()) throw new NakError('unavailable', 'Zenturie fehlt in der Antwort von nak')
  return zenturie.trim()
}

/** Studienplan als Modulnummer → Prüfungssemester (fürs Sammelheft); Module ohne Semester fehlen */
export async function fetchPlan(nakBin: string, creds: { user: string; pass: string }, dataDir: string, lane: Lane = relayLane): Promise<Record<string, number>> {
  const modules = ((await runNak(nakBin, 'cis_studienplan', creds, dataDir, lane)) as { modules?: { module_nr?: unknown; exam_semester?: unknown }[] } | null)?.modules
  if (!Array.isArray(modules)) throw new NakError('unavailable', 'Unerwartete Antwort von nak')
  const plan: Record<string, number> = {}
  for (const m of modules) if (typeof m.module_nr === 'string' && Number.isInteger(m.exam_semester)) plan[m.module_nr] = m.exam_semester as number
  return plan
}

/** Nur die Felder, die die App braucht – der Rest verlässt den Server nicht. */
function pick(m: NakModule): NakModule {
  return {
    module_nr: String(m.module_nr ?? ''),
    title: String(m.title ?? ''),
    grade: String(m.grade ?? ''),
    grade_value: typeof m.grade_value === 'number' ? m.grade_value : null,
    attempt: typeof m.attempt === 'number' ? m.attempt : undefined,
    status: String(m.status ?? ''),
    credits: m.credits ? String(m.credits) : undefined,
    entry_date: m.entry_date ? String(m.entry_date) : undefined,
    exam_date: m.exam_date ? String(m.exam_date) : undefined,
    recognized: m.recognized === true || undefined,
  }
}

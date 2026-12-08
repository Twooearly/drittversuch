export interface ApiModule {
  module_nr: string
  title: string
  grade: string
  grade_value?: number | null
  attempt?: number
  status: string
  credits?: string
  entry_date?: string
  /** „*“ im CIS: anerkannt – dafür gibt es kein Los */
  recognized?: boolean
}

export type TicketKind = 'grid3' | 'slot' | 'roulette'
export type Tier = 'jackpot' | 'win' | 'small' | 'niete'

export interface Ticket {
  id: string
  /** Modul + Versuch + Note – verhindert doppelte Lose */
  key: string
  moduleNr: string
  title: string
  /** Was auf dem Los steht: "1,3" oder ein Symbol */
  label: string
  gradeText: string
  value: number | null
  status: string
  credits: string
  attempt: number
  kind: TicketKind
  seed: number
  serial: string
  /** Felder für grid3 (9) */
  cells: string[]
  /** Walzen-Ergebnisse je Zug für slot; bei roulette ein Eintrag je Dreh (alle bis auf den letzten landen auf der III) */
  pulls: string[][]
  revealed: boolean[]
  pullsDone: number
  /** Packung aufgerissen – kann wie das Freirubbeln nur von nein zu ja wechseln */
  unwrapped?: boolean
  done: boolean
  createdAt: number
  doneAt?: number
  /** Eintragsdatum im CIS (ms), sofern bekannt */
  gradedAt?: number
  /** Nachgeholt: die Note stand schon beim ersten Login im CIS */
  backfill?: boolean
  demo?: boolean
  /** Vorher geschätzte Note; '' = übersprungen. Wird nur einmal gesetzt. */
  guess?: string
  /** Roulette mit ✓/✗-Note: gesetzte Farbe. Bestanden trifft sie, durchgefallen die andere. Wird nur einmal gesetzt. */
}

export interface Creds {
  user: string
  pass: string
}

export interface Settings {
  sound: boolean
  haptics: boolean
  /** Noten in der Übersicht ausblenden (z.B. wenn jemand mitschaut) */
  hideGrades?: boolean
  /** Beta für Testnutzer: Sammelheft statt Sammlung-Liste */
  heft?: boolean
}

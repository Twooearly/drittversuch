import path from 'node:path'
import { readJson, writeJson } from './store.ts'

/** Modul und Versuch, wie die App sie schickt */
export const COUNT_GROUP = /^[\w .,-]{1,60}\|\d{1,2}$/
/** Je Person und Gruppe ein anderer HMAC aus dem Sync-Schlüssel: verrät nicht, wer es ist, und verbindet keine Module */
export const COUNT_TOKEN = /^[0-9a-f]{64}$/

const MAX_GROUPS = 2000
const MAX_PER_GROUP = 400
const KEEP_MS = 180 * 86_400_000

interface Group {
  /** Haben das Los (in Reihenfolge des ersten Meldens) */
  got: string[]
  /** Haben es geöffnet; die Stelle ist der Platz */
  open: string[]
  at: number
}

export interface Count {
  got: number
  opened: number
  /** Platz beim Öffnen, 0 = noch nicht geöffnet */
  rank: number
}

/** Wie viele aus der Zenturie ein Los zu einem Prüfungstermin haben und wie viele es schon geöffnet haben. Keine Noten. */
export class Counts {
  private file: string
  private groups: Record<string, Group> = {}

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'counts.json')
  }

  async init(): Promise<void> {
    this.groups = await readJson(this.file, {})
    this.prune()
  }

  private prune(): void {
    const cutoff = Date.now() - KEEP_MS
    for (const [key, g] of Object.entries(this.groups)) if (g.at < cutoff) delete this.groups[key]
  }

  /** null = voll */
  async mark(group: string, token: string, opened: boolean): Promise<Count | null> {
    let g = Object.hasOwn(this.groups, group) ? this.groups[group] : undefined
    if (!g) {
      this.prune()
      if (Object.keys(this.groups).length >= MAX_GROUPS) return null
      g = this.groups[group] = { got: [], open: [], at: Date.now() }
    }
    let changed = false
    if (!g.got.includes(token)) {
      if (g.got.length >= MAX_PER_GROUP) return null
      g.got.push(token)
      changed = true
    }
    if (opened && !g.open.includes(token)) {
      g.open.push(token)
      changed = true
    }
    if (changed) await writeJson(this.file, this.groups)
    return { got: g.got.length, opened: g.open.length, rank: g.open.indexOf(token) + 1 }
  }
}

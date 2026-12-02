import path from 'node:path'
import type { NakModule } from './nak.ts'
import { readJson, writeJson } from './store.ts'

/** Ältere Noten aus einem Login gelten als Altbestand, nicht als frisch veröffentlicht */
const RELEASE_MAX_AGE_DAYS = 7

type Source = 'relay' | 'watcher'

/** Wie attemptOf in der App */
export function attemptOf(m: NakModule): number {
  return m.attempt || Number(/\((\d+)\.\s*Versuch\)/.exec(m.grade)?.[1] ?? 1)
}

function entryTime(text?: string): number | null {
  const hit = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec((text ?? '').trim())
  return hit ? new Date(Number(hit[3]), Number(hit[2]) - 1, Number(hit[1]), 12).getTime() : null
}

/**
 * Was alle mit dem Modul betrifft: eine Note im Erstversuch, nicht anerkannt, kein Transfermodul (die Arbeiten werden einzeln
 * bewertet). Ein Wiederholungstermin betrifft nur Einzelne und sagt nichts über die Noten der anderen.
 * Alles andere wird weder gemeldet noch als veröffentlicht vermerkt.
 */
export const announceable = (m: NakModule) => Boolean(m.module_nr && m.grade.trim() && !m.recognized && attemptOf(m) === 1 && !/^TM\d+$/i.test(m.module_nr))
/**
 * Ein Prüfungstermin: Modul und Datum (die performance_id im CIS ist je Person). Ohne Datum wie früher Modul und Versuch.
 * Ältere Einträge zählen nicht mehr: sie sind älter als RELEASE_MAX_AGE_DAYS.
 */
const keyOf = (m: NakModule) => `${m.module_nr}|${m.exam_date || attemptOf(m)}`

/**
 * Welche Modul-Versuche schon Noten haben, und wer das zuerst gemeldet hat: der Watcher (Betreiber-Account)
 * oder ein Login über das Relay. Nur Prüfungstermin (oder Modulnummer und Versuch), nie eine Note.
 */
export class Releases {
  private file: string
  private known: Record<string, Source> = {}

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'released.json')
  }

  async init(): Promise<void> {
    this.known = await readJson<Record<string, Source>>(this.file, {})
  }

  /** Relay: gibt die Module zurück, die hier zum ersten Mal mit einer frischen Note auftauchen, und merkt sie sich */
  async fromLogin(modules: NakModule[], now = Date.now()): Promise<NakModule[]> {
    const fresh: NakModule[] = []
    for (const m of modules) {
      if (!announceable(m) || keyOf(m) in this.known) continue
      const at = entryTime(m.entry_date)
      // Ohne Datum lässt sich alt und neu nicht trennen: lieber still bleiben
      if (at === null || now - at > RELEASE_MAX_AGE_DAYS * 86_400_000) continue
      this.known[keyOf(m)] = 'relay'
      fresh.push(m)
    }
    if (fresh.length) await writeJson(this.file, this.known)
    return fresh
  }

  /** Watcher: merkt sich die Note und sagt, ob ein Login sie schon gemeldet hat (dann nicht noch einmal melden) */
  fromWatcher(m: NakModule, fresh: boolean): boolean {
    if (!announceable(m)) return false
    const before = this.known[keyOf(m)]
    if (fresh || !before) this.known[keyOf(m)] = 'watcher'
    return fresh && before === 'relay'
  }

  save(): Promise<void> {
    return writeJson(this.file, this.known)
  }
}

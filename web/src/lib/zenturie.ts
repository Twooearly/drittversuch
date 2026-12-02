import { type Count, markCount } from './api'
import { getState } from './store'
import type { Ticket } from './types'
import { countToken } from './vault'

/**
 * Meldet anonym, dass man das Los hat (und ob man es geöffnet hat), und liefert den Stand der Zenturie.
 * Nur für frische Noten: nachgeholte und Probe-Lose zählen nicht. Fehler sind egal, dann gibt es eben keine Zahl.
 * shortcut: Gruppe ist Modul + Versuch, nicht der Prüfungstermin (den kennt das Los nicht); Passwortwechsel zählt doppelt.
 */
export async function count(t: Ticket, opened: boolean): Promise<Count | null> {
  const { vault, code } = getState()
  if (!vault || t.demo || t.backfill) return null
  const group = `${t.moduleNr}|${t.attempt}`
  try {
    return await markCount(group, await countToken(vault, group), opened, code)
  } catch {
    return null
  }
}

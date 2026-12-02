import type { ApiModule, Tier } from './types'

export const SCALE = ['1,0', '1,3', '1,7', '2,0', '2,3', '2,7', '3,0', '3,3', '3,7', '4,0', '5,0'] as const
export const SYMBOL_PASS = '✓'
export const SYMBOL_FAIL = '✗'

export function hasGrade(m: ApiModule): boolean {
  return (m.grade ?? '').trim() !== ''
}

export function numericValue(m: ApiModule): number | null {
  if (typeof m.grade_value === 'number') return m.grade_value
  const hit = /^(\d)[,.](\d)/.exec((m.grade ?? '').trim())
  return hit ? Number(`${hit[1]}.${hit[2]}`) : null
}

/** "5,0 (2.Versuch)" → "5,0", "Bestanden " → "bestanden" */
export function normalizeGrade(m: ApiModule): string {
  const v = numericValue(m)
  if (v !== null) return v.toFixed(1).replace('.', ',')
  return (m.grade ?? '')
    .replace(/\(.*?\)/g, '')
    .trim()
    .toLowerCase()
}

export function attemptOf(m: ApiModule): number {
  if (m.attempt && m.attempt > 0) return m.attempt
  const hit = /\((\d+)\.\s*Versuch\)/.exec(m.grade ?? '')
  return hit ? Number(hit[1]) : 1
}

export function gradeKey(m: ApiModule): string {
  return `${m.module_nr}|${attemptOf(m)}|${normalizeGrade(m)}`
}

export function isFailed(value: number | null, status: string): boolean {
  if (value !== null) return value > 4.0
  return /nicht|n\.\s*b/i.test(status)
}

/** Was auf dem Los steht */
export function labelOf(m: ApiModule): string {
  const v = numericValue(m)
  if (v !== null) return v.toFixed(1).replace('.', ',')
  return isFailed(null, m.status || m.grade) ? SYMBOL_FAIL : SYMBOL_PASS
}

export function tierOf(value: number | null, status: string): Tier {
  if (isFailed(value, status)) return 'niete'
  if (value === null) return 'win'
  if (value <= 1.3) return 'jackpot'
  if (value <= 2.7) return 'win'
  return 'small'
}

/**
 * Module mit Note, deren Schlüssel noch nicht bekannt ist; Anerkennungen zählen nicht. Das CIS zeigt je Modul nur den
 * neuesten Versuch: die Versuche davor waren durchgefallen und kommen als 5,0 dazu (sonst fehlt das Los, wer später einsteigt).
 */
export function newGrades(known: readonly string[], modules: readonly ApiModule[]): ApiModule[] {
  const seen = new Set(known)
  const out: ApiModule[] = []
  for (const m of modules) {
    if (!hasGrade(m) || m.recognized) continue
    const earlier = Array.from({ length: attemptOf(m) - 1 }, (_, i): ApiModule => ({ ...m, grade: '5,0', grade_value: 5, attempt: i + 1, status: 'nicht bestanden', entry_date: undefined }))
    for (const g of [...earlier, m]) {
      const k = gradeKey(g)
      if (seen.has(k)) continue
      seen.add(k)
      out.push(g)
    }
  }
  return out
}

/** Nach Credits gewichteter Schnitt der bestandenen Noten; null, solange keine zählt (ohne Credits oder ohne Zahl zählt nichts) */
export function average(tickets: readonly { value: number | null; status: string; credits: string }[]): number | null {
  let sum = 0
  let weight = 0
  for (const t of tickets) {
    const credits = Number(t.credits.replace(',', '.'))
    if (t.value === null || isFailed(t.value, t.status) || !(credits > 0)) continue
    sum += t.value * credits
    weight += credits
  }
  return weight ? sum / weight : null
}

/** Schätzung gegen echte Note: genau, eine Stufe daneben oder daneben; null = nicht geschätzt */
export function guessResult(guess: string | undefined, label: string): 'exact' | 'near' | 'off' | null {
  if (!guess) return null
  if (guess === label) return 'exact'
  const a = SCALE.indexOf(guess as (typeof SCALE)[number])
  const b = SCALE.indexOf(label as (typeof SCALE)[number])
  return a >= 0 && b >= 0 && Math.abs(a - b) === 1 ? 'near' : 'off'
}

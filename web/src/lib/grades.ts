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

/** Module mit Note, deren Schlüssel noch nicht bekannt ist; Anerkennungen zählen nicht */
export function newGrades(known: readonly string[], modules: readonly ApiModule[]): ApiModule[] {
  const seen = new Set(known)
  const out: ApiModule[] = []
  for (const m of modules) {
    if (!hasGrade(m) || m.recognized) continue
    const k = gradeKey(m)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(m)
  }
  return out
}

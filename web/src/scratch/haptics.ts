import { getState } from '../lib/store'

/** Vibration gibt es im Web nur auf Android; auf iOS passiert hier einfach nichts. */
export function buzz(pattern: number | number[]): void {
  if (!getState().settings.haptics) return
  try {
    navigator.vibrate?.(pattern)
  } catch {
    /* nicht verfügbar */
  }
}

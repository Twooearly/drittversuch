import { useEffect, useRef, useState } from 'preact/hooks'

/** Ab dieser Zugweite (px) wird beim Loslassen aktualisiert */
export const PULL_THRESHOLD = 70
const MAX_PULL = 110

/**
 * Runterziehen zum Aktualisieren – nur, wenn die Seite ganz oben steht.
 * Das native Neuladen ist per overscroll-behavior abgeschaltet; ein Seiten-Reload brächte hier ohnehin nichts.
 * Gibt die aktuelle Zugweite zurück; `busy` sperrt die Geste, solange schon aktualisiert wird.
 */
export function usePullToRefresh(onRefresh: () => void, busy = false): number {
  const [pull, setPull] = useState(0)
  const start = useRef<number | null>(null)
  const current = useRef(0)
  const blocked = useRef(busy)
  blocked.current = busy
  const refresh = useRef(onRefresh)
  refresh.current = onRefresh

  useEffect(() => {
    const down = (e: TouchEvent) => {
      // Wo selbst gewischt wird (Stapel), ist Runterziehen kein Aktualisieren
      if ((e.target as Element | null)?.closest?.('[data-no-pull]')) {
        start.current = null
        return
      }
      start.current = !blocked.current && window.scrollY <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null
    }
    const move = (e: TouchEvent) => {
      if (start.current === null) return
      const dy = e.touches[0].clientY - start.current
      // Widerstand: je weiter, desto zäher
      current.current = dy > 0 ? Math.min(MAX_PULL, dy * 0.5) : 0
      setPull(current.current)
    }
    const up = () => {
      if (start.current === null) return
      start.current = null
      const fire = current.current >= PULL_THRESHOLD
      current.current = 0
      setPull(0)
      if (fire) refresh.current()
    }
    addEventListener('touchstart', down, { passive: true })
    addEventListener('touchmove', move, { passive: true })
    addEventListener('touchend', up)
    addEventListener('touchcancel', up)
    return () => {
      removeEventListener('touchstart', down)
      removeEventListener('touchmove', move)
      removeEventListener('touchend', up)
      removeEventListener('touchcancel', up)
    }
  }, [])

  return pull
}

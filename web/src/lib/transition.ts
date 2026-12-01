export const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

type WithTransitions = Document & { startViewTransition?: (update: () => Promise<void>) => unknown }

let morphing = false

/** Läuft gerade ein Übergang, bei dem die Packung vom Stapel in die Mitte fliegt? (einmal abfragbar) */
export function takeMorph(): boolean {
  const was = morphing
  morphing = false
  return was
}

/**
 * Zu einer anderen Ansicht wechseln. Wo der Browser View Transitions kann (Safari 18, Chrome), fliegt dabei jedes
 * Element mit `view-transition-name: pack` von seiner alten an die neue Stelle; sonst wird einfach umgeschaltet.
 */
export function go(hash: string): void {
  const doc = document as WithTransitions
  if (calm || !doc.startViewTransition || location.hash === hash) {
    location.hash = hash
    return
  }
  morphing = true
  doc.startViewTransition(
    () =>
      new Promise<void>((resolve) => {
        // Preact zeichnet in einem Microtask nach dem hashchange; danach steht die neue Ansicht
        addEventListener('hashchange', () => setTimeout(resolve, 0), { once: true })
        setTimeout(resolve, 400)
        location.hash = hash
      }),
  )
}

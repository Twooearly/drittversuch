import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { BackIcon } from '../components/icons'
import { HeftPage, filled, pageTitle } from '../components/Heft'
import { average } from '../lib/grades'
import { heftPages } from '../lib/heft'
import { useStore } from '../lib/store'
import { go, takeMorph } from '../lib/transition'
import { T } from '../texte'

/** Ab so viel px seitlichem Wischen wird umgeblättert */
const SWIPE = 50
/** Ab dieser Breite liegt das Heft als Doppelseite offen (quer, Tablet) */
const SPREAD = '(min-width: 40rem)'

interface Side {
  title: string
  node: ComponentChildren
}

/** Ein Blatt: vorn die rechte Seite, hinten (nach dem Umblättern links) die nächste; schmal bleibt die Rückseite leer */
interface Sheet {
  front: Side
  back: Side | null
}

function useMedia(query: string): boolean {
  const [hit, setHit] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query)
    const on = () => setHit(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return hit
}

/** Beta: das Sammelheft zum Durchblättern. Blatt 0 ist der Umschlag, danach eine Seite je Semester. */
export function Book() {
  const { catalog, plan, tickets, settings } = useStore()
  const hidden = !!settings.hideGrades
  const wide = useMedia(SPREAD)
  const pages = heftPages(catalog, plan, tickets)
  const slots = pages.flatMap((p) => p.slots)
  const schnitt = average(tickets.filter((t) => t.done && !t.demo))

  const cover: Side = {
    title: T.heft.titel,
    node: (
      <div class="book-cover">
        <p class="font-display text-4xl leading-none">{T.heft.titel}</p>
        <p class="mt-4 font-display text-2xl">{T.heft.stand(filled(slots), slots.length)}</p>
        {!hidden && schnitt !== null && <p class="mt-1 font-bold">{T.start.schnitt(schnitt.toFixed(2).replace('.', ','))}</p>}
        <p class="mt-8 text-sm font-bold opacity-70">{T.heft.blaettern}</p>
      </div>
    ),
  }
  const sides: Side[] = pages.map((page) => ({ title: pageTitle(page), node: <HeftPage page={page} hidden={hidden} /> }))
  // Doppelseite: Umschlag innen leer, danach je Blatt zwei Seiten
  const sheets: Sheet[] = wide
    ? [{ front: cover, back: null }, ...Array.from({ length: Math.ceil(sides.length / 2) }, (_, k) => ({ front: sides[2 * k], back: sides[2 * k + 1] ?? null }))]
    : [cover, ...sides].map((front) => ({ front, back: null }))
  const n = sheets.length
  // Steht auf der Rückseite des letzten Blatts noch eine Seite, darf man auch das umschlagen
  const last = wide && sheets[n - 1].back ? n : n - 1

  const [want, setAt] = useState(0)
  // Beim Drehen zwischen Hoch- und Querformat ändert sich die Zahl der Blätter
  const at = Math.min(want, last)
  // Das Blatt, das sich zuletzt gedreht hat (vorwärts wie rückwärts): es liegt oben, bis es angekommen ist
  const [moving, setMoving] = useState(-1)
  const turn = (i: number) => {
    const to = Math.max(0, Math.min(last, i))
    if (to === at) return
    setMoving(to > at ? to - 1 : to)
    setAt(to)
  }
  const start = useRef<{ x: number; y: number } | null>(null)
  // Der Übergang von der Startseite gilt nur dem Umschlag, nicht dem nächsten Los
  useEffect(() => void takeMorph(), [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') turn(at + 1)
      if (e.key === 'ArrowLeft') turn(at - 1)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })

  // Nur Blätter rund um die offene Seite füllen: alle Packungen auf einmal machen das Öffnen und Blättern zäh
  const near = (i: number) => i >= at - 2 && i <= at + 1
  const right = sheets[at]?.front
  const left = sheets[at - 1]?.back
  // Zugeklappt liegt das Heft in der Mitte, aufgeschlagen rückt es nach rechts (Doppelseite)
  const shift = !wide ? 0 : at === 0 ? -50 : at === n ? 50 : 0

  return (
    <div class={`screen book-screen ${wide ? 'is-spread' : ''}`}>
      <header class="flex items-center justify-between pb-3 text-white">
        <a
          href="#/"
          class="icon-btn icon-btn-lg -ml-2"
          aria-label={T.heft.zurueck}
          title={T.heft.zurueck}
          onClick={(e) => {
            e.preventDefault()
            go('#/')
          }}
        >
          <BackIcon />
        </a>
        <span class="font-bold">{[left?.title, right?.title].filter(Boolean).join(' · ')}</span>
        <span class="w-10" />
      </header>

      <div class="book-clip flex-1">
        <div
          class="book"
          style={{ transform: `translateX(${shift}%)` }}
          onPointerDown={(e) => (start.current = { x: e.clientX, y: e.clientY })}
          onPointerUp={(e) => {
            const s = start.current
            start.current = null
            if (!s) return
            const dx = e.clientX - s.x
            // Nur deutlich seitliches Wischen blättert, senkrecht scrollt die Seite
            if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(e.clientY - s.y)) turn(at + (dx < 0 ? 1 : -1))
          }}
        >
          {sheets.map((sheet, i) => {
            const turned = i < at
            // Das drehende Blatt liegt oben, sonst verschwände es hinter dem nächsten (vorwärts) oder dem vorigen (rückwärts)
            const z = i === moving ? n + 1 : turned ? i : n - i
            return (
              <div key={i} class={`book-leaf ${i === 0 ? 'is-cover' : ''}`} style={{ zIndex: z, transform: turned ? 'rotateY(-180deg)' : 'none' }}>
                {/* Der Umschlag wächst aus dem Mini-Heft auf der Startseite (und schrumpft zurück) */}
                <div class="book-face" style={i === 0 && at === 0 ? { viewTransitionName: 'heft' } : undefined} aria-hidden={i !== at} inert={i !== at}>
                  {near(i) && sheet.front.node}
                </div>
                <div class={`book-face is-back ${sheet.back ? '' : 'is-blank'}`} aria-hidden={i !== at - 1} inert={i !== at - 1}>
                  {near(i) && sheet.back?.node}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <nav class="mt-3 flex items-center justify-between text-white">
        <button type="button" class="btn btn-sm" disabled={at === 0} onClick={() => turn(at - 1)}>
          ‹ {T.heft.zurueckBlaettern}
        </button>
        <span class="text-sm font-bold">{T.heft.seite(at + 1, last + 1)}</span>
        <button type="button" class="btn btn-sm" disabled={at === last} onClick={() => turn(at + 1)}>
          {T.heft.weiter} ›
        </button>
      </nav>
    </div>
  )
}

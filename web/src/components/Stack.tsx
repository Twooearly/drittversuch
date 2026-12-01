import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { isWrapped } from '../lib/tickets'
import { go } from '../lib/transition'
import type { Ticket } from '../lib/types'
import { buzz } from '../scratch/haptics'
import { KIND_NAME } from '../screens/TicketScreen'
import { calm, PackMini } from './Pack'

/** So viel Weg (px) blättert um ein Los weiter */
const STEP = 190
/** Ab hier (px) ist es Blättern und kein Antippen mehr */
const SLOP = 8
/** So viele Lose lugen hinter dem vordersten hervor; alle weiteren liegen deckungsgleich unter dem letzten davon */
const BEHIND = 2
const TILT = [0, 2.2, -2.6]

const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const mod = (a: number, n: number) => ((a % n) + n) % n

/** Lage eines ruhenden Loses in der Tiefe d (0 = vorn) */
function slot(d: number) {
  const x = Math.min(BEHIND, Math.max(0, d))
  const i = Math.min(BEHIND - 1, Math.floor(x))
  return { y: x * 12, tilt: lerp(TILT[i], TILT[i + 1], x - i), scale: 1 - x * 0.03, shade: 1 - x * 0.08 }
}

// Überlebt das Öffnen eines Loses: danach liegt der Stapel noch an derselben Stelle
let lastId = ''
let lastIndex = 0

function when(ts?: number): string {
  return ts ? new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''
}

function badgeOf(t: Ticket): string {
  if (t.revealed.some(Boolean) || t.pullsDone > 0) return 'ANGERUBBELT'
  return t.backfill ? 'NACHGEHOLT' : 'NEU'
}

/** Ungerubbelte Lose als Stapel. Wischen blättert endlos im Kreis: hoch schiebt das vorderste hinten unter den Stapel, runter holt das hinterste nach vorn. Antippen öffnet. */
export function Stack({ tickets }: { tickets: Ticket[] }) {
  const last = tickets.length - 1
  const clamp = (n: number) => Math.max(0, Math.min(last, n))
  const [index, setIndex] = useState(() => {
    const i = tickets.findIndex((t) => t.id === lastId)
    return clamp(i >= 0 ? i : lastIndex)
  })
  const current = clamp(index)
  const top = tickets[current]
  const cards = useRef(new Map<number, HTMLDivElement>())
  const s = useRef({ pos: current, id: top.id, down: false, moved: false, pointer: 0, y0: 0, pos0: 0, lastY: 0, lastT: 0, v: 0, frame: 0, shown: current })

  const paint = () => {
    const { pos } = s.current
    const n = tickets.length
    cards.current.forEach((el, i) => {
      const rel = mod(i - pos, n)
      // Zwischen hinterstem Platz und vorn ist das Los unterwegs: u = 0 vorn, 1 hinten angekommen
      const u = n > 1 && rel > n - 1 ? n - rel : 0
      const a = slot(u ? 0 : rel)
      const b = slot(n - 1)
      const arc = Math.sin(Math.PI * u)
      const y = lerp(a.y, b.y, u)
      const tilt = lerp(a.tilt, b.tilt, u) - arc * 4
      // Am Scheitel ist es über dem Stapel ganz frei, dort wechselt es von vorn nach hinten
      el.style.transform = `translateY(${y}px) translateY(${-arc * 94}%) rotate(${tilt}deg) scale(${lerp(a.scale, b.scale, u) - arc * 0.2})`
      el.style.zIndex = String(u ? (u < 0.5 ? 1001 : 0) : 1000 - Math.round(rel * 10))
      const shade = lerp(a.shade, b.shade, u)
      el.style.filter = shade < 0.998 ? `brightness(${shade})` : ''
    })
  }

  const setPos = (pos: number) => {
    const st = s.current
    st.pos = pos
    const i = mod(Math.round(pos), tickets.length)
    if (i !== st.shown) {
      st.shown = i
      buzz(6)
      setIndex(i)
    }
    paint()
  }

  const settle = (target: number) => {
    const st = s.current
    cancelAnimationFrame(st.frame)
    const from = st.pos
    const to = target
    if (calm) {
      setPos(to)
      return
    }
    const t0 = performance.now()
    const ms = 260 + Math.min(4, Math.abs(to - from)) * 110
    const step = (now: number) => {
      const k = Math.max(0, Math.min(1, (now - t0) / ms))
      setPos(from + (to - from) * (1 - Math.pow(1 - k, 3)))
      if (k < 1) st.frame = requestAnimationFrame(step)
    }
    st.frame = requestAnimationFrame(step)
  }

  // Neue oder fertige Lose verschieben die Reihenfolge: beim selben Los bleiben
  useLayoutEffect(() => {
    const st = s.current
    const moved = tickets.findIndex((t) => t.id === st.id)
    const i = clamp(moved >= 0 ? moved : st.shown)
    cancelAnimationFrame(st.frame)
    st.down = false
    st.pos = st.shown = i
    st.id = tickets[i].id
    setIndex(i)
    paint()
  }, [tickets.map((t) => t.id).join()])

  // Nach jedem Zeichnen: neu dazugekommene Karten an ihren Platz
  useLayoutEffect(() => {
    paint()
    s.current.id = top.id
    lastId = top.id
    lastIndex = current
  })
  useEffect(() => () => cancelAnimationFrame(s.current.frame), [])

  const down = (e: PointerEvent) => {
    const st = s.current
    st.moved = false
    if (!last || !e.isPrimary || e.button !== 0) return
    cancelAnimationFrame(st.frame)
    Object.assign(st, { down: true, pointer: e.pointerId, y0: e.clientY, pos0: st.pos, lastY: e.clientY, lastT: e.timeStamp, v: 0 })
  }
  const move = (e: PointerEvent) => {
    const st = s.current
    if (!st.down || e.pointerId !== st.pointer) return
    const dy = e.clientY - st.y0
    if (!st.moved) {
      if (Math.abs(dy) < SLOP) return
      st.moved = true
      // Erst jetzt festhalten, sonst käme beim Antippen kein Klick beim Link an
      ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    }
    const dt = Math.max(1, e.timeStamp - st.lastT)
    st.v = st.v * 0.4 + ((e.clientY - st.lastY) / dt) * 0.6
    st.lastY = e.clientY
    st.lastT = e.timeStamp
    setPos(st.pos0 - dy / STEP)
  }
  const up = (e: PointerEvent) => {
    const st = s.current
    if (!st.down || e.pointerId !== st.pointer) return
    st.down = false
    const v = e.timeStamp - st.lastT > 80 ? 0 : st.v
    const from = Math.round(st.pos0)
    const d = st.pos - st.pos0
    // Ein knappes Drittel des Wegs genügt zum Weiterblättern
    let target = Math.round(st.pos + Math.sign(d) * 0.2 - (v * 45) / STEP)
    // Ein kurzer, schneller Wisch blättert immer mindestens um eins
    if (st.moved && target === from && Math.abs(v) > 0.3) target = from - Math.sign(v)
    settle(target)
  }
  const key = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!d || !last) return
    e.preventDefault()
    settle(Math.round(s.current.pos) + d)
  }

  const wrapped = isWrapped(top)
  // Nur was man sehen kann: die vorderen und die zwei, die gerade nach hinten wandern
  const n = tickets.length
  const visible = [...new Set([-2, -1, 0, 1, 2, 3, 4].map((d) => mod(current + d, n)))].sort((a, b) => a - b)
  const sub = top.backfill && top.gradedAt ? `eingetragen am ${when(top.gradedAt)}` : top.demo ? 'Probe-Los' : ''

  return (
    <div onKeyDown={key}>
      <div
        class={`deck ${last ? 'is-swipe' : ''}`}
        style={{ '--behind': Math.min(BEHIND, last) }}
        data-no-pull={last ? '' : undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        {visible.map((i) => {
          const t = tickets[i]
          const front = i === current
          return (
            <div
              key={t.id}
              class={`deck-card ${front ? 'is-front' : ''}`}
              aria-hidden={!front}
              ref={(el) => {
                if (el) cards.current.set(i, el)
                else cards.current.delete(i)
              }}
            >
              <a
                href={`#/los/${t.id}`}
                class="deck-link"
                draggable={false}
                tabIndex={front ? 0 : -1}
                aria-label={`${isWrapped(t) ? 'Packung öffnen' : 'Weiterrubbeln'}: ${t.title}`}
                onClick={(e) => {
                  e.preventDefault()
                  if (!s.current.moved) go(`#/los/${t.id}`)
                }}
              >
                {isWrapped(t) ? (
                  <PackMini ticket={t} name={front} />
                ) : (
                  <div class={`ticket-mini ticket-${t.kind}`}>
                    <p class="font-display text-lg leading-none">{KIND_NAME[t.kind]}</p>
                    <p class="deck-title">{t.title}</p>
                    <p class="mt-1 text-xs opacity-80">{t.moduleNr}</p>
                    <span class="ticket-mini-cta">Jetzt rubbeln ›</span>
                  </div>
                )}
                <span class="badge badge-secondary absolute -top-2 -right-2 font-bold shadow">{badgeOf(t)}</span>
              </a>
            </div>
          )
        })}
      </div>
      {last > 0 && (
        <p class="deck-count" aria-live="polite">
          {current + 1} von {n}
        </p>
      )}
      <p class="pack-cta">{wrapped ? 'Antippen und aufreißen ›' : 'Antippen und weiterrubbeln ›'}</p>
      <p class="pack-sub">{sub}&nbsp;</p>
    </div>
  )
}

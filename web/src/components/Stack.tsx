import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { isWrapped } from '../lib/tickets'
import { go } from '../lib/transition'
import type { Ticket } from '../lib/types'
import { buzz } from '../scratch/haptics'
import { KIND_NAME } from '../screens/TicketScreen'
import { calm, PackMini } from './Pack'

/** So viel Weg (px) blättert um ein Los weiter */
const STEP = 120
/** Ab hier (px) ist es Blättern und kein Antippen mehr */
const SLOP = 8
/** So viele Lose lugen hinter dem vordersten hervor */
const BEHIND = 2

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

function Chevron({ up }: { up?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={up ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
    </svg>
  )
}

/** Ungerubbelte Lose als Stapel. Hochwischen blättert zum nächsten, runterwischen zurück; Antippen öffnet das vorderste. */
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
    cards.current.forEach((el, i) => {
      const rel = i - pos
      const tilt = i % 2 ? 2.2 : -2.4
      if (rel < 0) {
        // Weggeblättert: nach oben raus
        el.style.transform = `translateY(${rel * 85}%) rotate(${rel * 5}deg)`
        el.style.opacity = String(Math.max(0, Math.min(1, 1.6 + rel * 1.7)))
      } else {
        el.style.transform = `translateY(${rel * 0.75}rem) rotate(${tilt * Math.min(1, rel)}deg) scale(${1 - rel * 0.03})`
        el.style.opacity = String(Math.max(0, Math.min(1, BEHIND + 1 - rel)))
      }
      el.style.filter = rel > 0.02 ? `brightness(${1 - Math.min(rel, 3) * 0.08})` : ''
    })
  }

  const setPos = (pos: number) => {
    const st = s.current
    st.pos = pos
    const i = clamp(Math.round(pos))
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
    const to = clamp(target)
    if (calm) {
      setPos(to)
      return
    }
    const t0 = performance.now()
    const ms = 240 + Math.min(3, Math.abs(to - from)) * 50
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
    const raw = st.pos0 - dy / STEP
    // An den Enden zäh
    setPos(raw < 0 ? raw * 0.25 : raw > last ? last + (raw - last) * 0.25 : raw)
  }
  const up = (e: PointerEvent) => {
    const st = s.current
    if (!st.down || e.pointerId !== st.pointer) return
    st.down = false
    const v = e.timeStamp - st.lastT > 80 ? 0 : st.v
    const from = Math.round(st.pos0)
    let target = Math.round(st.pos - (v * 45) / STEP)
    // Ein kurzer, schneller Wisch blättert immer mindestens um eins
    if (st.moved && target === from && Math.abs(v) > 0.3) target = from - Math.sign(v)
    settle(target)
  }
  const key = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!d || !last) return
    e.preventDefault()
    settle(s.current.shown + d)
  }

  const wrapped = isWrapped(top)
  const from = Math.max(0, current - 2)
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
        {tickets.slice(from, current + BEHIND + 3).map((t, k) => {
          const i = from + k
          const front = i === current
          return (
            <div
              key={t.id}
              class={`deck-card ${front ? 'is-front' : ''}`}
              style={{ zIndex: 100 - k }}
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
        <div class="deck-nav">
          <button type="button" class="icon-btn" aria-label="Voriges Los" disabled={current === 0} onClick={() => settle(s.current.shown - 1)}>
            <Chevron up />
          </button>
          <span aria-live="polite">
            {current + 1} von {tickets.length}
          </span>
          <button type="button" class="icon-btn" aria-label="Nächstes Los" disabled={current === last} onClick={() => settle(s.current.shown + 1)}>
            <Chevron />
          </button>
        </div>
      )}
      <p class="pack-cta">{wrapped ? 'Antippen und aufreißen ›' : 'Antippen und weiterrubbeln ›'}</p>
      <p class="pack-sub">{sub}&nbsp;</p>
    </div>
  )
}

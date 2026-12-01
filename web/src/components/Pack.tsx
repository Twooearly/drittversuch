import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Ticket, TicketKind } from '../lib/types'
import { sfx, scratchSound } from '../scratch/audio'
import { ensurePackFoil, FLAKE_COLORS } from '../scratch/foil'
import { buzz } from '../scratch/haptics'
import { fx } from '../scratch/particles'
import { PACK_VARS } from './packShape'

/** Lage der senkrechten Reißnaht (Anteil der Breite, auch als --seam im CSS) und ihre Zacken */
export const SEAM = 0.82
const TEETH = 26
const AMP = 2
/** Ab diesem Anteil reißt die Packung beim Loslassen ganz auf, darunter schnappt sie zurück */
const COMMIT = 0.85
/** So weit (px) darf der Finger links bzw. rechts der Naht ansetzen und abweichen */
const GRAB = 38
const SLIP = 70

export const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Farbe des Loses, das im Riss hervorblitzt */
const INSIDE: Record<TicketKind, string> = { grid3: '#ffd400', slot: '#ff8ad1' }

/** Versatz der Zackenlinie auf Höhe y (0–1) in px */
function zig(x: number): number {
  const f = x * TEETH
  const k = Math.min(TEETH - 1, Math.floor(f))
  const t = f - k
  const at = (i: number) => (i % 2 ? AMP : -AMP)
  return at(k) * (1 - t) + at(k + 1) * t
}

const pt = (y: number, off: number) => `calc(${SEAM * 100}% + ${off.toFixed(2)}px) ${(y * 100).toFixed(3)}%`

/** Umriss des rechten Streifens zwischen y0 und y1, links an der Zackenlinie */
function stripShape(y0: number, y1: number): string {
  if (y1 - y0 <= 0) return 'polygon(0 0, 0 0, 0 0)'
  const pts = [`100% ${y0 * 100}%`, `100% ${y1 * 100}%`, pt(y1, zig(y1))]
  for (let k = TEETH; k >= 0; k--) {
    const y = k / TEETH
    if (y > y0 && y < y1) pts.push(pt(y, k % 2 ? AMP : -AMP))
  }
  pts.push(pt(y0, zig(y0)))
  return `polygon(${pts.join(', ')})`
}

/** Der Rest der Packung links der Naht, passgenau zum Streifen */
const BODY_SHAPE = (() => {
  const pts: string[] = []
  for (let k = 0; k <= TEETH; k++) pts.push(pt(k / TEETH, k % 2 ? AMP : -AMP))
  return `polygon(${[...pts, '0% 100%', '0% 0%'].join(', ')})`
})()

const VARS = { ...PACK_VARS, '--seam': `${SEAM * 100}%` }

/** Modul und Nummer, direkt auf die Folie gedruckt */
function Print({ ticket }: { ticket: Ticket }) {
  return (
    <div class="pack-print">
      <p class="pack-title">{ticket.title}</p>
      <p class="pack-meta">{ticket.moduleNr}</p>
    </div>
  )
}

/** Goldfolie mit dunkler Kontur; die Naht ist nur auf Teilen zu sehen, die sie tragen */
function Foil({ perf, children }: { perf?: boolean; children?: ComponentChildren }) {
  return (
    <>
      <div class="pack-gold" />
      {perf && <span class="pack-perf" />}
      {children}
    </>
  )
}

/** Die Packung auf dem Stapel (ohne Logik) */
export function PackMini({ ticket, name }: { ticket?: Ticket; name?: boolean }) {
  ensurePackFoil()
  return (
    <div class="pack" style={{ ...VARS, ...(name ? { viewTransitionName: 'pack' } : {}) }}>
      <div class="pack-foil">
        <Foil perf={!!ticket} />
      </div>
      {ticket && <Print ticket={ticket} />}
    </div>
  )
}

interface UnwrapProps {
  ticket: Ticket
  /** Die Packung ist eben vom Stapel hierher geflogen (dann kein eigenes Aufploppen) */
  morphed: boolean
  /** Naht ist durch: Los als ausgepackt speichern und aus der Packung (Lage auf dem Schirm) ziehen */
  onOpen: (pack: DOMRect) => void
  onBack: () => void
}

/** Große Packung zum Aufreißen: dem Finger entlang der Naht folgen, ab 85 % reißt sie ganz auf */
export function Unwrap({ ticket, morphed, onOpen, onBack }: UnwrapProps) {
  ensurePackFoil()
  const pack = useRef<HTMLDivElement>(null)
  const rest = useRef<HTMLDivElement>(null)
  const torn = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [tearing, setTearing] = useState(false)
  const [nudge, setNudge] = useState(0)
  const [dir, setDir] = useState(1)
  const s = useRef({ grip: false, dir: 1, amount: 0, box: null as DOMRect | null, lastY: 0, lastT: 0, flakeAt: 0, buzzAt: 0, frame: 0, back: 0, done: false })

  const paint = () => {
    const st = s.current
    st.frame = 0
    const a = st.amount
    const r = rest.current
    const t = torn.current
    if (!r || !t) return
    const pivot = st.dir === 1 ? a : 1 - a
    r.style.clipPath = st.dir === 1 ? stripShape(a, 1) : stripShape(0, 1 - a)
    t.style.clipPath = st.dir === 1 ? stripShape(0, a) : stripShape(1 - a, 1)
    t.style.transformOrigin = `${SEAM * 100}% ${pivot * 100}%`
    // Der abgerissene Teil biegt sich um die Rissstelle nach rechts weg
    t.style.transform = `rotate(${(st.dir * 20 * Math.pow(a, 0.8)).toFixed(2)}deg) translateX(${(a * 5).toFixed(1)}px)`
  }
  const schedule = () => {
    if (!s.current.frame) s.current.frame = requestAnimationFrame(paint)
  }

  useEffect(() => {
    paint()
    return () => {
      cancelAnimationFrame(s.current.frame)
      cancelAnimationFrame(s.current.back)
      scratchSound(0)
    }
  }, [])

  const finish = () => {
    const st = s.current
    if (st.done) return
    st.done = true
    st.grip = false
    cancelAnimationFrame(st.back)
    st.amount = 1
    paint()
    scratchSound(0)
    sfx.rip()
    buzz([18, 40, 30])
    const box = pack.current?.getBoundingClientRect()
    if (box) fx.burst(box.left + box.width * SEAM, box.top + box.height / 2, FLAKE_COLORS.gold, 26)
    setOpen(true)
    if (box) onOpen(box)
  }

  /** Zu früh losgelassen: der Streifen legt sich wieder an */
  const snapBack = () => {
    const st = s.current
    const from = st.amount
    if (from <= 0) return
    const t0 = performance.now()
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 260)
      st.amount = from * Math.pow(1 - k, 3)
      paint()
      if (k < 1 && !st.grip) st.back = requestAnimationFrame(step)
      else if (k >= 1) setTearing(false)
    }
    st.back = requestAnimationFrame(step)
    buzz(8)
  }

  const letGo = () => {
    const st = s.current
    if (!st.grip) return
    st.grip = false
    scratchSound(0)
    if (st.amount >= COMMIT) finish()
    else snapBack()
  }

  const down = (e: PointerEvent) => {
    const st = s.current
    if (st.done) return
    if (calm) {
      finish()
      return
    }
    const box = pack.current!.getBoundingClientRect()
    const at = (e.clientY - box.top) / box.height
    const dx = e.clientX - (box.left + box.width * SEAM)
    // Ansetzen nur an der Naht, und zwar an einem ihrer Enden (bzw. dort, wo der Riss schon ist)
    const nearEnd = st.amount > 0 ? Math.abs((st.dir === 1 ? at : 1 - at) - st.amount) < 0.3 : at < 0.3 || at > 0.7
    if (Math.abs(dx) > GRAB || !nearEnd) {
      setNudge((n) => n + 1)
      return
    }
    cancelAnimationFrame(st.back)
    if (st.amount <= 0) {
      st.dir = at < 0.5 ? 1 : -1
      setDir(st.dir)
    }
    st.grip = true
    st.box = box
    st.lastY = e.clientY
    st.flakeAt = e.clientY
    st.lastT = performance.now()
    pack.current!.setPointerCapture?.(e.pointerId)
    setTearing(true)
  }

  const move = (e: PointerEvent) => {
    const st = s.current
    if (!st.grip || !st.box) return
    const box = st.box
    if (Math.abs(e.clientX - (box.left + box.width * SEAM)) > SLIP) {
      letGo()
      return
    }
    const at = (e.clientY - box.top) / box.height
    const f = Math.max(0, Math.min(1, st.dir === 1 ? at : 1 - at))
    const now = performance.now()
    const speed = Math.abs(e.clientY - st.lastY) / Math.max(1, now - st.lastT)
    st.lastY = e.clientY
    st.lastT = now
    // Nur zusammenhängend weiterreißen – wer vorne neu ansetzt, kommt nicht weiter
    if (f > st.amount && f - st.amount < 0.4) {
      st.amount = f
      scratchSound(Math.max(0.5, speed * 1.4))
      if (Math.abs(e.clientY - st.flakeAt) > 14) {
        st.flakeAt = e.clientY
        fx.flakes(box.left + box.width * SEAM, e.clientY, 2, FLAKE_COLORS.gold)
      }
      if (st.amount - st.buzzAt > 0.1) {
        st.buzzAt = st.amount
        buzz(5)
      }
      schedule()
      if (st.amount >= 0.97) finish()
    } else scratchSound(0)
  }

  useEffect(() => {
    if (!nudge) return
    buzz(12)
    const el = pack.current
    el?.classList.remove('is-nudge')
    void el?.offsetWidth
    el?.classList.add('is-nudge')
  }, [nudge])

  return (
    <>
    {/* Eigene Ebene: beim Öffnen liegt das Los zwischen Hintergrund und Packung */}
    <div class={`unwrap-backdrop ${open ? 'is-open' : ''}`} />
    <div class={`unwrap ${open ? 'is-open' : ''}`}>
      <header class="unwrap-head">
        <button type="button" class="btn btn-ghost btn-sm px-2 text-white" onClick={onBack}>
          ‹ Lose
        </button>
      </header>
      <div class="unwrap-stage">
        <div
          ref={pack}
          class={`pack pack-big ${morphed ? '' : 'is-pop'} ${tearing ? 'is-tearing' : ''} ${dir === -1 ? 'is-up' : ''}`}
          style={{ ...VARS, viewTransitionName: open ? 'none' : 'pack', '--dir': dir }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={letGo}
          onPointerCancel={letGo}
          aria-hidden="true"
        >
          <div class="pack-inside" style={{ '--inside': INSIDE[ticket.kind] }} />
          <div class="pack-body">
            {/* Geschlossen liegt die ganze Folie unter dem Streifen, sonst schiene die Naht als Haarriss durch */}
            <div class="pack-foil" style={{ clipPath: tearing || open ? BODY_SHAPE : 'none' }}>
              <Foil />
            </div>
            <Print ticket={ticket} />
          </div>
          <div class="pack-strip">
            <div ref={rest} class="pack-foil">
              <Foil perf />
            </div>
            <div ref={torn} class="pack-foil">
              <Foil perf />
            </div>
          </div>
          <span class="pack-guide" />
        </div>
        <p class="unwrap-hint" key={nudge}>
          {calm ? 'Antippen zum Öffnen' : 'Rechts an der Naht entlang aufreißen'}
        </p>
        <button type="button" class="sr-only" onClick={finish}>
          Packung öffnen
        </button>
      </div>
    </div>
    </>
  )
}

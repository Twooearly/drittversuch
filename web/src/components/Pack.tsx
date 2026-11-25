import { useEffect, useRef, useState } from 'preact/hooks'
import type { Ticket, TicketKind } from '../lib/types'
import { sfx, scratchSound } from '../scratch/audio'
import { ensurePackFoil, FLAKE_COLORS } from '../scratch/foil'
import { buzz } from '../scratch/haptics'
import { fx } from '../scratch/particles'

/** Lage der Reißnaht (Anteil der Höhe) und ihre Zacken */
const SEAM = 0.19
const TEETH = 22
const AMP = 3.5
/** Ab diesem Anteil reißt die Packung beim Loslassen ganz auf, darunter schnappt sie zurück */
const COMMIT = 0.85
/** So weit (px) darf der Finger über bzw. unter der Naht ansetzen und abweichen */
const GRAB = 38
const SLIP = 70

const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Farbe des Loses, das im Riss hervorblitzt */
const INSIDE: Record<TicketKind, string> = { grid3: '#ffd400', pair: '#37b6ff', slot: '#ff8ad1' }

/** Versatz der Zackenlinie an Stelle x (0–1) in px */
function zig(x: number): number {
  const f = x * TEETH
  const k = Math.min(TEETH - 1, Math.floor(f))
  const t = f - k
  const at = (i: number) => (i % 2 ? AMP : -AMP)
  return at(k) * (1 - t) + at(k + 1) * t
}

const pt = (x: number, off: number) => `${(x * 100).toFixed(3)}% calc(${SEAM * 100}% + ${off.toFixed(2)}px)`

/** Umriss des oberen Streifens zwischen x0 und x1, unten an der Zackenlinie */
function capShape(x0: number, x1: number): string {
  if (x1 - x0 <= 0) return 'polygon(0 0, 0 0, 0 0)'
  const pts = [`${x0 * 100}% 0%`, `${x1 * 100}% 0%`, pt(x1, zig(x1))]
  for (let k = TEETH; k >= 0; k--) {
    const x = k / TEETH
    if (x > x0 && x < x1) pts.push(pt(x, k % 2 ? AMP : -AMP))
  }
  pts.push(pt(x0, zig(x0)))
  return `polygon(${pts.join(', ')})`
}

/** Der Rest der Packung unter der Naht, passgenau zum Streifen */
const BODY_SHAPE = (() => {
  const pts: string[] = []
  for (let k = 0; k <= TEETH; k++) pts.push(pt(k / TEETH, k % 2 ? AMP : -AMP))
  return `polygon(${[...pts, '100% 100%', '0% 100%'].join(', ')})`
})()

function Sticker({ ticket }: { ticket: Ticket }) {
  return (
    <div class="pack-sticker">
      <p class="pack-brand font-display">NAKLOS</p>
      <p class="pack-title">{ticket.title}</p>
      <p class="pack-meta">
        Modul {ticket.moduleNr}
        {ticket.demo ? ' · Probe-Los' : ''}
      </p>
      <p class="pack-small">Inhalt: 1 Rubbellos · Note inklusive</p>
    </div>
  )
}

function Perforation() {
  return (
    <>
      <span class="pack-perf" />
      <span class="pack-perf-label">hier aufreißen</span>
    </>
  )
}

/** Die Packung auf dem Stapel (ohne Logik) */
export function PackMini({ ticket, name }: { ticket?: Ticket; name?: boolean }) {
  ensurePackFoil()
  return (
    <div class="pack" style={name ? { viewTransitionName: 'pack' } : undefined}>
      <div class="pack-foil crimp-top crimp-bottom">
        {ticket && (
          <>
            <Perforation />
            <Sticker ticket={ticket} />
          </>
        )}
      </div>
    </div>
  )
}

interface UnwrapProps {
  ticket: Ticket
  /** Die Packung ist eben vom Stapel hierher geflogen (dann kein eigenes Aufploppen) */
  morphed: boolean
  /** Naht ist durch: Los als ausgepackt speichern und herausgleiten lassen */
  onOpen: () => void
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
  const s = useRef({ grip: false, dir: 1, amount: 0, box: null as DOMRect | null, lastX: 0, lastT: 0, flakeAt: 0, buzzAt: 0, frame: 0, back: 0, done: false })

  const paint = () => {
    const st = s.current
    st.frame = 0
    const a = st.amount
    const r = rest.current
    const t = torn.current
    if (!r || !t) return
    const pivot = st.dir === 1 ? a : 1 - a
    r.style.clipPath = st.dir === 1 ? capShape(a, 1) : capShape(0, 1 - a)
    t.style.clipPath = st.dir === 1 ? capShape(0, a) : capShape(1 - a, 1)
    t.style.transformOrigin = `${pivot * 100}% ${SEAM * 100}%`
    // Der abgerissene Teil biegt sich um die Rissstelle nach oben weg
    t.style.transform = `rotate(${(st.dir * 20 * Math.pow(a, 0.8)).toFixed(2)}deg) translateY(${(-a * 5).toFixed(1)}px)`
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
    if (box) fx.burst(box.left + box.width / 2, box.top + box.height * SEAM, FLAKE_COLORS.gold, 26)
    setOpen(true)
    onOpen()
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
    const fx0 = (e.clientX - box.left) / box.width
    const dy = e.clientY - (box.top + box.height * SEAM)
    // Ansetzen nur an der Naht, und zwar an einem ihrer Enden (bzw. dort, wo der Riss schon ist)
    const nearEnd = st.amount > 0 ? Math.abs((st.dir === 1 ? fx0 : 1 - fx0) - st.amount) < 0.3 : fx0 < 0.3 || fx0 > 0.7
    if (Math.abs(dy) > GRAB || !nearEnd) {
      setNudge((n) => n + 1)
      return
    }
    cancelAnimationFrame(st.back)
    if (st.amount <= 0) {
      st.dir = fx0 < 0.5 ? 1 : -1
      setDir(st.dir)
    }
    st.grip = true
    st.box = box
    st.lastX = e.clientX
    st.lastT = performance.now()
    pack.current!.setPointerCapture?.(e.pointerId)
    setTearing(true)
  }

  const move = (e: PointerEvent) => {
    const st = s.current
    if (!st.grip || !st.box) return
    const box = st.box
    if (Math.abs(e.clientY - (box.top + box.height * SEAM)) > SLIP) {
      letGo()
      return
    }
    const fxNow = (e.clientX - box.left) / box.width
    const f = Math.max(0, Math.min(1, st.dir === 1 ? fxNow : 1 - fxNow))
    const now = performance.now()
    const speed = Math.abs(e.clientX - st.lastX) / Math.max(1, now - st.lastT)
    st.lastX = e.clientX
    st.lastT = now
    // Nur zusammenhängend weiterreißen – wer vorne neu ansetzt, kommt nicht weiter
    if (f > st.amount && f - st.amount < 0.3) {
      st.amount = f
      scratchSound(Math.max(0.5, speed * 1.4))
      if (Math.abs(e.clientX - st.flakeAt) > 14) {
        st.flakeAt = e.clientX
        fx.flakes(e.clientX, box.top + box.height * SEAM, 2, FLAKE_COLORS.gold)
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
    <div class={`unwrap ${open ? 'is-open' : ''}`}>
      <div class="unwrap-backdrop" />
      <header class="unwrap-head">
        <button type="button" class="btn btn-ghost btn-sm px-2 text-white" onClick={onBack}>
          ‹ Lose
        </button>
      </header>
      <div class="unwrap-stage">
        <div
          ref={pack}
          class={`pack pack-big ${morphed ? '' : 'is-pop'} ${tearing ? 'is-tearing' : ''} ${dir === -1 ? 'is-rtl' : ''}`}
          style={{ viewTransitionName: open ? 'none' : 'pack', '--dir': dir }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={letGo}
          onPointerCancel={letGo}
          aria-hidden="true"
        >
          <div class="pack-inside" style={{ '--inside': INSIDE[ticket.kind] }} />
          <div class="pack-body">
            <div class="pack-foil crimp-bottom" style={{ clipPath: BODY_SHAPE }}>
              <Sticker ticket={ticket} />
            </div>
          </div>
          <div class="pack-cap">
            <div ref={rest} class="pack-foil crimp-top">
              <Perforation />
            </div>
            <div ref={torn} class="pack-foil crimp-top">
              <Perforation />
            </div>
          </div>
          <span class="pack-guide" />
        </div>
        <p class="unwrap-hint" key={nudge}>
          {calm ? 'Antippen zum Öffnen' : 'Mit dem Finger an der Naht entlang aufreißen'}
        </p>
        <button type="button" class="sr-only" onClick={finish}>
          Packung öffnen
        </button>
      </div>
    </div>
  )
}

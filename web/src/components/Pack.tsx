import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { calm } from '../lib/transition'
import type { Ticket, TicketKind } from '../lib/types'
import { sfx, scratchSound } from '../scratch/audio'
import { ensurePackFoil, FLAKE_COLORS } from '../scratch/foil'
import { buzz } from '../scratch/haptics'
import { fx } from '../scratch/particles'
import { PACK_VARS } from './packShape'
import { T } from '../texte'

/** Lage der senkrechten Reißnaht (Anteil der Breite, auch als --seam im CSS) und ihre Zacken */
export const SEAM = 0.82
const TEETH = 26
const AMP = 2
/** Der Streifen besteht aus schmalen Scheiben, damit er sich beim Reißen in einer weichen Kurve löst */
const SLICES = 18
/** So weit (px) steht sein loses Ende am Schluss ab, und wie stark sich die Kurve krümmt */
const SPREAD = 22
const CURVE = 1.7
/** Ab diesem Anteil reißt die Packung beim Loslassen ganz auf, darunter schnappt sie zurück */
const COMMIT = 0.85
/** So weit (px) darf der Finger auf der Packung links bzw. rechts der Naht ansetzen und abweichen; darüber und darunter ist es egal */
const GRAB = 38
const SLIP = 70

/** Farbe des Loses, das im Riss hervorblitzt */
const INSIDE: Record<TicketKind, string> = { grid3: '#ffd400', slot: '#ff8ad1', roulette: '#36d17c' }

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

/** Scheiben des Streifens; sie überlappen etwas, damit in der Kurve keine Fugen aufgehen */
const STRIP_SHAPES = Array.from({ length: SLICES }, (_, i) => stripShape(Math.max(0, i / SLICES - 0.006), Math.min(1, (i + 1) / SLICES + 0.006)))

const VARS = { ...PACK_VARS, '--seam': `${SEAM * 100}%` }

/** Modul und Nummer, direkt auf die Folie gedruckt */
function Print({ ticket }: { ticket: Ticket }) {
  return (
    <div class="pack-print">
      <p class="pack-title">{ticket.title}</p>
      <p class="pack-meta">{ticket.moduleNr}</p>
      {ticket.attempt > 1 && <p class="pack-meta">{T.los.packVersuch(ticket.attempt)}</p>}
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
  const strip = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [tearing, setTearing] = useState(false)
  const [nudge, setNudge] = useState(0)
  const [dir, setDir] = useState(1)
  const s = useRef({ grip: false, dir: 1, amount: 0, box: null as DOMRect | null, lastF: 0, lastY: 0, lastT: 0, flakeAt: 0, buzzAt: 0, frame: 0, back: 0, done: false })

  const paint = () => {
    const st = s.current
    st.frame = 0
    const a = st.amount
    const slices = strip.current?.children
    if (!slices) return
    const h = pack.current!.clientHeight
    for (let i = 0; i < SLICES; i++) {
      const y = (i + 0.5) / SLICES
      // Abstand zur Rissspitze: dort liegt der Streifen noch an, zum losen Ende hin steht er immer weiter ab
      const d = Math.max(0, a - (st.dir === 1 ? y : 1 - y))
      const x = SPREAD * Math.pow(d, CURVE)
      const angle = Math.atan((CURVE * SPREAD * Math.pow(d, CURVE - 1)) / h)
      ;(slices[i] as HTMLElement).style.transform = d ? `translateX(${x.toFixed(2)}px) rotate(${(st.dir * angle).toFixed(4)}rad)` : ''
    }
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
    if (from <= 0) {
      setTearing(false)
      return
    }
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

  // Gegriffen wird auf dem ganzen Bildschirm: Wer über der Packung ansetzt und bis darunter durchzieht, reißt sie auf
  const down = (e: PointerEvent) => {
    const st = s.current
    if (st.done || !e.isPrimary || (e.target as HTMLElement).closest('button')) return
    const box = pack.current!.getBoundingClientRect()
    const at = (e.clientY - box.top) / box.height
    const dx = e.clientX - (box.left + box.width * SEAM)
    const onPack = at >= 0 && at <= 1
    if (calm) {
      if (onPack && e.clientX >= box.left && e.clientX <= box.right) finish()
      return
    }
    // Auf der Packung nur an der Naht, und zwar an einem ihrer Enden (bzw. dort, wo der Riss schon ist)
    const nearEnd = st.amount > 0 ? Math.abs((st.dir === 1 ? at : 1 - at) - st.amount) < 0.3 : at < 0.3 || at > 0.7
    if (onPack && (Math.abs(dx) > GRAB || !nearEnd)) {
      setNudge((n) => n + 1)
      return
    }
    cancelAnimationFrame(st.back)
    if (st.amount <= 0 || !onPack) {
      const dir = at < 0.5 ? 1 : -1
      if (dir !== st.dir) st.amount = 0
      st.dir = dir
      setDir(dir)
      paint()
    }
    st.grip = true
    st.box = box
    st.lastF = st.dir === 1 ? at : 1 - at
    // Wer auf dem Ende der Naht ansetzt, hat dieses Stück schon in der Hand
    if (onPack && st.amount <= 0) st.lastF = 0
    st.lastY = e.clientY
    st.flakeAt = e.clientY
    st.buzzAt = 0
    st.lastT = performance.now()
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  }

  const move = (e: PointerEvent) => {
    const st = s.current
    if (!st.grip || !st.box) return
    const box = st.box
    const at = (e.clientY - box.top) / box.height
    const f = st.dir === 1 ? at : 1 - at
    const was = st.lastF
    st.lastF = f
    if (Math.abs(e.clientX - (box.left + box.width * SEAM)) > SLIP) {
      // Neben der Packung ist die Seite egal; auf ihr rutscht der Finger von der Naht
      if (at > 0 && at < 1) letGo()
      return
    }
    const now = performance.now()
    const speed = Math.abs(e.clientY - st.lastY) / Math.max(1, now - st.lastT)
    st.lastY = e.clientY
    st.lastT = now
    // Nur zusammenhängend weiterreißen: der Weg seit dem letzten Punkt muss durch die Rissspitze gehen.
    // So zählt auch ein schneller Zug, von dem der Browser nur wenige Punkte meldet.
    if (f > st.amount && was <= st.amount + 0.12) {
      if (st.amount <= 0) setTearing(true)
      st.amount = Math.min(1, f)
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
    <div class={`unwrap ${open ? 'is-open' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={letGo} onPointerCancel={letGo}>
      <header class="unwrap-head">
        <button type="button" class="btn btn-ghost btn-sm px-2 text-white" onClick={onBack}>
          {T.los.zurueck}
        </button>
      </header>
      <div class="unwrap-stage">
        <div
          ref={pack}
          class={`pack pack-big ${morphed ? '' : 'is-pop'} ${tearing ? 'is-tearing' : ''} ${dir === -1 ? 'is-up' : ''}`}
          style={{ ...VARS, viewTransitionName: open ? 'none' : 'pack', '--dir': dir }}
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
          <div class="pack-strip" ref={strip}>
            {STRIP_SHAPES.map((clipPath, i) => (
              <div key={i} class="pack-foil" style={{ clipPath, transformOrigin: `${SEAM * 100}% ${((i + 0.5) / SLICES) * 100}%` }}>
                <Foil perf />
              </div>
            ))}
          </div>
          <span class="pack-guide" />
        </div>
        <p class="unwrap-hint" key={nudge}>
          {calm ? T.packung.hinweisAntippen : T.packung.hinweis}
        </p>
        <button type="button" class="sr-only" onClick={finish}>
          {T.packung.oeffnen}
        </button>
      </div>
    </div>
    </>
  )
}

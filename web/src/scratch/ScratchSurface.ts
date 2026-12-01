import { type FoilTone, type Rect, makeFoil } from './foil'

export interface ScratchOptions {
  tone: FoilTone
  /** Kacheln in CSS-Pixeln relativ zum Canvas; zusammen decken sie die Folie ab */
  cells: Rect[]
  /** Bereich je Feld, der frei sein muss, damit es aufspringt (die Schrift). Ohne Angabe: Feldmitte */
  targets?: Rect[]
  revealed: boolean[]
  onReveal: (index: number) => void
  /** Finger bewegt sich über Folie. fresh = wie viel frisches Material dabei abging (0–1) */
  onScratch?: (clientX: number, clientY: number, speed: number, fresh: number) => void
  onLift?: () => void
}

const GRID = 10 // Messpunkte je Feld und Achse, verteilt über die Schrift
const REVEAL_AT = 0.9 // die Schrift muss fast ganz frei sein – nicht früher, aber auch kein Krümel-Nachrubbeln
const DUST = 8 // Raster (px) über die ganze Folie: wo liegt noch Material für Späne und Geräusch?
const FADE_MS = 260
const SHEEN_EVERY_MS = 3800
const SHEEN_MS = 900

interface Fade {
  rect: Rect
  start: number
  whole?: boolean
}

/**
 * Die Rubbelschicht. Abgetragen wird mit destination-out; wie viel eines Feldes frei ist,
 * wird über ein Punktraster mitgezählt statt Pixel zurückzulesen (schnell, auf jedem Gerät gleich).
 */
export class ScratchSurface {
  private ctx: CanvasRenderingContext2D
  private foil: HTMLCanvasElement
  private w = 0
  private h = 0
  private marks: Uint8Array[]
  private targets: Rect[]
  private dust: Uint8Array
  private dustCols: number
  private dustRows: number
  private counts: number[]
  private done: boolean[]
  private brush: number
  private radius = 0
  private last: { x: number; y: number; t: number } | null = null
  private bounds: DOMRect | null = null
  private fades: Fade[] = []
  private raf = 0
  private sheenStart = 0
  private sheenTimer = 0
  private destroyed = false

  constructor(
    private canvas: HTMLCanvasElement,
    private opts: ScratchOptions,
  ) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    // Layoutmaße statt getBoundingClientRect: die ändern sich nicht, wenn das Los gerade verkleinert animiert wird
    this.w = canvas.clientWidth
    this.h = canvas.clientHeight
    canvas.width = Math.max(1, Math.round(this.w * dpr))
    canvas.height = Math.max(1, Math.round(this.h * dpr))
    this.ctx = canvas.getContext('2d')!
    this.ctx.scale(dpr, dpr)

    this.foil = makeFoil(this.w, this.h, dpr, opts.tone, opts.cells)
    this.ctx.drawImage(this.foil, 0, 0, this.w, this.h)

    this.done = opts.revealed.slice()
    this.targets =
      opts.targets ?? opts.cells.map((c) => ({ x: c.x + c.w * 0.14, y: c.y + c.h * 0.3, w: c.w * 0.72, h: c.h * 0.4 }))
    this.dustCols = Math.ceil(this.w / DUST)
    this.dustRows = Math.ceil(this.h / DUST)
    this.dust = new Uint8Array(this.dustCols * this.dustRows)
    this.marks = opts.cells.map(() => new Uint8Array(GRID * GRID))
    this.counts = opts.cells.map(() => 0)
    opts.cells.forEach((cell, i) => {
      if (this.done[i]) this.ctx.clearRect(cell.x, cell.y, cell.w, cell.h)
    })

    const smallest = Math.min(...opts.cells.map((c) => Math.min(c.w, c.h)))
    this.brush = Math.max(14, Math.min(26, smallest * 0.2))

    canvas.addEventListener('pointerdown', this.down)
    canvas.addEventListener('pointermove', this.move)
    canvas.addEventListener('pointerup', this.up)
    canvas.addEventListener('pointercancel', this.up)
    this.scheduleSheen()
  }

  destroy(): void {
    this.destroyed = true
    cancelAnimationFrame(this.raf)
    clearTimeout(this.sheenTimer)
    this.canvas.removeEventListener('pointerdown', this.down)
    this.canvas.removeEventListener('pointermove', this.move)
    this.canvas.removeEventListener('pointerup', this.up)
    this.canvas.removeEventListener('pointercancel', this.up)
  }

  /** Restliche Folie verschwinden lassen (nach dem Treffer) */
  revealAll(): void {
    this.done = this.done.map(() => true)
    this.fades.push({ rect: { x: 0, y: 0, w: this.w, h: this.h }, start: performance.now(), whole: true })
    this.canvas.style.pointerEvents = 'none'
    this.kick()
  }

  private down = (e: PointerEvent) => {
    if (!e.isPrimary) return
    e.preventDefault()
    this.canvas.setPointerCapture?.(e.pointerId)
    this.bounds = this.canvas.getBoundingClientRect()
    const p = this.local(e)
    this.last = { ...p, t: e.timeStamp }
    // Aufsetzen beginnt fein und wächst erst mit der Bewegung
    this.radius = this.brush * 0.5
    this.stroke(p.x, p.y, p.x, p.y, this.radius)
    this.report(e, 0.4, this.measure(p.x, p.y, p.x, p.y, this.radius))
  }

  private move = (e: PointerEvent) => {
    if (!this.last || !e.isPrimary) return
    e.preventDefault()
    const events = e.getCoalescedEvents?.() ?? []
    let fresh = 0
    let speed = 0
    for (const ev of events.length ? events : [e]) {
      const p = this.local(ev)
      const dist = Math.hypot(p.x - this.last.x, p.y - this.last.y)
      const dt = Math.max(1, ev.timeStamp - this.last.t)
      speed = dist / dt
      // langsam = feiner Strich, schnell = breiter Abrieb; geglättet, damit die Spur nicht springt
      const want = this.brush * (0.5 + Math.min(1, speed / 1.1) * 0.8)
      this.radius += (want - this.radius) * 0.25
      const r = this.radius
      this.stroke(this.last.x, this.last.y, p.x, p.y, r)
      fresh += this.measure(this.last.x, this.last.y, p.x, p.y, r)
      this.last = { ...p, t: ev.timeStamp }
    }
    this.report(e, speed, fresh)
  }

  private up = () => {
    if (!this.last) return
    this.last = null
    this.opts.onLift?.()
  }

  private local(e: PointerEvent): { x: number; y: number } {
    const b = this.bounds ?? this.canvas.getBoundingClientRect()
    return { x: ((e.clientX - b.left) * this.w) / b.width, y: ((e.clientY - b.top) * this.h) / b.height }
  }

  private report(e: PointerEvent, speed: number, fresh: number): void {
    this.opts.onScratch?.(e.clientX, e.clientY, speed, Math.min(1, fresh / 24))
  }

  private stroke(x0: number, y0: number, x1: number, y1: number, r: number): void {
    const g = this.ctx
    g.save()
    g.globalCompositeOperation = 'destination-out'
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.lineWidth = r * 2
    g.beginPath()
    g.moveTo(x0, y0)
    g.lineTo(x1 + 0.01, y1 + 0.01)
    g.stroke()
    // ausgefranster Rand: kleine Kratzer neben der Spur
    const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / (r * 0.5)))
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const a = Math.random() * Math.PI * 2
      const d = r * (0.85 + Math.random() * 0.4)
      g.beginPath()
      g.arc(x0 + (x1 - x0) * t + Math.cos(a) * d, y0 + (y1 - y0) * t + Math.sin(a) * d, 1.2 + Math.random() * r * 0.22, 0, Math.PI * 2)
      g.fill()
    }
    g.restore()
  }

  /** Markiert alle Rasterpunkte im Umkreis r und gibt zurück, wie viele davon neu sind */
  private mark(marks: Uint8Array, area: Rect, cols: number, rows: number, px: number, py: number, r: number): number {
    if (px + r < area.x || px - r > area.x + area.w || py + r < area.y || py - r > area.y + area.h) return 0
    const sx = area.w / cols
    const sy = area.h / rows
    const gx0 = Math.max(0, Math.floor((px - r - area.x) / sx))
    const gx1 = Math.min(cols - 1, Math.floor((px + r - area.x) / sx))
    const gy0 = Math.max(0, Math.floor((py - r - area.y) / sy))
    const gy1 = Math.min(rows - 1, Math.floor((py + r - area.y) / sy))
    let fresh = 0
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const k = gy * cols + gx
        if (marks[k]) continue
        const dx = area.x + (gx + 0.5) * sx - px
        const dy = area.y + (gy + 0.5) * sy - py
        if (dx * dx + dy * dy > r * r) continue
        marks[k] = 1
        fresh++
      }
    }
    return fresh
  }

  /**
   * Verfolgt den Strich: Ein Feld springt auf, sobald seine Schrift fast ganz frei liegt.
   * Rückgabe: wie viel frische Folie der Strich abgetragen hat (für Späne und Geräusch).
   */
  private measure(x0: number, y0: number, x1: number, y1: number, r: number): number {
    let fresh = 0
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (r * 0.5)))
    const whole = { x: 0, y: 0, w: this.dustCols * DUST, h: this.dustRows * DUST }
    for (let s = 0; s <= steps; s++) {
      const px = x0 + ((x1 - x0) * s) / steps
      const py = y0 + ((y1 - y0) * s) / steps
      fresh += this.mark(this.dust, whole, this.dustCols, this.dustRows, px, py, r)
      for (let i = 0; i < this.targets.length; i++) {
        if (this.done[i]) continue
        this.counts[i] += this.mark(this.marks[i], this.targets[i], GRID, GRID, px, py, r)
        if (this.counts[i] >= GRID * GRID * REVEAL_AT) this.pop(i)
      }
    }
    return fresh
  }

  private pop(i: number): void {
    if (this.done[i]) return
    this.done[i] = true
    this.fades.push({ rect: this.opts.cells[i], start: performance.now() })
    this.kick()
    this.opts.onReveal(i)
  }

  private scheduleSheen(): void {
    clearTimeout(this.sheenTimer)
    this.sheenTimer = window.setTimeout(() => {
      // nicht während des Rubbelns: da gehört die Rechenzeit dem Finger
      if (!this.last && this.done.some((d) => !d)) {
        this.sheenStart = performance.now()
        this.kick()
      }
      this.scheduleSheen()
    }, SHEEN_EVERY_MS)
  }

  private kick(): void {
    if (!this.raf && !this.destroyed) this.raf = requestAnimationFrame(this.frame)
  }

  private frame = (now: number) => {
    this.raf = 0
    const g = this.ctx

    if (this.sheenStart) {
      const t = (now - this.sheenStart) / SHEEN_MS
      // source-atop malt nur dort, wo noch Folie liegt
      g.save()
      g.globalCompositeOperation = 'source-atop'
      g.drawImage(this.foil, 0, 0, this.w, this.h)
      if (t < 1 && !this.last) {
        const x = -this.w * 0.4 + t * this.w * 1.8
        const band = g.createLinearGradient(x - 70, 0, x + 70, 60)
        band.addColorStop(0, 'rgba(255,255,255,0)')
        band.addColorStop(0.5, 'rgba(255,255,255,0.7)')
        band.addColorStop(1, 'rgba(255,255,255,0)')
        g.fillStyle = band
        g.fillRect(0, 0, this.w, this.h)
      } else {
        this.sheenStart = 0
      }
      g.restore()
    }

    if (this.fades.length) {
      g.save()
      g.globalCompositeOperation = 'destination-out'
      this.fades = this.fades.filter((f) => {
        const t = (now - f.start) / (f.whole ? FADE_MS * 1.8 : FADE_MS)
        const { x, y, w, h } = f.rect
        if (t >= 1) {
          g.globalCompositeOperation = 'source-over'
          g.clearRect(x, y, w, h)
          g.globalCompositeOperation = 'destination-out'
          return false
        }
        g.fillStyle = `rgba(0,0,0,${f.whole ? 0.16 : 0.24})`
        g.fillRect(x, y, w, h)
        return true
      })
      g.restore()
    }

    if (this.sheenStart || this.fades.length) this.kick()
  }
}

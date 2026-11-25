import { useEffect, useRef, useState } from 'preact/hooks'
import type { Ticket } from '../lib/types'
import { scratchSound, sfx } from '../scratch/audio'
import { FLAKE_COLORS, type FoilTone, type Rect } from '../scratch/foil'
import { buzz } from '../scratch/haptics'
import { fx } from '../scratch/particles'
import { ScratchSurface } from '../scratch/ScratchSurface'

interface Props {
  ticket: Ticket
  onProgress: (revealed: boolean[]) => void
  onWin: () => void
}

/** Rubbelfeld für das 3x3-Los (3 Gleiche) und das Paar-Los (2 Gleiche). */
export function GridTicket({ ticket, onProgress, onWin }: Props) {
  const cols = 3
  const rows = ticket.kind === 'grid3' ? 3 : 2
  const need = ticket.kind === 'grid3' ? 3 : 2
  const tone: FoilTone = ticket.kind === 'grid3' ? 'silver' : 'gold'

  const panel = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const revealed = useRef(ticket.revealed.slice())
  const won = useRef(false)
  const [open, setOpen] = useState(ticket.revealed.slice())
  const [hot, setHot] = useState<string | null>(null)
  const [winning, setWinning] = useState(false)
  const [hint, setHint] = useState('')
  const [foil, setFoil] = useState(false)

  useEffect(() => {
    const el = panel.current!
    const cv = canvas.current!
    let surface: ScratchSurface | null = null
    let lastFlake = 0

    const build = () => {
      surface?.destroy()
      const box = el.getBoundingClientRect()
      if (!box.width) return
      const cw = box.width / cols
      const ch = box.height / rows
      const cells: Rect[] = ticket.cells.map((_, i) => ({ x: (i % cols) * cw, y: Math.floor(i / cols) * ch, w: cw, h: ch }))

      // Aufgedeckt wird, wenn die Schrift selbst frei liegt – gemessen an der echten Position der Zahl
      const targets: Rect[] = Array.from(el.querySelectorAll<HTMLElement>('.scratch-cell span')).map((span) => {
        const s = span.getBoundingClientRect()
        return { x: s.left - box.left - el.clientLeft - 3, y: s.top - box.top - el.clientTop - 2, w: s.width + 6, h: s.height + 4 }
      })

      surface = new ScratchSurface(cv, {
        tone,
        cells,
        targets: targets.length === cells.length ? targets : undefined,
        revealed: revealed.current,
        onScratch(x, y, speed, fresh) {
          scratchSound(fresh > 0 ? Math.max(speed, 0.35) : speed * 0.3)
          const now = performance.now()
          if (fresh > 0 && now - lastFlake > 28) {
            lastFlake = now
            fx.flakes(x, y, 1 + Math.round(fresh * 4), FLAKE_COLORS[tone])
            buzz(4)
          }
        },
        onLift: () => scratchSound(0),
        onReveal(i) {
          revealed.current = revealed.current.map((r, k) => r || k === i)
          setOpen(revealed.current)
          onProgress(revealed.current)
          const c = cells[i]
          const b = cv.getBoundingClientRect()
          fx.burst(b.left + c.x + c.w / 2, b.top + c.y + c.h / 2, FLAKE_COLORS[tone], 10)

          const label = ticket.cells[i]
          const same = ticket.cells.filter((l, k) => l === label && revealed.current[k]).length
          if (same >= need && !won.current) {
            won.current = true
            setWinning(true)
            setHot(label)
            setHint('')
            scratchSound(0)
            sfx.ding()
            buzz([30, 40, 80])
            surface?.revealAll()
            setOpen(ticket.cells.map(() => true))
            setTimeout(onWin, 1100)
          } else if (same === 2 && need === 3) {
            setHot(label)
            setHint(`Zweimal ${label} – fehlt noch eine!`)
            sfx.ding()
            buzz([20, 30, 20])
          } else {
            sfx.pop()
            buzz(12)
          }
        },
      })
      if (won.current) surface.revealAll()
      setFoil(true)
    }

    build()
    // Die Zahl wird erst mit geladener Schrift richtig vermessen
    let scratched = false
    const firstTouch = () => (scratched = true)
    cv.addEventListener('pointerdown', firstTouch, { once: true })
    void document.fonts?.ready.then(() => {
      if (!scratched && panel.current) build()
    })
    // Bei Drehung oder Größenänderung neu aufbauen; der Fortschritt je Feld bleibt erhalten
    let width = el.getBoundingClientRect().width
    const observer = new ResizeObserver(() => {
      const next = el.getBoundingClientRect().width
      if (Math.abs(next - width) > 1) {
        width = next
        build()
      }
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
      surface?.destroy()
      scratchSound(0)
    }
  }, [ticket.id])

  return (
    <div>
      <div
        ref={panel}
        class={`scratch-panel ${foil ? 'has-foil' : ''} ${winning ? 'is-won' : ''}`}
        style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, aspectRatio: `${cols} / ${rows}` }}
      >
        {ticket.cells.map((label, i) => (
          <div
            key={i}
            class={`scratch-cell ${open[i] && hot === label ? (winning ? 'is-win' : 'is-hot') : ''} ${winning && hot !== label ? 'is-dim' : ''}`}
          >
            <span>{label}</span>
          </div>
        ))}
        <canvas ref={canvas} class="scratch-foil" />
      </div>
      <p class="mt-3 min-h-6 text-center text-sm font-bold" aria-live="polite">
        {hint || (winning ? '' : need === 3 ? 'Rubbel 3 gleiche Noten frei – das ist deine.' : 'Die Note, die doppelt vorkommt, ist deine.')}
      </p>
    </div>
  )
}

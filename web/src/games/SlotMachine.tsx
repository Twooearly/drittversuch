import { useEffect, useRef, useState } from 'preact/hooks'
import { SCALE, SYMBOL_FAIL, SYMBOL_PASS } from '../lib/grades'
import type { Ticket } from '../lib/types'
import { sfx } from '../scratch/audio'
import { buzz } from '../scratch/haptics'
import { T } from '../texte'

interface Props {
  ticket: Ticket
  onProgress: (pullsDone: number) => void
  onWin: () => void
}

/** Zufälliges Feld, das weder dem davor noch dem danach gleicht; bei nur ✓ und ✗ geht das nicht immer, dann nur nicht wie davor */
function other(pool: readonly string[], before: string, after: string): string {
  const both = pool.filter((g) => g !== before && g !== after)
  const options = both.length ? both : pool.filter((g) => g !== before)
  return options[Math.floor(Math.random() * options.length)]
}

const LEVER_TRAVEL = 96

/** Einarmiger Bandit: ziehen, bis drei Gleiche stehen. Die Ergebnisse stehen im Los fest. */
export function SlotMachine({ ticket, onProgress, onWin }: Props) {
  const pool: readonly string[] = (SCALE as readonly string[]).includes(ticket.label) ? SCALE : [SYMBOL_PASS, SYMBOL_FAIL]
  const reels = useRef<(HTMLDivElement | null)[]>([])
  const knob = useRef<HTMLButtonElement>(null)
  const pulls = useRef(ticket.pullsDone)
  const [spinning, setSpinning] = useState(false)
  const [message, setMessage] = useState(ticket.pullsDone ? T.bandit.weiter : T.bandit.start)
  const [shake, setShake] = useState(false)
  const [won, setWon] = useState(false)
  const timers = useRef<number[]>([])
  const raf = useRef(0)

  const showing = (): string[] => (pulls.current > 0 ? ticket.pulls[pulls.current - 1] : [T.bandit.walze, T.bandit.walze, T.bandit.walze])

  useEffect(() => {
    showing().forEach((label, i) => setStrip(i, [label]))
    return () => {
      timers.current.forEach(clearTimeout)
      cancelAnimationFrame(raf.current)
    }
  }, [ticket.id])

  function setStrip(i: number, labels: string[]): void {
    const el = reels.current[i]
    if (!el) return
    el.replaceChildren(
      ...labels.map((l) => {
        const d = document.createElement('div')
        d.className = 'reel-cell'
        d.textContent = l
        return d
      }),
    )
  }

  function pull(): void {
    if (spinning || won || pulls.current >= ticket.pulls.length) return
    const index = pulls.current
    const target = ticket.pulls[index]
    const from = showing()
    const isLast = index === ticket.pulls.length - 1
    // Stehen die ersten beiden Walzen gleich, lässt sich die dritte quälend Zeit – egal ob es am Ende passt
    const tense = target[0] === target[1]
    setSpinning(true)
    setMessage('')
    sfx.lever()
    buzz(25)

    let stopped = 0
    const running = [true, true, true]
    const lastCell = [0, 0, 0]
    let lastTick = 0
    // Ein Klick je Feld, das an der Linie vorbeizieht: läuft nur noch die letzte Walze langsam, klickt es auch langsam
    const listen = (now: number) => {
      let crossed = false
      reels.current.forEach((el, i) => {
        if (!el || !running[i]) return
        const cell = (el.firstElementChild as HTMLElement | null)?.offsetHeight
        const t = getComputedStyle(el).transform
        if (!cell || t === 'none') return
        const at = Math.round(-new DOMMatrixReadOnly(t).m42 / cell)
        if (at !== lastCell[i]) crossed = true
        lastCell[i] = at
      })
      if (crossed && now - lastTick > 28) {
        sfx.tick()
        lastTick = now
      }
      raf.current = requestAnimationFrame(listen)
    }
    raf.current = requestAnimationFrame(listen)

    target.forEach((label, i) => {
      const el = reels.current[i]!
      const strip = [from[i]]
      const length = 17 + i * 8
      for (let n = 0; n < length; n++) strip.push(other(pool, strip[strip.length - 1], n === length - 1 ? label : ''))
      // kurz vor dem Halt zieht die Hoffnung noch einmal vorbei – sofern sie nicht selbst das Ergebnis ist
      if (tense && i === 2 && target[0] !== label && strip[strip.length - 2] !== target[0]) strip[strip.length - 1] = target[0]
      strip.push(label)
      setStrip(i, strip)
      const cell = (el.firstElementChild as HTMLElement).offsetHeight
      const duration = 1100 + i * 650 + (tense && i === 2 ? 1500 : 0)
      const anim = el.animate(
        [{ transform: 'translateY(0)' }, { transform: `translateY(${-(strip.length - 1) * cell}px)` }],
        { duration, easing: tense && i === 2 ? 'cubic-bezier(.1,.75,.12,1)' : 'cubic-bezier(.15,.7,.25,1)', fill: 'forwards' },
      )
      anim.onfinish = () => {
        running[i] = false
        setStrip(i, [label])
        anim.cancel()
        sfx.thunk()
        buzz(18)
        el.parentElement?.animate([{ transform: 'translateY(5px)' }, { transform: 'translateY(0)' }], { duration: 160, easing: 'ease-out' })
        if (++stopped === 3) {
          cancelAnimationFrame(raf.current)
          finish(isLast)
        }
      }
    })
  }

  function finish(isLast: boolean): void {
    pulls.current++
    onProgress(pulls.current)
    setSpinning(false)
    if (isLast) {
      setWon(true)
      sfx.ding()
      buzz([30, 40, 80])
      timers.current.push(window.setTimeout(onWin, 1000))
    } else {
      const shown = ticket.pulls[pulls.current - 1]
      const hasPair = new Set(shown).size < 3
      setMessage(hasPair ? T.bandit.knapp[Math.floor(Math.random() * T.bandit.knapp.length)] : T.bandit.nichts)
      setShake(true)
      sfx.miss()
      buzz([15, 50, 15])
      timers.current.push(window.setTimeout(() => setShake(false), 450))
    }
  }

  // Hebel: nach unten ziehen oder einfach antippen
  const drag = useRef<{ y: number; moved: number } | null>(null)
  const setKnob = (dy: number, animate = false) => {
    const el = knob.current
    if (!el) return
    el.style.transition = animate ? 'transform .35s cubic-bezier(.3,1.6,.5,1)' : 'none'
    el.style.transform = `translateY(${dy}px)`
  }
  const onDown = (e: PointerEvent) => {
    if (spinning || won) return
    knob.current?.setPointerCapture(e.pointerId)
    drag.current = { y: e.clientY, moved: 0 }
  }
  const onMove = (e: PointerEvent) => {
    if (!drag.current) return
    drag.current.moved = Math.max(0, Math.min(LEVER_TRAVEL, e.clientY - drag.current.y))
    setKnob(drag.current.moved)
  }
  const onUp = () => {
    if (!drag.current) return
    const { moved } = drag.current
    drag.current = null
    if (moved < 6) {
      // Antippen: Hebel fährt von selbst runter
      setKnob(LEVER_TRAVEL, true)
      timers.current.push(window.setTimeout(() => setKnob(0, true), 220))
      pull()
    } else {
      setKnob(0, true)
      if (moved > LEVER_TRAVEL * 0.6) pull()
    }
  }

  return (
    <div>
      <div class={`slot ${shake ? 'is-shake' : ''} ${won ? 'is-won' : ''}`}>
        <div class="slot-window">
          {[0, 1, 2].map((i) => (
            <div class="reel" key={i}>
              <div class="reel-strip" ref={(el) => {
                reels.current[i] = el
              }} />
            </div>
          ))}
          <div class="slot-line" />
        </div>
        <div class="lever">
          <div class="lever-slot" />
          <button
            ref={knob}
            type="button"
            class="lever-knob"
            aria-label={T.bandit.hebel}
            disabled={spinning || won}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          />
        </div>
      </div>
      <p class="mt-3 min-h-6 text-center text-sm font-bold" aria-live="polite">
        {message || (spinning ? ' ' : '')}
      </p>
      <p class="text-center text-xs opacity-70">
        {T.bandit.anleitung} {pulls.current > 0 && !won ? T.bandit.zuege(pulls.current) : ''}
      </p>
    </div>
  )
}

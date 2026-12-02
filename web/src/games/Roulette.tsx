import { useEffect, useRef, useState } from 'preact/hooks'
import { SCALE, isFailed } from '../lib/grades'
import { calm } from '../lib/transition'
import type { Ticket } from '../lib/types'
import { scratchSound, sfx } from '../scratch/audio'
import { buzz } from '../scratch/haptics'
import { T } from '../texte'
import { BALL, CONE, type Color, DIAMOND_R, DIAMONDS, type Frame, GRADE_POCKETS, P, POCKETS, RING, WALL, colorOf, fittingPockets, restingPocket, simulateSpin, steer } from './rouletteWheel'

interface Props {
  ticket: Ticket
  onProgress: (spinsDone: number) => void
  onBet: (bet: Color) => void
  onWin: () => void
}

const FILL = { rot: '#e4002b', schwarz: '#1d1712', gruen: '#0a9f4d' } as const
/** Winkel in Grad (0 = oben, im Uhrzeigersinn) und Radius → Punkt */
const xy = (deg: number, r: number) => [r * Math.sin((deg * Math.PI) / 180), -r * Math.cos((deg * Math.PI) / 180)] as const

function wedge(i: number): string {
  const [a, b] = [(i - 0.5) * P, (i + 0.5) * P]
  const [x1, y1] = xy(a, RING)
  const [x2, y2] = xy(b, RING)
  const [x3, y3] = xy(b, CONE)
  const [x4, y4] = xy(a, CONE)
  return `M${x1},${y1} A${RING},${RING} 0 0 1 ${x2},${y2} L${x3},${y3} A${CONE},${CONE} 0 0 0 ${x4},${y4} Z`
}

/** Noten-Roulette: wischen, bis die Kugel nicht auf der grünen III liegt. Wie oft, steht im Los fest. */
export function Roulette({ ticket, onProgress, onBet, onWin }: Props) {
  const numeric = (SCALE as readonly string[]).includes(ticket.label)
  const passed = !isFailed(ticket.value, ticket.status)
  const spins = useRef(ticket.pullsDone)
  const finished = () => spins.current >= ticket.pulls.length
  const [bet, setBet] = useState(ticket.bet)
  const [spinning, setSpinning] = useState(false)
  const [won, setWon] = useState(finished)
  const [winner, setWinner] = useState(-1)
  const [message, setMessage] = useState(() =>
    !numeric && !ticket.bet ? T.roulette.setzen : ticket.pullsDone ? T.roulette.null[0] : numeric ? T.roulette.start : T.roulette.gesetzt(ticket.bet === 'rot' ? T.roulette.rot : T.roulette.schwarz),
  )
  const wheelEl = useRef<SVGGElement>(null)
  const ballEl = useRef<SVGCircleElement>(null)
  const shadowEl = useRef<SVGCircleElement>(null)
  const raf = useRef(0)
  const timers = useRef<number[]>([])

  /** Fächer, die beim Dreh Nummer `spin` passen: III, die Note oder die Farbe (gesetzt bei bestanden, sonst die andere) */
  const fits = (spin: number, b = bet) => {
    const color: Color | null = numeric || !b ? null : passed ? b : b === 'rot' ? 'schwarz' : 'rot'
    return fittingPockets(spin < ticket.pulls.length - 1, ticket.label, color)
  }

  // Ausgangslage: Kugel oben an der Bahn; nach einer III in deren Fach; fertig im Ergebnisfach
  const resting = finished() ? restingPocket(ticket.seed, fits(ticket.pulls.length - 1)) : 0
  const state = useRef<Frame>(
    ticket.pullsDone === 0
      ? { wheel: 0, a: 0, r: WALL - BALL, z: 0, roll: 0 }
      : { wheel: 0, a: resting * ((2 * Math.PI) / POCKETS), r: RING - BALL - 1, z: 0, roll: 0 },
  )
  if (won && winner < 0) setWinner(resting)

  function apply(f: Frame): void {
    state.current = f
    wheelEl.current?.setAttribute('transform', `rotate(${(f.wheel * 180) / Math.PI})`)
    const [x, y] = xy((f.a * 180) / Math.PI, f.r)
    // Höhe: Kugel wird größer, ihr Schatten rückt weg
    const size = BALL * (1 + f.z / 14)
    const off = 1.2 + f.z * 0.45
    ballEl.current?.setAttribute('cx', String(x))
    ballEl.current?.setAttribute('cy', String(y))
    ballEl.current?.setAttribute('r', String(size))
    shadowEl.current?.setAttribute('cx', String(x + off))
    shadowEl.current?.setAttribute('cy', String(y + off))
    shadowEl.current?.setAttribute('opacity', String(Math.max(0.15, 0.4 - f.z * 0.02)))
  }

  useEffect(() => {
    apply(state.current)
    return () => {
      cancelAnimationFrame(raf.current)
      timers.current.forEach(clearTimeout)
      scratchSound(0)
    }
  }, [ticket.id])

  function spin(power: number): void {
    if (spinning || finished() || (!numeric && !bet)) return
    const index = spins.current
    const last = index === ticket.pulls.length - 1
    const seed = Math.floor(Math.random() * 2 ** 32)
    const { spin: run, pocket } = steer(simulateSpin(state.current, Math.max(0.4, Math.min(1.4, power)), seed), fits(index))
    setSpinning(true)
    setMessage('')
    buzz(20)

    const done = () => {
      scratchSound(0)
      spins.current++
      onProgress(spins.current)
      setSpinning(false)
      if (last) {
        setWon(true)
        setWinner(pocket)
        sfx.ding()
        buzz([30, 40, 80])
        timers.current.push(window.setTimeout(onWin, 1100))
      } else {
        setMessage(T.roulette.null[Math.floor(Math.random() * T.roulette.null.length)])
        sfx.miss()
        buzz([15, 50, 15])
      }
    }

    if (calm) {
      apply(run.frames[run.frames.length - 1])
      sfx.clack(1)
      timers.current.push(window.setTimeout(done, 300))
      return
    }

    // Abspielen nach Uhrzeit; jeder Aufprall der Simulation klingt in seiner Stärke, wenn er im Bild passiert
    let start = 0
    let next = 0
    const frame = (now: number) => {
      start ||= now
      const t = (now - start) / 1000
      const i = Math.min(run.frames.length - 1, Math.floor(t * run.fps))
      const f = run.frames[i]
      apply(f)
      scratchSound(f.roll * 0.6)
      for (; next < run.hits.length && run.hits[next].t <= t; next++) {
        const h = run.hits[next]
        sfx.clack(h.kind === 'wand' ? h.v * 0.5 : h.v)
        if (h.v > 0.3) buzz(h.kind === 'landung' ? 14 : 8)
      }
      if (i >= run.frames.length - 1) done()
      else raf.current = requestAnimationFrame(frame)
    }
    raf.current = requestAnimationFrame(frame)
  }

  const choose = (b: Color) => {
    setBet(b)
    onBet(b)
    sfx.pop()
    setMessage(T.roulette.gesetzt(b === 'rot' ? T.roulette.rot : T.roulette.schwarz))
  }

  // Wischen in jede Richtung: Tempo ist die Kraft; Antippen dreht mittelstark
  const drag = useRef<{ x: number; y: number; t: number } | null>(null)
  const onDown = (e: PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, t: e.timeStamp }
  }
  const onUp = (e: PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    const dist = Math.hypot(e.clientX - d.x, e.clientY - d.y)
    if (dist < 8) spin(0.8)
    else if (dist > 30) spin(dist / Math.max(16, e.timeStamp - d.t) / 1.6)
  }

  const pockets = Array.from({ length: POCKETS }, (_, i) => i)

  return (
    <div>
      <div class={`roulette ${won ? 'is-won' : ''}`}>
        <svg
          viewBox="-100 -100 200 200"
          role="button"
          tabIndex={0}
          aria-label={T.roulette.kessel}
          aria-disabled={spinning || won || (!numeric && !bet)}
          onPointerDown={onDown}
          onPointerUp={onUp}
          onPointerCancel={() => (drag.current = null)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              spin(0.8)
            }
          }}
        >
          <defs>
            <radialGradient id="rl-wood" r="0.6">
              <stop offset="0.8" stop-color="#7a3d12" />
              <stop offset="1" stop-color="#3f1d06" />
            </radialGradient>
            <radialGradient id="rl-track" r="0.5">
              <stop offset="0.75" stop-color="#d9c29a" />
              <stop offset="0.92" stop-color="#fff3d6" />
              <stop offset="1" stop-color="#b8945a" />
            </radialGradient>
            <radialGradient id="rl-cone" cx="0.4" cy="0.35" r="0.7">
              <stop offset="0" stop-color="#fff3a6" />
              <stop offset="0.5" stop-color="#f6c41c" />
              <stop offset="1" stop-color="#8a6100" />
            </radialGradient>
            <radialGradient id="rl-ball" cx="0.35" cy="0.3" r="0.7">
              <stop offset="0" stop-color="#ffffff" />
              <stop offset="0.6" stop-color="#e9e4da" />
              <stop offset="1" stop-color="#8f877a" />
            </radialGradient>
          </defs>
          {/* Feststehend: Holzrand und Kugelbahn mit Rauten */}
          <circle r="99" fill="url(#rl-wood)" stroke="#2a1a0a" stroke-width="2" />
          <circle r={WALL} fill="url(#rl-track)" />
          {DIAMONDS.map((d, i) => {
            const [x, y] = xy((d * 180) / Math.PI, DIAMOND_R)
            return <rect key={i} x={x - 1.8} y={y - 1.8} width="3.6" height="3.6" fill="#f6c41c" stroke="#8a6100" stroke-width="0.5" transform={`rotate(45 ${x} ${y})`} />
          })}
          {/* Drehender Kessel */}
          <g ref={wheelEl}>
            <circle r={RING + 1.5} fill="#c79a3a" />
            {pockets.map((i) => (
              <path key={i} d={wedge(i)} fill={FILL[colorOf(i)]} class={i === winner ? 'roulette-winner' : undefined} />
            ))}
            {pockets.map((i) => {
              const [x1, y1] = xy((i - 0.5) * P, RING)
              const [x2, y2] = xy((i - 0.5) * P, CONE)
              return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#e8c25a" stroke-width="0.9" />
            })}
            {pockets.map((i) => {
              const label = i === 0 ? 'III' : numeric ? GRADE_POCKETS[i] : ''
              if (!label) return null
              const [x, y] = xy(i * P, 69)
              return (
                <text key={i} x={x} y={y} transform={`rotate(${i * P} ${x} ${y})`} class="roulette-label" font-size={i === 0 ? 6.5 : 5.6}>
                  {label}
                </text>
              )
            })}
            <circle r={CONE} fill="url(#rl-cone)" stroke="#8a6100" stroke-width="1" />
            <circle r="30" fill="none" stroke="#c79a3a" stroke-width="1.2" />
            {[0, 90].map((a) => (
              <rect key={a} x="-36" y="-2.2" width="72" height="4.4" rx="2.2" fill="#e0a800" stroke="#8a6100" stroke-width="0.6" transform={`rotate(${a})`} />
            ))}
            <circle r="7" fill="url(#rl-cone)" stroke="#8a6100" stroke-width="0.8" />
          </g>
          <circle ref={shadowEl} r="3.6" fill="rgba(0,0,0,0.35)" />
          <circle ref={ballEl} r="3.6" fill="url(#rl-ball)" />
        </svg>
      </div>
      {!numeric && !bet && (
        <div class="mt-3 grid grid-cols-2 gap-2">
          <button type="button" class="bet-chip bet-rot font-display" onClick={() => choose('rot')}>
            {T.roulette.rot}
          </button>
          <button type="button" class="bet-chip bet-schwarz font-display" onClick={() => choose('schwarz')}>
            {T.roulette.schwarz}
          </button>
        </div>
      )}
      <p class="mt-3 min-h-6 text-center text-sm font-bold" aria-live="polite">
        {message}
      </p>
      <p class="text-center text-xs opacity-70">
        {numeric ? T.roulette.anleitungNoten : T.roulette.anleitungFarbe} {spins.current > 0 && !won ? T.roulette.drehe(spins.current) : ''}
      </p>
    </div>
  )
}

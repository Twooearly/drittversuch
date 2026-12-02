import { useEffect, useRef, useState } from 'preact/hooks'
import { isFailed } from '../lib/grades'
import { calm } from '../lib/transition'
import type { Ticket } from '../lib/types'
import { sfx } from '../scratch/audio'
import { buzz } from '../scratch/haptics'
import { T } from '../texte'

interface Props {
  ticket: Ticket
  onProgress: (flipsDone: number) => void
  onWin: () => void
}

const STEP = 16
const BOUNCE_MS = 340

/** Lage der Münze: 0° Kopf oben, 180° Zahl oben, 90° auf der Kante */
const pose = (deg: number) => `rotateX(${deg}deg)`

interface Plan {
  coin: Keyframe[]
  shadow: Keyframe[]
  duration: number
  /** Klirren: Zeitpunkt (ms ab Wurf) und Stärke */
  clinks: { at: number; v: number }[]
  rest: number
}

/**
 * Ein ganzer Wurf als Keyframes und Töne aus derselben Rechnung, damit das Klirren genau zur Bewegung passt.
 * Flug: Höhe als Parabel (Größe der Münze), gleichmäßige Drehung. Dann zwei Hopser. Auf der Kante kippelt sie aus,
 * flach liegend taumelt sie immer schneller und flacher wie eine kreiselnde Münze auf dem Tisch.
 */
export function plan(power: number, outcome: 'edge' | 'pass' | 'fail'): Plan {
  const flight = 650 + 550 * power
  const turns = Math.round(2 + 3 * power)
  const rest = (outcome === 'edge' ? 90 : outcome === 'fail' ? 180 : 0) + 360 * turns
  const from = 90
  const settle = outcome === 'edge' ? 1300 : 1700
  const duration = flight + BOUNCE_MS + settle
  const coin: Keyframe[] = []
  const shadow: Keyframe[] = []
  const clinks: Plan['clinks'] = [{ at: flight, v: 1 }, { at: flight + 220, v: 0.55 }, { at: flight + BOUNCE_MS, v: 0.3 }]
  let phi = 0
  let lastHalf = 0

  const times = Array.from({ length: Math.floor(duration / STEP) + 1 }, (_, i) => i * STEP)
  if (times.at(-1)! < duration) times.push(duration)
  for (const t of times) {
    let h = 0
    let deg = rest
    let tilt = 0
    if (t < flight) {
      const p = t / flight
      h = 4 * p * (1 - p) * (0.6 + 0.4 * power)
      deg = from + (rest - from) * p
    } else if (t < flight + BOUNCE_MS) {
      const b = t - flight
      h = b < 220 ? 0.1 * Math.sin((Math.PI * b) / 220) : 0.035 * Math.sin((Math.PI * (b - 220)) / 120)
      // beim Aufprall verkantet sie kurz
      tilt = 10 * (1 - b / BOUNCE_MS)
    } else {
      const s = (t - flight - BOUNCE_MS) / settle
      if (outcome === 'edge') {
        deg = rest + 24 * (1 - s) * Math.exp(-3.2 * s) * Math.sin(2 * Math.PI * 3.4 * s)
      } else {
        tilt = 14 * Math.pow(1 - s, 1.4)
        // Taumeln wird immer schneller (2 → 16 Umläufe je Sekunde), bis sie plötzlich liegt
        phi += 2 * Math.PI * (2 + 14 * s * s) * (STEP / 1000)
        const half = Math.floor(phi / Math.PI)
        if (half > lastHalf) {
          lastHalf = half
          clinks.push({ at: t, v: 0.08 + 0.25 * (1 - s) })
        }
      }
    }
    const tiltPart = tilt ? `rotate3d(${Math.cos(phi).toFixed(3)}, ${Math.sin(phi).toFixed(3)}, 0, ${tilt.toFixed(2)}deg) ` : ''
    coin.push({ offset: t / duration, transform: `translateY(${(-h * 36).toFixed(1)}px) scale(${(1 + h * 0.6).toFixed(3)}) ${tiltPart}${pose(deg)}` })
    shadow.push({ offset: t / duration, transform: `scale(${(1 - h * 0.35).toFixed(3)})`, opacity: (0.55 - h * 0.35).toFixed(2) })
  }
  return { coin, shadow, duration, clinks, rest }
}

/** Münzwurf: wischen, bis sie nicht mehr auf der Kante landet. Wie oft, steht im Los fest. */
export function CoinFlip({ ticket, onProgress, onWin }: Props) {
  const coin = useRef<HTMLDivElement>(null)
  const shadow = useRef<HTMLDivElement>(null)
  const flips = useRef(ticket.pullsDone)
  const fail = isFailed(ticket.value, ticket.status)
  const finished = () => flips.current >= ticket.pulls.length
  const [flying, setFlying] = useState(false)
  const [won, setWon] = useState(finished)
  const [message, setMessage] = useState(ticket.pullsDone ? T.muenze.kante[0] : T.muenze.start)
  const timers = useRef<number[]>([])
  const anims = useRef<Animation[]>([])

  useEffect(() => {
    if (coin.current) coin.current.style.transform = pose(finished() ? (fail ? 180 : 0) : 90)
    return () => {
      timers.current.forEach(clearTimeout)
      anims.current.forEach((a) => a.cancel())
    }
  }, [ticket.id])

  function toss(power: number): void {
    if (flying || finished()) return
    const last = flips.current === ticket.pulls.length - 1
    const outcome = !last ? 'edge' : fail ? 'fail' : 'pass'
    const p = plan(Math.max(0.4, Math.min(1.4, power)), outcome)
    setFlying(true)
    setMessage('')
    sfx.flick()
    buzz(20)

    const land = () => {
      flips.current++
      onProgress(flips.current)
      coin.current!.style.transform = pose(p.rest % 360)
      anims.current.forEach((a) => a.cancel())
      anims.current = []
      setFlying(false)
      if (last) {
        setWon(true)
        sfx.ding()
        buzz([30, 40, 80])
        timers.current.push(window.setTimeout(onWin, 900))
      } else {
        setMessage(T.muenze.kante[Math.floor(Math.random() * T.muenze.kante.length)])
        buzz([15, 50, 15])
      }
    }

    if (calm) {
      sfx.clink(0, 1)
      timers.current.push(window.setTimeout(land, 250))
      return
    }
    anims.current = [
      coin.current!.animate(p.coin, { duration: p.duration, fill: 'forwards' }),
      shadow.current!.animate(p.shadow, { duration: p.duration, fill: 'forwards' }),
    ]
    for (const c of p.clinks) sfx.clink(c.at / 1000, c.v)
    timers.current.push(window.setTimeout(() => buzz(30), p.clinks[0].at))
    anims.current[0].onfinish = land
  }

  // Wischen: Tempo nach oben ist die Wurfkraft; Antippen wirft mittelstark
  const drag = useRef<{ y: number; samples: { y: number; t: number }[] } | null>(null)
  const onDown = (e: PointerEvent) => {
    if (flying || won) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { y: e.clientY, samples: [{ y: e.clientY, t: e.timeStamp }] }
  }
  const onMove = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    d.samples.push({ y: e.clientY, t: e.timeStamp })
    if (d.samples.length > 8) d.samples.shift()
    const lift = Math.max(-40, Math.min(0, e.clientY - d.y))
    if (coin.current) coin.current.style.translate = `0 ${lift}px`
  }
  const onUp = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    drag.current = null
    if (coin.current) coin.current.style.translate = ''
    const moved = d.y - e.clientY
    const first = d.samples[0]
    const speed = (first.y - e.clientY) / Math.max(16, e.timeStamp - first.t)
    if (Math.abs(moved) < 6) toss(0.8)
    else if (moved > 25 || speed > 0.4) toss(speed / 1.6)
  }

  return (
    <div>
      <div
        class={`coin-table ${won ? 'is-won' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={T.muenze.werfen}
        aria-disabled={flying || won}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            toss(0.8)
          }
        }}
      >
        <div ref={shadow} class="coin-shadow" />
        <div ref={coin} class={`coin ${!flying && !won ? 'is-idle' : ''}`}>
          <div class="coin-face coin-kopf">
            <span class="font-display text-5xl leading-none">✓</span>
            <span class="text-[0.65rem] font-bold tracking-widest">{T.muenze.kopf}</span>
          </div>
          <div class="coin-face coin-zahl">
            <span class="font-display text-5xl leading-none">✗</span>
            <span class="text-[0.65rem] font-bold tracking-widest">{T.muenze.zahl}</span>
          </div>
          <div class="coin-edge" />
        </div>
      </div>
      <p class="mt-3 min-h-6 text-center text-sm font-bold" aria-live="polite">
        {message}
      </p>
      <p class="text-center text-xs opacity-70">
        {T.muenze.anleitung} {flips.current > 0 && !won ? T.muenze.wuerfe(flips.current) : ''}
      </p>
    </div>
  )
}

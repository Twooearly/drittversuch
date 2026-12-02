import { useEffect, useState } from 'preact/hooks'
import type { Count } from '../lib/api'
import { average, guessResult, tierOf } from '../lib/grades'
import { rng } from '../lib/rng'
import { getState } from '../lib/store'
import { calm } from '../lib/transition'
import type { Ticket, Tier } from '../lib/types'
import { sfx } from '../scratch/audio'
import { buzz } from '../scratch/haptics'
import { fx } from '../scratch/particles'
import { T } from '../texte'

const PARTY = ['#e4002b', '#ffd400', '#0a5fd6', '#0a9f4d', '#ff7a00', '#ffffff']
const GOLD = ['#f6c41c', '#fff3a6', '#e0a800', '#ffffff', '#ffd400']

const HEAD: Record<Tier, string> = T.ergebnis.titel

/** Ein Spruch zur Note, fest je Los (gleich beim Wiederöffnen, verschieden zwischen Leuten) */
function subline(t: Ticket, tier: Tier): string {
  const pool = T.ergebnis.sprueche[t.label] ?? T.ergebnis.sprueche[tier === 'niete' ? '✗' : '✓']
  return rng(t.seed + 31).pick(pool)
}

const fmt = (x: number) => x.toFixed(2).replace('.', ',')

/** Schnitt zählt von vorher nach nachher */
function Schnitt({ from, to }: { from: number | null; to: number }) {
  const [shown, setShown] = useState(from ?? to)
  useEffect(() => {
    if (from === null || calm) return setShown(to)
    let raf = 0
    const start = performance.now() + 700
    const step = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / 1200))
      setShown(from + (to - from) * (1 - Math.pow(1 - p, 3)))
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [from, to])
  // Grün besser, rot schlechter: nur die Farbe der Zahl
  const trend = from === null || Math.abs(to - from) < 0.005 ? '' : to < from ? 'trend-up' : 'trend-down'
  return (
    <p class="mt-1 text-sm font-bold">
      {from === null ? T.ergebnis.schnittErster : T.ergebnis.schnitt}: <span class={`font-mono text-base ${trend}`}>{fmt(shown)}</span>
    </p>
  )
}

export function Finale({ ticket, zenturie, onClose }: { ticket: Ticket; zenturie?: Count | null; onClose: () => void }) {
  const tier = tierOf(ticket.value, ticket.status)
  const guessed = guessResult(ticket.guess, ticket.label)
  // Nur was vor diesem Los schon aufgedeckt war: kein Vorgriff auf noch verdeckte Noten
  const [stats] = useState(() => {
    const done = getState().tickets.filter((t) => t.done && !t.demo && t.id !== ticket.id && (t.doneAt ?? 0) <= (ticket.doneAt ?? Infinity))
    const after = average([...done, ticket])
    const tips = [...done, ticket].filter((t) => t.guess)
    return {
      before: average(done),
      after,
      hits: tips.filter((t) => guessResult(t.guess, t.label) === 'exact').length,
      tips: tips.length,
    }
  })

  useEffect(() => {
    const timers: number[] = []
    const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms))
    sfx.stamp()
    if (tier === 'jackpot') {
      buzz([40, 60, 40, 60, 200])
      later(150, () => sfx.jackpot())
      later(200, () => fx.confetti(GOLD, 200))
      later(500, () => fx.coins(40))
      later(1300, () => fx.confetti(PARTY, 140))
      later(900, () => sfx.coin())
      later(1250, () => sfx.coin())
    } else if (tier === 'win') {
      buzz([30, 50, 120])
      later(150, () => sfx.win())
      later(200, () => fx.confetti(PARTY, 150))
    } else if (tier === 'small') {
      buzz(40)
      later(150, () => sfx.small())
      later(200, () => fx.confetti(PARTY, 36))
    } else {
      buzz(120)
      later(250, () => sfx.niete())
    }
    if (guessed === 'exact') {
      // Treffer bei einer Niete: 🎯 und Klang ja, Konfetti nein
      if (tier !== 'niete') later(1700, () => fx.confetti(GOLD, 120))
      later(1700, () => sfx.coin())
      later(1900, () => sfx.coin())
    }
    return () => {
      timers.forEach(clearTimeout)
      fx.clear()
    }
  }, [ticket.id])

  return (
    <div class={`finale finale-${tier}`} role="dialog" aria-label={T.ergebnis.fenster}>
      {tier !== 'niete' && <div class="finale-rays" />}
      <div class="finale-body">
        <p class="finale-head font-display">{HEAD[tier]}</p>
        <div class="finale-grade font-display">{ticket.label}</div>
        <p class="mt-2 text-lg font-bold">{subline(ticket, tier)}</p>
        {guessed && (
          <p class={`mt-1 font-bold ${guessed === 'exact' ? 'finale-hit' : ''}`}>
            {guessed === 'exact' ? `🎯 ${T.ergebnis.volltreffer}` : guessed === 'near' ? T.ergebnis.knapp(ticket.guess!) : T.ergebnis.daneben(ticket.guess!)}
            {stats.tips > 1 && <span class="block text-xs opacity-75">{T.ergebnis.trefferBilanz(stats.hits, stats.tips)}</span>}
          </p>
        )}
        {stats.after !== null && stats.after !== stats.before && <Schnitt from={stats.before} to={stats.after} />}
        {zenturie && zenturie.rank > 0 && zenturie.got >= 2 && <p class="mt-1 text-sm opacity-90">{T.ergebnis.platz(zenturie.rank, zenturie.got)}</p>}
        <div class="finale-card">
          <p class="font-bold leading-snug">{ticket.title}</p>
          <p class="mt-1 text-sm opacity-80">
            {[ticket.moduleNr, ticket.status, ticket.attempt > 1 ? T.ergebnis.versuch(ticket.attempt) : '', ticket.credits ? T.ergebnis.credits(ticket.credits) : '']
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <button type="button" class="btn btn-secondary btn-lg mt-6 w-full" onClick={onClose}>
          {T.ergebnis.knopf}
        </button>
      </div>
    </div>
  )
}

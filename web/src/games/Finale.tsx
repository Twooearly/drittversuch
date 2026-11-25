import { useEffect } from 'preact/hooks'
import { tierOf } from '../lib/grades'
import type { Ticket, Tier } from '../lib/types'
import { sfx } from '../scratch/audio'
import { buzz } from '../scratch/haptics'
import { fx } from '../scratch/particles'

const PARTY = ['#e4002b', '#ffd400', '#0a5fd6', '#0a9f4d', '#ff7a00', '#ffffff']
const GOLD = ['#f6c41c', '#fff3a6', '#e0a800', '#ffffff', '#ffd400']

const HEAD: Record<Tier, string> = {
  jackpot: 'HAUPTGEWINN!',
  win: 'GEWONNEN!',
  small: 'KLEINGEWINN',
  niete: 'NIETE',
}

function subline(t: Ticket, tier: Tier): string {
  if (tier === 'jackpot') return 'Besser wird’s nicht. Rahmen kaufen.'
  if (tier === 'win') return 'Kann sich sehen lassen.'
  if (tier === 'small') return 'Bestanden ist bestanden.'
  return t.attempt >= 2 ? 'Dieses Los war’s leider nicht.' : 'Nächstes Los im 2. Versuch.'
}

export function Finale({ ticket, onClose }: { ticket: Ticket; onClose: () => void }) {
  const tier = tierOf(ticket.value, ticket.status)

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
    return () => {
      timers.forEach(clearTimeout)
      fx.clear()
    }
  }, [ticket.id])

  return (
    <div class={`finale finale-${tier}`} role="dialog" aria-label="Dein Ergebnis">
      {tier !== 'niete' && <div class="finale-rays" />}
      <div class="finale-body">
        <p class="finale-head font-display">{HEAD[tier]}</p>
        <div class="finale-grade font-display">{ticket.label}</div>
        <p class="mt-2 text-lg font-bold">{subline(ticket, tier)}</p>
        <div class="finale-card">
          <p class="font-bold leading-snug">{ticket.title}</p>
          <p class="mt-1 text-sm opacity-80">
            {[ticket.moduleNr, ticket.status, ticket.attempt > 1 ? `${ticket.attempt}. Versuch` : '', ticket.credits ? `${ticket.credits} Credits` : '']
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <button type="button" class="btn btn-secondary btn-lg mt-6 w-full" onClick={onClose}>
          Ab in die Sammlung
        </button>
      </div>
    </div>
  )
}

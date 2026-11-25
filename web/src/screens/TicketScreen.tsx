import { useEffect, useState } from 'preact/hooks'
import { Unwrap } from '../components/Pack'
import { Finale } from '../games/Finale'
import { GridTicket } from '../games/GridTicket'
import { SlotMachine } from '../games/SlotMachine'
import { getState, update, updateTicket, useStore } from '../lib/store'
import { isWrapped } from '../lib/tickets'
import { go, takeMorph } from '../lib/transition'
import type { Ticket, TicketKind } from '../lib/types'

export const KIND_NAME: Record<TicketKind, string> = {
  grid3: '3 GEWINNT',
  pair: 'DOPPELT GEMOPPELT',
  slot: 'NOTEN-BANDIT',
}

const SMALL_PRINT = 'Gewinnchance 1:1. Rechtsweg ausgeschlossen. Teilnahme ab 0 Credits. Kein Umtausch gegen bessere Noten.'

function alreadyWon(t: Ticket): boolean {
  if (t.kind === 'slot') return t.pullsDone >= t.pulls.length
  const need = t.kind === 'grid3' ? 3 : 2
  return t.cells.filter((c, i) => c === t.label && t.revealed[i]).length >= need
}

export function TicketScreen({ id }: { id: string }) {
  const { tickets, settings } = useStore()
  const ticket = tickets.find((t) => t.id === id)
  const [finale, setFinale] = useState(() => !!ticket && (ticket.done || alreadyWon(ticket)))
  // packed: noch in der Folie · emerging: gleitet gerade heraus · shown: normal
  const [stage, setStage] = useState<'packed' | 'emerging' | 'shown'>(() => (ticket && isWrapped(ticket) ? 'packed' : 'shown'))
  const [morphed] = useState(takeMorph)

  useEffect(() => {
    if (stage !== 'emerging') return
    const t = setTimeout(() => setStage('shown'), 900)
    return () => clearTimeout(t)
  }, [stage])

  useEffect(() => {
    if (!ticket) location.hash = '#/'
  }, [ticket])
  if (!ticket) return null

  const win = () => {
    updateTicket(ticket.id, { done: true, doneAt: Date.now() })
    setFinale(true)
  }

  const unwrap = () => {
    updateTicket(ticket.id, { unwrapped: true })
    setStage('emerging')
  }

  const close = () => {
    // Probe-Lose gehören nicht in die Sammlung
    if (ticket.demo) update({ tickets: getState().tickets.filter((t) => t.id !== ticket.id) })
    location.hash = '#/'
  }

  return (
    <div class="screen">
      <header class="flex items-center justify-between pb-3">
        <a href="#/" class="btn btn-ghost btn-sm px-2 text-white">‹ Lose</a>
        <button
          type="button"
          class="btn btn-ghost btn-sm px-2 text-white"
          onClick={() => update({ settings: { ...settings, sound: !settings.sound } })}
        >
          {settings.sound ? 'Ton an' : 'Ton aus'}
        </button>
      </header>

      <article class={`ticket ticket-${ticket.kind} ${stage === 'packed' ? 'ticket-packed' : stage === 'emerging' ? 'ticket-emerge' : ''}`}>
        <div class="ticket-head">
          <p class="font-display text-2xl leading-none">{KIND_NAME[ticket.kind]}</p>
          <p class="mt-1 text-xs font-bold uppercase tracking-widest opacity-80">Naklos · Die Notenlotterie</p>
        </div>
        <div class="ticket-module">
          <p class="text-[0.65rem] font-bold uppercase tracking-widest opacity-70">
            Modul {ticket.moduleNr}
            {ticket.demo ? ' · Probe-Los' : ''}
          </p>
          <p class="font-bold leading-tight">{ticket.title}</p>
        </div>

        <div class="px-4 pb-2">
          {ticket.kind === 'slot' ? (
            <SlotMachine ticket={ticket} onProgress={(pullsDone) => updateTicket(ticket.id, { pullsDone })} onWin={win} />
          ) : (
            <GridTicket ticket={ticket} onProgress={(revealed) => updateTicket(ticket.id, { revealed })} onWin={win} />
          )}
        </div>

        <footer class="ticket-foot">
          <span class="font-mono text-[0.7rem] font-bold">{ticket.serial}</span>
          <span class="text-[0.55rem] leading-tight opacity-75">{SMALL_PRINT}</span>
        </footer>
      </article>

      {stage !== 'shown' && <Unwrap ticket={ticket} morphed={morphed} onOpen={unwrap} onBack={() => go('#/')} />}
      {finale && <Finale ticket={ticket} onClose={close} />}
    </div>
  )
}

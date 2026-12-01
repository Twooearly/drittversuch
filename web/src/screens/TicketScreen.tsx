import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { calm, SEAM, Unwrap } from '../components/Pack'
import { Finale } from '../games/Finale'
import { GridTicket } from '../games/GridTicket'
import { SlotMachine } from '../games/SlotMachine'
import { getState, update, updateTicket, useStore } from '../lib/store'
import { isWrapped } from '../lib/tickets'
import { go, takeMorph } from '../lib/transition'
import type { Ticket, TicketKind } from '../lib/types'

export const KIND_NAME: Record<TicketKind, string> = {
  grid3: '3 GEWINNT',
  slot: 'NOTEN-BANDIT',
}

const SMALL_PRINT = 'Gewinnchance 1:1. Rechtsweg ausgeschlossen. Teilnahme ab 0 Credits. Kein Umtausch gegen bessere Noten.'

function alreadyWon(t: Ticket): boolean {
  if (t.kind === 'slot') return t.pullsDone >= t.pulls.length
  return t.cells.filter((c, i) => c === t.label && t.revealed[i]).length >= 3
}

/**
 * Das Los liegt quer und verkleinert in der Packung, Kopf voran an der Öffnung. Die Packung wird nach links abgezogen
 * (CSS, body-pull), dabei rückt es in die Bildmitte; erst wenn es ganz frei ist, dreht es sich auf und wird groß.
 */
const EMERGE_MS = 1450

function emerge(el: HTMLElement, pack: DOMRect): Animation {
  const t = el.getBoundingClientRect()
  const scale = Math.min((pack.height * 0.8) / t.width, (pack.width * (SEAM - 0.06)) / t.height)
  const at = (cx: number, cy: number, rotate: number, s: number) => ({
    transform: `translate(${cx - t.left - t.width / 2}px, ${cy - t.top - t.height / 2}px) rotate(${rotate}deg) scale(${s})`,
  })
  const cy = pack.top + pack.height / 2
  const start = at(pack.left + pack.width * SEAM - (t.height * scale) / 2, cy, 90, scale)
  return el.animate(
    [
      { ...start, offset: 0 },
      { ...start, offset: 0.12, easing: 'cubic-bezier(.4,0,.3,1)' },
      { ...at(innerWidth / 2, cy, 90, scale), offset: 0.56, easing: 'cubic-bezier(.35,0,.2,1)' },
      { transform: 'none', offset: 1 },
    ],
    { duration: EMERGE_MS, fill: 'backwards' },
  )
}

export function TicketScreen({ id }: { id: string }) {
  const { tickets, settings } = useStore()
  const ticket = tickets.find((t) => t.id === id)
  const [finale, setFinale] = useState(() => !!ticket && (ticket.done || alreadyWon(ticket)))
  // packed: noch in der Folie · emerging: gleitet gerade heraus · shown: normal
  const [stage, setStage] = useState<'packed' | 'emerging' | 'shown'>(() => (ticket && isWrapped(ticket) ? 'packed' : 'shown'))
  const [morphed] = useState(takeMorph)

  const article = useRef<HTMLElement>(null)
  const pack = useRef<DOMRect | null>(null)

  // Vor dem ersten Bild: das Los liegt sofort in der Packung
  useLayoutEffect(() => {
    if (stage !== 'emerging') return
    const anim = !calm && pack.current && article.current ? emerge(article.current, pack.current) : null
    const t = setTimeout(() => setStage('shown'), anim ? EMERGE_MS : 400)
    return () => {
      clearTimeout(t)
      anim?.cancel()
    }
  }, [stage])

  useEffect(() => {
    if (!ticket) location.hash = '#/'
  }, [ticket])
  if (!ticket) return null

  const win = () => {
    updateTicket(ticket.id, { done: true, doneAt: Date.now() })
    setFinale(true)
  }

  const unwrap = (box: DOMRect) => {
    pack.current = box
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

      <article ref={article} class={`ticket ticket-${ticket.kind} ${stage === 'packed' ? 'ticket-packed' : stage === 'emerging' ? 'ticket-emerge' : ''}`}>
        <div class="ticket-head">
          <p class="font-display text-2xl leading-none">{KIND_NAME[ticket.kind]}</p>
          <p class="mt-1 text-xs font-bold uppercase tracking-widest opacity-80">Drittversuch · Die Notenlotterie</p>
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

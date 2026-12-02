import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { SEAM, Unwrap } from '../components/Pack'
import { Finale } from '../games/Finale'
import { GridTicket } from '../games/GridTicket'
import { Guess } from '../games/Guess'
import { Roulette } from '../games/Roulette'
import { SlotMachine } from '../games/SlotMachine'
import { getState, saveProgress, update, updateTicket, useStore } from '../lib/store'
import type { Count } from '../lib/api'
import { isWrapped } from '../lib/tickets'
import { count } from '../lib/zenturie'
import { calm, go, takeMorph } from '../lib/transition'
import type { Ticket } from '../lib/types'
import { T } from '../texte'

function alreadyWon(t: Ticket): boolean {
  if (t.kind !== 'grid3') return t.pullsDone >= t.pulls.length
  return t.cells.filter((c, i) => c === t.label && t.revealed[i]).length >= 3
}

/**
 * Das Los liegt quer und verkleinert in der Packung, Kopf voran an der Öffnung. Während die Packung nach links
 * abgezogen wird (CSS, body-pull), dreht es sich auf und wird groß. Alles in einem Bogen ohne Zwischenhalt: Die Bahn
 * startet zuerst, Drehen und Wachsen setzen versetzt und weich ein, alle enden gemeinsam.
 */
const EMERGE_MS = 900
const FRAMES = 36

/** Weicher Verlauf 0→1 zwischen `from` und 1, sanft anlaufend und lang auslaufend */
function ease(t: number, from: number): number {
  const x = Math.max(0, (t - from) / (1 - from))
  return x < 0.35 ? 0.35 * Math.pow(x / 0.35, 2.6) : 1 - 0.65 * Math.pow((1 - x) / 0.65, 2.6)
}

function emerge(el: HTMLElement, pack: DOMRect): Animation {
  const t = el.getBoundingClientRect()
  const scale = Math.min((pack.height * 0.8) / t.width, (pack.width * (SEAM - 0.06)) / t.height)
  const dx = pack.left + pack.width * SEAM - (t.height * scale) / 2 - t.left - t.width / 2
  const dy = pack.top + pack.height / 2 - t.top - t.height / 2
  const frames: Keyframe[] = []
  for (let i = 0; i <= FRAMES; i++) {
    const p = i / FRAMES
    const move = 1 - ease(p, 0.1)
    const turn = 1 - ease(p, 0.16)
    const grow = ease(p, 0.16)
    frames.push({ transform: `translate(${dx * move}px, ${dy * move}px) rotate(${90 * turn}deg) scale(${scale + (1 - scale) * grow})` })
  }
  return el.animate(frames, { duration: EMERGE_MS, fill: 'backwards' })
}

export function TicketScreen({ id }: { id: string }) {
  const { tickets, settings } = useStore()
  const ticket = tickets.find((t) => t.id === id)
  const [finale, setFinale] = useState(() => !!ticket && (ticket.done || alreadyWon(ticket)))
  // packed: noch in der Folie · emerging: gleitet gerade heraus · shown: normal
  const [stage, setStage] = useState<'packed' | 'emerging' | 'shown'>(() => (ticket && isWrapped(ticket) ? 'packed' : 'shown'))
  const [morphed] = useState(takeMorph)
  const [zenturie, setZenturie] = useState<Count | null>(null)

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
  useEffect(() => {
    if (ticket) void count(ticket, ticket.done).then(setZenturie)
  }, [id])
  // Gewonnen, aber vor dem Speichern geschlossen (oder auf zwei Geräten zusammen): jetzt abschließen
  useEffect(() => {
    if (finale && ticket && !ticket.done) updateTicket(ticket.id, { done: true, doneAt: Date.now() })
  }, [finale])
  if (!ticket) return null

  // Nur vor dem ersten Rubbeln fragen; angefangene Lose (auch von vor der Schätzfrage) bleiben ohne
  const askGuess = ticket.guess === undefined && !ticket.done && !ticket.revealed.some(Boolean) && ticket.pullsDone === 0

  const win = () => {
    updateTicket(ticket.id, { done: true, doneAt: Date.now() })
    setFinale(true)
    void count(ticket, true).then((c) => c && setZenturie(c))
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
        <a href="#/" class="btn btn-ghost btn-sm px-2 text-white">{T.los.zurueck}</a>
        <button
          type="button"
          class="btn btn-ghost btn-sm px-2 text-white"
          onClick={() => update({ settings: { ...settings, sound: !settings.sound } })}
        >
          {settings.sound ? T.los.tonAn : T.los.tonAus}
        </button>
      </header>

      <article ref={article} class={`ticket ticket-${ticket.kind} ${stage === 'packed' ? 'ticket-packed' : stage === 'emerging' ? 'ticket-emerge' : ''}`}>
        <div class="ticket-head">
          <p class="font-display text-2xl leading-none">{T.los.art[ticket.kind]}</p>
          <p class="mt-1 text-xs font-bold uppercase tracking-widest opacity-80">{T.los.unterzeile}</p>
        </div>
        <div class="ticket-module">
          <p class="text-[0.65rem] font-bold uppercase tracking-widest opacity-70">
            {T.los.modul(ticket.moduleNr)}
            {ticket.demo ? ' · Probe-Los' : ''}
          </p>
          <p class="font-bold leading-tight">{ticket.title}</p>
          {zenturie && zenturie.got >= 2 && !ticket.done && (
            <p class="mt-1 text-xs font-bold opacity-80">{T.los.zenturie(zenturie.opened, zenturie.got)}</p>
          )}
        </div>

        <div class="px-4 pb-2">
          {askGuess ? (
            <Guess ticket={ticket} onGuess={(guess) => updateTicket(ticket.id, { guess })} />
          ) : ticket.kind === 'slot' ? (
            <SlotMachine ticket={ticket} onProgress={(pullsDone) => saveProgress(ticket.id, { pullsDone })} onWin={win} />
          ) : ticket.kind === 'roulette' ? (
            <Roulette
              ticket={ticket}
              onProgress={(pullsDone) => saveProgress(ticket.id, { pullsDone })}
              onBet={(bet) => updateTicket(ticket.id, { bet })}
              onWin={win}
            />
          ) : (
            <GridTicket ticket={ticket} onProgress={(revealed) => saveProgress(ticket.id, { revealed })} onWin={win} />
          )}
        </div>

        <footer class="ticket-foot">
          <span class="font-mono text-[0.7rem] font-bold">{ticket.serial}</span>
          <span class="text-[0.55rem] leading-tight opacity-75">{T.los.kleingedrucktes}</span>
        </footer>
      </article>

      {stage !== 'shown' && <Unwrap ticket={ticket} morphed={morphed} onOpen={unwrap} onBack={() => go('#/')} />}
      {finale && <Finale ticket={ticket} zenturie={zenturie} onClose={close} />}
    </div>
  )
}

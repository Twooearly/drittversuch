import { useState } from 'preact/hooks'
import { ERROR_TEXT } from '../lib/api'
import { tierOf } from '../lib/grades'
import { enablePush, isIOS, isStandalone, pushSupported } from '../lib/push'
import { addTickets, useStore } from '../lib/store'
import { sync, syncErrorKind } from '../lib/sync'
import { createDemoTicket } from '../lib/tickets'
import type { Ticket } from '../lib/types'
import { KIND_NAME } from './TicketScreen'

function when(ts?: number): string {
  return ts ? new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''
}

function PushBanner() {
  const { pushEndpoint } = useStore()
  const [state, setState] = useState<'idle' | 'busy' | 'denied' | 'error'>('idle')
  if (pushEndpoint) return null

  if (!pushSupported()) {
    return (
      <div class="alert alert-warning mb-4 text-sm">
        {!isSecureContext
          ? 'Benachrichtigungen brauchen eine sichere Verbindung (https). Über diese Adresse geht nur das Rubbeln.'
          : isIOS() && !isStandalone()
          ? 'Für Benachrichtigungen: Teilen-Menü → „Zum Home-Bildschirm“, dann Naklos von dort öffnen.'
          : 'Dieser Browser kann keine Benachrichtigungen. Schau einfach ab und zu rein.'}
      </div>
    )
  }
  return (
    <div class="alert mb-4 flex-col items-stretch gap-2 text-sm sm:flex-row sm:items-center">
      <span>
        {state === 'denied'
          ? 'Benachrichtigungen sind blockiert. Erlaube sie in den Einstellungen deines Handys.'
          : state === 'error'
            ? 'Das hat nicht geklappt. Versuch es nochmal.'
            : 'Lass dich benachrichtigen, sobald ein neues Los da ist.'}
      </span>
      <button
        type="button"
        class="btn btn-primary btn-sm"
        disabled={state === 'busy'}
        onClick={async () => {
          setState('busy')
          const result = await enablePush()
          setState(result === 'ok' ? 'idle' : result === 'denied' ? 'denied' : 'error')
        }}
      >
        {state === 'busy' ? <span class="loading loading-spinner loading-xs" /> : 'Einschalten'}
      </button>
    </div>
  )
}

function NewTicket({ ticket, index }: { ticket: Ticket; index: number }) {
  const started = ticket.revealed.some(Boolean) || ticket.pullsDone > 0
  return (
    <a href={`#/los/${ticket.id}`} class={`ticket-mini ticket-${ticket.kind}`} style={{ animationDelay: `${index * 0.35}s` }}>
      <span class="badge badge-secondary absolute -top-2 -right-2 font-bold shadow">{started ? 'ANGERUBBELT' : 'NEU'}</span>
      <p class="font-display text-lg leading-none">{KIND_NAME[ticket.kind]}</p>
      <p class="mt-2 font-bold leading-tight">{ticket.title}</p>
      <p class="mt-1 text-xs opacity-80">
        {ticket.moduleNr}
        {ticket.demo ? ' · Probe-Los' : ''}
      </p>
      <span class="ticket-mini-cta">Jetzt rubbeln ›</span>
    </a>
  )
}

export function Home() {
  const { tickets, creds } = useStore()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const open = tickets.filter((t) => !t.done)
  const done = tickets.filter((t) => t.done && !t.demo).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))

  const check = async () => {
    setBusy(true)
    setNote('')
    try {
      const n = await sync()
      setNote(n ? '' : 'Noch nichts Neues. Wir melden uns.')
    } catch (e) {
      setNote(ERROR_TEXT[syncErrorKind(e)])
    }
    setBusy(false)
  }

  const demo = () => {
    const t = createDemoTicket()
    addTickets([t])
    location.hash = `#/los/${t.id}`
  }

  return (
    <div class="screen">
      <header class="flex items-center justify-between pb-4">
        <h1 class="logo font-display">NAKLOS</h1>
        <a href="#/einstellungen" class="btn btn-ghost btn-sm px-2 text-white">Einstellungen</a>
      </header>

      <PushBanner />

      {open.length > 0 ? (
        <section>
          <h2 class="section-title">
            {open.length === 1 ? 'Ein Los wartet auf dich' : `${open.length} Lose warten auf dich`}
          </h2>
          <div class="grid gap-5 pt-2">
            {open.map((t, i) => (
              <NewTicket key={t.id} ticket={t} index={i} />
            ))}
          </div>
        </section>
      ) : (
        <section class="panel text-center">
          <p class="font-display text-xl">Kein Los da</p>
          <p class="mt-1 text-sm opacity-80">Sobald eine neue Note im CIS steht, bekommst du hier dein Rubbellos.</p>
        </section>
      )}

      <div class="mt-5 grid grid-cols-2 gap-3">
        <button type="button" class="btn btn-secondary" disabled={busy || !creds} onClick={check}>
          {busy ? <span class="loading loading-spinner loading-sm" /> : 'Jetzt nachsehen'}
        </button>
        <button type="button" class="btn btn-neutral" onClick={demo}>
          Probe-Los
        </button>
      </div>
      {note && (
        <p class="mt-3 text-center text-sm font-bold text-white" aria-live="polite">
          {note}
        </p>
      )}

      {done.length > 0 && (
        <section class="mt-8">
          <h2 class="section-title">Sammlung</h2>
          <ul class="panel divide-y divide-base-300 p-0">
            {done.map((t) => (
              <li key={t.id}>
                <a href={`#/los/${t.id}`} class="flex items-center gap-3 px-4 py-3">
                  <span class={`grade-chip grade-${tierOf(t.value, t.status)} font-display`}>{t.label}</span>
                  <span class="min-w-0 flex-1">
                    <span class="block truncate font-bold">{t.title}</span>
                    <span class="block text-xs opacity-70">
                      {t.moduleNr} · {when(t.doneAt)}
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

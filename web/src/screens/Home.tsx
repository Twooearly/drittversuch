import { useEffect, useState } from 'preact/hooks'
import { EyeIcon, EyeOffIcon, GearIcon, RefreshIcon } from '../components/icons'
import { PULL_THRESHOLD, usePullToRefresh } from '../components/usePullToRefresh'
import { ERROR_TEXT } from '../lib/api'
import { tierOf } from '../lib/grades'
import { enablePush, isIOS, isStandalone, pushProblem, pushSupported, type PushResult } from '../lib/push'
import { update, useStore } from '../lib/store'
import { sync, syncErrorKind } from '../lib/sync'
import { isWrapped, stackOrder } from '../lib/tickets'
import { go } from '../lib/transition'
import { PackMini } from '../components/Pack'
import type { Ticket } from '../lib/types'
import { KIND_NAME } from './TicketScreen'

function when(ts?: number): string {
  return ts ? new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''
}

/** Das CIS lehnt den gespeicherten Login ab: neues Passwort eingeben, Sammlung und Lose bleiben erhalten */
function ReLogin() {
  const { creds, loginFailed } = useStore()
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!loginFailed || !creds) return null

  const submit = async (e: Event) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await sync({ user: creds.user, pass })
    } catch (err) {
      setError(ERROR_TEXT[syncErrorKind(err)])
    }
    setBusy(false)
  }

  return (
    <form class="panel mb-4" onSubmit={submit}>
      <p class="font-bold">Das CIS hat dein Passwort abgelehnt.</p>
      <p class="mt-1 text-sm">Hast du es geändert? Gib das neue ein – deine Lose und deine Sammlung bleiben erhalten.</p>
      <input
        class="input mt-3 w-full"
        type="password"
        value={pass}
        onInput={(e) => setPass(e.currentTarget.value)}
        placeholder={`Neues Passwort für ${creds.user}`}
        autocomplete="current-password"
        required
      />
      {error && (
        <p class="mt-3 text-sm font-bold text-error" role="alert">
          {error}
        </p>
      )}
      <button class="btn btn-primary mt-3 w-full" disabled={busy}>
        {busy ? <span class="loading loading-spinner loading-sm" /> : 'Neu anmelden'}
      </button>
    </form>
  )
}

function PushBanner() {
  const { pushEndpoint } = useStore()
  const [state, setState] = useState<'idle' | 'busy' | Exclude<PushResult, 'ok'>>('idle')
  if (pushEndpoint) return null

  if (!pushSupported()) {
    return (
      <div class="alert alert-warning mb-4 text-sm">
        {!isSecureContext
          ? 'Benachrichtigungen brauchen eine sichere Verbindung (https). Über diese Adresse geht nur das Rubbeln.'
          : isIOS() && !isStandalone()
          ? 'Für Benachrichtigungen: Teilen-Menü → „Zum Home-Bildschirm“, dann Drittversuch von dort öffnen.'
          : 'Dieser Browser kann keine Benachrichtigungen. Schau einfach ab und zu rein.'}
      </div>
    )
  }
  return (
    <div class="alert mb-4 flex-col items-stretch gap-2 text-sm sm:flex-row sm:items-center">
      <span>
        {state === 'idle' || state === 'busy' ? 'Lass dich benachrichtigen, sobald ein neues Los da ist.' : pushProblem(state)}
      </span>
      <button
        type="button"
        class="btn btn-primary btn-sm"
        disabled={state === 'busy'}
        onClick={async () => {
          setState('busy')
          const result = await enablePush()
          setState(result === 'ok' ? 'idle' : result)
        }}
      >
        {state === 'busy' ? <span class="loading loading-spinner loading-xs" /> : 'Einschalten'}
      </button>
    </div>
  )
}

function badgeOf(ticket: Ticket): string {
  if (ticket.revealed.some(Boolean) || ticket.pullsDone > 0) return 'ANGERUBBELT'
  return ticket.backfill ? 'NACHGEHOLT' : 'NEU'
}

/** Ungerubbelte Lose als Stapel: oben das nächste, dahinter lugen die folgenden hervor */
function Stack({ tickets }: { tickets: Ticket[] }) {
  const [top, ...rest] = tickets
  const behind = rest.slice(0, 2)
  const sub = top.demo ? ' · Probe-Los' : top.backfill && top.gradedAt ? ` · eingetragen am ${when(top.gradedAt)}` : ''

  // Oben liegt eine Packung: die Los-Art bleibt bis zum Aufreißen eine Überraschung
  if (isWrapped(top)) {
    return (
      <>
        <div class="pile pile-packs" style={{ '--behind': behind.length }}>
          {behind
            .map((t, i) => (
              <div key={t.id} class={`pile-back pile-back-${i + 1}`} aria-hidden="true">
                <PackMini />
              </div>
            ))
            .reverse()}
          <a
            href={`#/los/${top.id}`}
            class="pack-link pile-top"
            aria-label={`Packung öffnen: ${top.title}`}
            onClick={(e) => {
              e.preventDefault()
              go(`#/los/${top.id}`)
            }}
          >
            <PackMini ticket={top} name />
            <span class="badge badge-secondary absolute -top-2 -right-2 font-bold shadow">{badgeOf(top)}</span>
          </a>
        </div>
        <p class="pack-cta">Antippen und aufreißen ›</p>
        {top.backfill && top.gradedAt && <p class="pack-sub">eingetragen am {when(top.gradedAt)}</p>}
      </>
    )
  }

  return (
    <div class="pile" style={{ '--behind': behind.length }}>
      {behind
        .map((t, i) => (
          <div key={t.id} class={`ticket-mini ${isWrapped(t) ? 'ticket-wrapped' : `ticket-${t.kind}`} pile-back pile-back-${i + 1}`} aria-hidden="true" />
        ))
        .reverse()}
      <a href={`#/los/${top.id}`} class={`ticket-mini ticket-${top.kind} pile-top`}>
        <span class="badge badge-secondary absolute -top-2 -right-2 font-bold shadow">{badgeOf(top)}</span>
        <p class="font-display text-lg leading-none">{KIND_NAME[top.kind]}</p>
        <p class="mt-2 font-bold leading-tight">{top.title}</p>
        <p class="mt-1 text-xs opacity-80">
          {top.moduleNr}
          {sub}
        </p>
        <span class="ticket-mini-cta">Jetzt rubbeln ›</span>
      </a>
    </div>
  )
}

export function Home() {
  const { tickets, settings } = useStore()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const open = stackOrder(tickets)
  const done = tickets.filter((t) => t.done && !t.demo).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
  const hidden = !!settings.hideGrades

  const refresh = async () => {
    if (busy) return
    setBusy(true)
    setNote('')
    try {
      const n = await sync()
      setNote(n === 0 ? 'Noch nichts Neues.' : n === 1 ? 'Ein neues Los!' : `${n} neue Lose!`)
    } catch (e) {
      setNote(ERROR_TEXT[syncErrorKind(e)])
    }
    setBusy(false)
  }
  const pull = usePullToRefresh(() => void refresh(), busy)

  // Hinweis nach dem Aktualisieren verschwindet von selbst
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(''), 3500)
    return () => clearTimeout(t)
  }, [note])

  return (
    <div class="screen">
      <div class={`pull-indicator ${pull > 0 ? 'is-dragging' : ''}`} style={{ height: `${busy ? 44 : pull * 0.6}px`, opacity: busy ? 1 : Math.min(1, pull / PULL_THRESHOLD) }} aria-hidden="true">
        <span class={busy ? 'is-spinning' : ''} style={busy ? undefined : { transform: `rotate(${pull * 3}deg)` }}>
          <RefreshIcon />
        </span>
      </div>

      <header class="flex items-center justify-between pb-4">
        <div class="brand">
          <img src="/favicon.svg" alt="" class="brand-los" />
          <h1 class="logo font-display">DRITTVERSUCH</h1>
        </div>
        <nav class="flex items-center gap-1 text-white">
          <button
            type="button"
            class="icon-btn"
            aria-pressed={hidden}
            aria-label={hidden ? 'Noten zeigen' : 'Noten ausblenden'}
            title={hidden ? 'Noten zeigen' : 'Noten ausblenden'}
            onClick={() => update({ settings: { ...settings, hideGrades: !hidden } })}
          >
            {hidden ? <EyeOffIcon /> : <EyeIcon />}
          </button>
          <button type="button" class="icon-btn" aria-label="Aktualisieren" title="Aktualisieren" disabled={busy} onClick={refresh}>
            <span class={busy ? 'is-spinning' : ''}>
              <RefreshIcon />
            </span>
          </button>
          <a href="#/einstellungen" class="icon-btn" aria-label="Einstellungen" title="Einstellungen">
            <GearIcon />
          </a>
        </nav>
      </header>

      {note && (
        <p class="toast-note" aria-live="polite">
          {note}
        </p>
      )}

      <ReLogin />
      <PushBanner />

      {open.length > 0 ? (
        <section>
          <h2 class="section-title">
            {open.length === 1 ? 'Ein Los wartet auf dich' : `${open.length} Lose auf deinem Stapel`}
          </h2>
          <div class="pt-2">
            <Stack tickets={open} />
          </div>
        </section>
      ) : (
        <section class="panel text-center">
          <p class="font-display text-xl">Kein Los da</p>
          <p class="mt-1 text-sm opacity-80">Sobald eine neue Note im CIS steht, bekommst du hier dein Rubbellos. Zum Nachsehen runterziehen.</p>
        </section>
      )}

      {done.length > 0 && (
        <section class="mt-8">
          <h2 class="section-title">Sammlung</h2>
          <ul class="panel divide-y divide-base-300 p-0">
            {done.map((t) => (
              <li key={t.id}>
                <a href={`#/los/${t.id}`} class="flex items-center gap-3 px-4 py-3">
                  {hidden ? (
                    <span class="grade-chip grade-hidden font-display" aria-label="Note ausgeblendet">
                      ?
                    </span>
                  ) : (
                    <span class={`grade-chip grade-${tierOf(t.value, t.status)} font-display`}>{t.label}</span>
                  )}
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

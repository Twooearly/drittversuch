import { useEffect, useState } from 'preact/hooks'
import { EyeIcon, EyeOffIcon, GearIcon, RefreshIcon } from '../components/icons'
import { PULL_THRESHOLD, usePullToRefresh } from '../components/usePullToRefresh'
import { ERROR_TEXT } from '../lib/api'
import { average, guessResult, tierOf } from '../lib/grades'
import { enablePush, isIOS, isStandalone, pushProblem, pushSupported, type PushResult } from '../lib/push'
import { update, useStore } from '../lib/store'
import { sync, syncErrorKind } from '../lib/sync'
import { stackOrder } from '../lib/tickets'
import { Stack } from '../components/Stack'
import { T } from '../texte'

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
      <p class="font-bold">{T.neuAnmelden.titel}</p>
      <p class="mt-1 text-sm">{T.neuAnmelden.text}</p>
      <input
        class="input mt-3 w-full"
        type="password"
        value={pass}
        onInput={(e) => setPass(e.currentTarget.value)}
        placeholder={T.neuAnmelden.feld(creds.user)}
        autocomplete="current-password"
        required
      />
      {error && (
        <p class="mt-3 text-sm font-bold text-error" role="alert">
          {error}
        </p>
      )}
      <button class="btn btn-primary mt-3 w-full" disabled={busy}>
        {busy ? <span class="loading loading-spinner loading-sm" /> : T.neuAnmelden.knopf}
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
          ? T.pushHinweis.unsicher
          : isIOS() && !isStandalone()
          ? T.pushHinweis.iphone
          : T.pushHinweis.nichtMoeglich}
      </div>
    )
  }
  return (
    <div class="alert mb-4 flex-col items-stretch gap-2 text-sm sm:flex-row sm:items-center">
      <span>
        {state === 'idle' || state === 'busy' ? T.pushHinweis.angebot : pushProblem(state)}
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
        {state === 'busy' ? <span class="loading loading-spinner loading-xs" /> : T.pushHinweis.knopf}
      </button>
    </div>
  )
}

export function Home() {
  const { tickets, settings } = useStore()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const open = stackOrder(tickets)
  const done = tickets.filter((t) => t.done && !t.demo).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
  const schnitt = average(done)
  const hidden = !!settings.hideGrades

  const refresh = async () => {
    if (busy) return
    setBusy(true)
    setNote('')
    try {
      const n = await sync()
      setNote(n === 0 ? T.start.nichtsNeues : T.start.neueLose(n))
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
          <h1 class="logo font-display">{T.app.logo}</h1>
        </div>
        <nav class="flex items-center gap-1 text-white">
          <button
            type="button"
            class="icon-btn"
            aria-pressed={hidden}
            aria-label={hidden ? T.start.notenZeigen : T.start.notenAusblenden}
            title={hidden ? T.start.notenZeigen : T.start.notenAusblenden}
            onClick={() => update({ settings: { ...settings, hideGrades: !hidden } })}
          >
            {hidden ? <EyeOffIcon /> : <EyeIcon />}
          </button>
          <button type="button" class="icon-btn" aria-label={T.start.aktualisieren} title={T.start.aktualisieren} disabled={busy} onClick={refresh}>
            <span class={busy ? 'is-spinning' : ''}>
              <RefreshIcon />
            </span>
          </button>
          <a href="#/einstellungen" class="icon-btn" aria-label={T.start.einstellungen} title={T.start.einstellungen}>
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
            {T.start.stapelTitel(open.length)}
          </h2>
          <div class="pt-2">
            <Stack tickets={open} />
          </div>
        </section>
      ) : (
        <section class="panel text-center">
          <p class="font-display text-xl">{T.start.leerTitel}</p>
          <p class="mt-1 text-sm opacity-80">{T.start.leerText}</p>
        </section>
      )}

      {done.length > 0 && (
        <section class="mt-8">
          <h2 class="section-title flex items-baseline justify-between">
            {T.start.sammlung}
            {!hidden && schnitt !== null && <span class="text-sm">{T.start.schnitt(schnitt.toFixed(2).replace('.', ','))}</span>}
          </h2>
          <ul class="panel divide-y divide-base-300 p-0">
            {done.map((t) => (
              <li key={t.id}>
                <a href={`#/los/${t.id}`} class="flex items-center gap-3 px-4 py-3">
                  {hidden ? (
                    <span class="grade-chip grade-hidden font-display" aria-label={T.start.noteAusgeblendet}>
                      {T.start.noteVerdeckt}
                    </span>
                  ) : (
                    <span class={`grade-chip grade-${tierOf(t.value, t.status)} font-display`}>{t.label}</span>
                  )}
                  <span class="min-w-0 flex-1">
                    <span class="block truncate font-bold">
                      {guessResult(t.guess, t.label) === 'exact' && <span title={T.start.getroffen} aria-label={T.start.getroffen}>🎯 </span>}
                      {t.title}
                    </span>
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

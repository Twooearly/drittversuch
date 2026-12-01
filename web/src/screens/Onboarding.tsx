import { useEffect, useState } from 'preact/hooks'
import { ApiError, ERROR_TEXT, checkCode } from '../lib/api'
import { CheckIcon, CopyIcon } from '../components/icons'
import { LOGIN_EXAMPLE, isValidLogin, normalizeLogin } from '../lib/login'
import { enablePush, isIOS, isStandalone, pushProblem, pushSupported } from '../lib/push'
import { addTickets, getState, update } from '../lib/store'
import { END_NOTICE, type EndReason, sync, syncErrorKind, takeCancelledDeletion } from '../lib/sync'
import { createDemoTicket, stackOrder } from '../lib/tickets'

type Step = 'install' | 'code' | 'login' | 'push' | 'demo'

interface InstallPrompt extends Event {
  prompt: () => Promise<void>
}
let installPrompt: InstallPrompt | null = null
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installPrompt = e as InstallPrompt
})

/** Code zum Mitnehmen: die installierte App hat ihren eigenen Speicher und kennt ihn noch nicht */
function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Ohne Zwischenablage: Code markieren, dann geht Kopieren von Hand
      const el = document.getElementById('invite-code')
      if (el) getSelection()?.selectAllChildren(el)
    }
  }
  return (
    <button type="button" class={`copy-chip mt-2 ${copied ? 'is-copied' : ''}`} onClick={copy} aria-label={copied ? 'Code kopiert' : 'Code kopieren'}>
      {copied ? <CheckIcon /> : <CopyIcon />}
      <span id="invite-code" class="font-mono">
        {code}
      </span>
    </button>
  )
}

const ENDED_TEXT: Record<EndReason, string> = {
  requested: 'Löschung beantragt. In 30 Tagen werden deine Daten vom Server gelöscht. Meldest du dich vorher wieder an, wird die Löschung abgebrochen.',
  pending: 'Du wurdest abgemeldet, weil die Löschung deiner Daten beantragt wurde. Meldest du dich innerhalb von 30 Tagen wieder an, wird sie abgebrochen.',
  gone: 'Deine Daten wurden wie beantragt vom Server gelöscht. Du kannst jederzeit neu anfangen.',
}

export function Onboarding() {
  // Auf dem iPhone hat die installierte App einen eigenen Speicher: erst installieren, dann anmelden
  const needsInstall = isIOS() && !isStandalone()
  const [step, setStep] = useState<Step>(needsInstall ? 'install' : getState().code ? 'login' : 'code')
  const [code, setCode] = useState(getState().code)
  const [user, setUser] = useState('')
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [canInstall, setCanInstall] = useState(!!installPrompt)
  // Nach einer Abmeldung wegen Löschung einmal erklären, was passiert ist
  const [ended] = useState(() => {
    try {
      const reason = sessionStorage.getItem(END_NOTICE) as EndReason | null
      sessionStorage.removeItem(END_NOTICE)
      return reason
    } catch {
      return null
    }
  })
  const [cancelled, setCancelled] = useState(false)
  const [count, setCount] = useState(0)
  // Stand, der von anderen Geräten übernommen wurde
  const [restored, setRestored] = useState<{ open: number; done: number } | null>(null)

  useEffect(() => {
    const on = () => setCanInstall(true)
    addEventListener('beforeinstallprompt', on)
    return () => removeEventListener('beforeinstallprompt', on)
  }, [])

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(ERROR_TEXT[e instanceof ApiError ? e.kind : syncErrorKind(e)])
    }
    setBusy(false)
  }

  const submitCode = (e: Event) => {
    e.preventDefault()
    void run(async () => {
      await checkCode(code.trim())
      update({ code: code.trim() })
      setStep('login')
    })
  }

  const submitLogin = (e: Event) => {
    e.preventDefault()
    const login = normalizeLogin(user)
    setUser(login)
    if (!isValidLogin(login)) {
      setError(`Dein CIS-Login ist deine Hochschul-Mail, z. B. ${LOGIN_EXAMPLE}.`)
      return
    }
    void run(async () => {
      const fresh = await sync({ user: login, pass })
      setCancelled(takeCancelledDeletion())
      const real = getState().tickets.filter((t) => !t.demo)
      const open = stackOrder(real).length
      setCount(open)
      setRestored(real.length > fresh ? { open, done: real.length - open } : null)
      setStep('push')
    })
  }

  const toStack = () => {
    update({ onboarded: true })
    location.hash = '#/'
  }

  const finish = () => {
    const t = createDemoTicket('grid3')
    addTickets([t])
    update({ onboarded: true })
    location.hash = `#/los/${t.id}`
  }

  return (
    <div class="screen flex min-h-dvh flex-col justify-center">
      <div class="pb-6 text-center text-white">
        <img src="/favicon.svg" alt="" class="mx-auto mb-3 w-32" />
        <h1 class="logo font-display text-5xl">DRITTVERSUCH</h1>
        <p class="mt-2 font-bold">Deine Noten. Als Rubbellos.</p>
      </div>

      {ended && step !== 'push' && step !== 'demo' && (
        <p class="panel mb-4 text-sm" role="status">
          {ENDED_TEXT[ended]}
        </p>
      )}

      <div class="panel">
        {step === 'install' && (
          <>
            <h2 class="font-display text-xl">Erst installieren</h2>
            <p class="mt-2 text-sm">Damit dich Drittversuch benachrichtigen kann, muss die App auf deinem Home-Bildschirm liegen:</p>
            <ol class="mt-3 list-decimal space-y-1 pl-5 text-sm font-bold">
              <li>Unten auf das Teilen-Symbol tippen</li>
              <li>„Zum Home-Bildschirm“ wählen</li>
              <li>Drittversuch vom Home-Bildschirm öffnen</li>
            </ol>
            {code && (
              <>
                <p class="mt-3 text-sm">Dein Einladungscode für gleich:</p>
                <CopyCode code={code} />
              </>
            )}
            <button type="button" class="btn btn-ghost btn-sm mt-4 w-full" onClick={() => setStep(code ? 'login' : 'code')}>
              Ohne Benachrichtigungen im Browser weitermachen
            </button>
          </>
        )}

        {step === 'code' && (
          <form onSubmit={submitCode}>
            <h2 class="font-display text-xl">Einladungscode</h2>
            <p class="mt-2 text-sm">Den Code bekommst du von der Person, die Drittversuch für deine Zenturie betreibt.</p>
            <input
              class="input mt-4 w-full font-mono"
              value={code}
              onInput={(e) => setCode(e.currentTarget.value)}
              placeholder="Code"
              autocapitalize="off"
              autocomplete="off"
              required
            />
            {error && (
              <p class="mt-3 text-sm font-bold text-error" role="alert">
                {error}
              </p>
            )}
            <button class="btn btn-primary mt-4 w-full" disabled={busy}>
              {busy ? <span class="loading loading-spinner loading-sm" /> : 'Weiter'}
            </button>
          </form>
        )}

        {step === 'login' && (
          <form onSubmit={submitLogin}>
            <h2 class="font-display text-xl">CIS-Login</h2>
            <p class="mt-2 text-sm">
              Dein Login bleibt auf diesem Gerät. Der Drittversuch-Server reicht ihn nur zum Abruf ans CIS durch. Deine Lose speichert er nur
              verschlüsselt, damit du sie auf jedem Gerät hast.
            </p>
            <input
              class="input mt-4 w-full"
              value={user}
              onInput={(e) => setUser(e.currentTarget.value)}
              placeholder={LOGIN_EXAMPLE}
              aria-label="CIS-Login"
              type="text"
              inputMode="email"
              autocapitalize="off"
              autocorrect="off"
              spellcheck={false}
              autocomplete="username"
              required
            />
            <input
              class="input mt-3 w-full"
              type="password"
              value={pass}
              onInput={(e) => setPass(e.currentTarget.value)}
              placeholder="Passwort"
              autocomplete="current-password"
              required
            />
            {error && (
              <p class="mt-3 text-sm font-bold text-error" role="alert">
                {error}
              </p>
            )}
            <button class="btn btn-primary mt-4 w-full" disabled={busy}>
              {busy ? <span class="loading loading-spinner loading-sm" /> : 'Anmelden'}
            </button>
            {busy && <p class="mt-2 text-center text-xs opacity-70">Das CIS braucht ein paar Sekunden …</p>}
          </form>
        )}

        {step === 'push' && (
          <>
            <h2 class="font-display text-xl">Angemeldet</h2>
            <p class="mt-2 text-sm">
              {cancelled
                ? `Willkommen zurück! Die Löschung ist abgebrochen, dein Stand ist wieder da: ${restored?.open === 1 ? 'ein Los' : `${restored?.open ?? 0} Lose`} auf dem Stapel, ${restored?.done ?? 0} in der Sammlung.`
                : restored
                ? `Willkommen zurück! Dein Stand von deinen anderen Geräten ist da: ${restored.open === 1 ? 'ein Los' : `${restored.open} Lose`} auf dem Stapel, ${restored.done} in der Sammlung.`
                : count === 0
                ? 'Im CIS steht noch keine Note. Für jede neue bekommst du ein Rubbellos.'
                : count === 1
                  ? 'Für deine bisherige Note liegt ein Los auf deinem Stapel – und für jede neue kommt eins dazu.'
                  : `Für deine ${count} bisherigen Noten liegen ${count} Lose auf deinem Stapel – und für jede neue kommt eins dazu.`}
            </p>
            {canInstall && !isStandalone() && (
              <button
                type="button"
                class="btn btn-neutral mt-4 w-full"
                onClick={async () => {
                  await installPrompt?.prompt()
                  setCanInstall(false)
                }}
              >
                Drittversuch installieren
              </button>
            )}
            {error && (
              <p class="mt-3 text-sm font-bold text-error" role="alert">
                {error}
              </p>
            )}
            {pushSupported() ? (
              <button
                type="button"
                class="btn btn-primary mt-3 w-full"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const result = await enablePush()
                    if (result === 'ok') setStep('demo')
                    else setError(pushProblem(result))
                  })
                }
              >
                {busy ? <span class="loading loading-spinner loading-sm" /> : 'Benachrichtigungen einschalten'}
              </button>
            ) : (
              <p class="mt-3 text-sm opacity-80">Dieser Browser kann keine Benachrichtigungen – schau einfach ab und zu rein.</p>
            )}
            <button type="button" class="btn btn-ghost btn-sm mt-2 w-full" onClick={() => setStep('demo')}>
              Später
            </button>
          </>
        )}

        {step === 'demo' && (
          <>
            <h2 class="font-display text-xl">Alles bereit</h2>
            {count > 0 ? (
              <>
                <p class="mt-2 text-sm">{count === 1 ? 'Dein Los wartet.' : `${count} Lose warten.`} Viel Glück beim Rubbeln!</p>
                <button type="button" class="btn btn-primary btn-lg mt-4 w-full" onClick={toStack}>
                  Zum Stapel
                </button>
                {/* Probe-Los: vor dem Livegang entfernen */}
                <button type="button" class="btn btn-ghost btn-sm mt-2 w-full" onClick={finish}>
                  Erst ein Probe-Los
                </button>
              </>
            ) : (
              <>
                <p class="mt-2 text-sm">Zum Warmwerden gibt es ein Probe-Los mit erfundener Note.</p>
                <button type="button" class="btn btn-primary btn-lg mt-4 w-full" onClick={finish}>
                  Probe-Los rubbeln
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}

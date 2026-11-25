import { useEffect, useState } from 'preact/hooks'
import { ApiError, ERROR_TEXT, checkCode } from '../lib/api'
import { enablePush, isIOS, isStandalone, pushProblem, pushSupported } from '../lib/push'
import { addTickets, getState, update } from '../lib/store'
import { sync, syncErrorKind } from '../lib/sync'
import { createDemoTicket } from '../lib/tickets'

type Step = 'install' | 'code' | 'login' | 'push' | 'demo'

interface InstallPrompt extends Event {
  prompt: () => Promise<void>
}
let installPrompt: InstallPrompt | null = null
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installPrompt = e as InstallPrompt
})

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
    void run(async () => {
      await sync({ user: user.trim(), pass })
      setStep('push')
    })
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
        <h1 class="logo font-display text-5xl">NAKLOS</h1>
        <p class="mt-2 font-bold">Deine Noten. Als Rubbellos.</p>
      </div>

      <div class="panel">
        {step === 'install' && (
          <>
            <h2 class="font-display text-xl">Erst installieren</h2>
            <p class="mt-2 text-sm">Damit dich Naklos benachrichtigen kann, muss es auf deinem Home-Bildschirm liegen:</p>
            <ol class="mt-3 list-decimal space-y-1 pl-5 text-sm font-bold">
              <li>Unten auf das Teilen-Symbol tippen</li>
              <li>„Zum Home-Bildschirm“ wählen</li>
              <li>Naklos vom Home-Bildschirm öffnen</li>
            </ol>
            {code && (
              <p class="mt-3 text-sm">
                Dein Einladungscode für gleich: <strong class="font-mono">{code}</strong>
              </p>
            )}
            <button type="button" class="btn btn-ghost btn-sm mt-4 w-full" onClick={() => setStep(code ? 'login' : 'code')}>
              Ohne Benachrichtigungen im Browser weitermachen
            </button>
          </>
        )}

        {step === 'code' && (
          <form onSubmit={submitCode}>
            <h2 class="font-display text-xl">Einladungscode</h2>
            <p class="mt-2 text-sm">Den Code bekommst du von der Person, die Naklos für deine Zenturie betreibt.</p>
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
              Dein Login bleibt auf diesem Gerät. Der Naklos-Server reicht ihn nur zum Abruf ans CIS durch und speichert weder Login
              noch Noten.
            </p>
            <input
              class="input mt-4 w-full"
              value={user}
              onInput={(e) => setUser(e.currentTarget.value)}
              placeholder="Benutzername"
              autocapitalize="off"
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
              Deine bisherigen Noten kennst du schon – Lose gibt es ab jetzt für jede <strong>neue</strong> Note.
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
                Naklos installieren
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
            <p class="mt-2 text-sm">Zum Warmwerden gibt es ein Probe-Los mit erfundener Note.</p>
            <button type="button" class="btn btn-primary btn-lg mt-4 w-full" onClick={finish}>
              Probe-Los rubbeln
            </button>
          </>
        )}
      </div>
    </div>
  )
}

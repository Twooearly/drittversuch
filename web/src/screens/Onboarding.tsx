import { useEffect, useState } from 'preact/hooks'
import { ApiError, ERROR_TEXT, checkCode } from '../lib/api'
import { CheckIcon, CopyIcon } from '../components/icons'
import { LOGIN_EXAMPLE, isValidLogin, normalizeLogin } from '../lib/login'
import { enablePush, isAndroid, isIOS, isStandalone, pushProblem, pushSupported } from '../lib/push'
import { addTickets, getState, update } from '../lib/store'
import { END_NOTICE, type EndReason, sync, syncErrorKind, takeCancelledDeletion } from '../lib/sync'
import { createDemoTicket, stackOrder } from '../lib/tickets'
import { T } from '../texte'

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
    <button type="button" class={`copy-chip mt-2 ${copied ? 'is-copied' : ''}`} onClick={copy} aria-label={copied ? T.onboarding.installieren.kopiert : T.onboarding.installieren.kopieren}>
      {copied ? <CheckIcon /> : <CopyIcon />}
      <span id="invite-code" class="font-mono">
        {code}
      </span>
    </button>
  )
}

const ENDED_TEXT: Record<EndReason, string> = T.onboarding.beendet

export function Onboarding() {
  // Auf dem iPhone hat die installierte App einen eigenen Speicher: erst installieren, dann anmelden.
  // Android teilt den Speicher mit dem Browser, bekommt den Hinweis aber auch
  const android = isAndroid()
  const needsInstall = (isIOS() || android) && !isStandalone()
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
      setError(T.onboarding.login.ungueltig(LOGIN_EXAMPLE))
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
        <h1 class="logo font-display text-5xl">{T.app.logo}</h1>
        <p class="mt-2 font-bold">{T.onboarding.slogan}</p>
      </div>

      {ended && step !== 'push' && step !== 'demo' && (
        <p class="panel mb-4 text-sm" role="status">
          {ENDED_TEXT[ended]}
        </p>
      )}

      <div class="panel">
        {step === 'install' && !android && (
          <>
            <h2 class="font-display text-xl">{T.onboarding.installieren.titel}</h2>
            <p class="mt-2 text-sm">{T.onboarding.installieren.text}</p>
            <ol class="mt-3 list-decimal space-y-1 pl-5 text-sm font-bold">
              {T.onboarding.installieren.schritte.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
            {code && (
              <>
                <p class="mt-3 text-sm">{T.onboarding.installieren.code}</p>
                <CopyCode code={code} />
              </>
            )}
            <button type="button" class="btn btn-ghost btn-sm mt-4 w-full" onClick={() => setStep(code ? 'login' : 'code')}>
              {T.onboarding.installieren.ueberspringen}
            </button>
          </>
        )}

        {step === 'install' && android && (
          <>
            <h2 class="font-display text-xl">{T.onboarding.installieren.android.titel}</h2>
            <p class="mt-2 text-sm">{T.onboarding.installieren.android.text}</p>
            {canInstall ? (
              <button
                type="button"
                class="btn btn-primary mt-4 w-full"
                onClick={async () => {
                  await installPrompt?.prompt()
                  setCanInstall(false)
                  setStep(code ? 'login' : 'code')
                }}
              >
                {T.onboarding.installieren.android.knopf}
              </button>
            ) : (
              <ol class="mt-3 list-decimal space-y-1 pl-5 text-sm font-bold">
                {T.onboarding.installieren.android.schritte.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            )}
            <button type="button" class="btn btn-ghost btn-sm mt-4 w-full" onClick={() => setStep(code ? 'login' : 'code')}>
              {T.onboarding.installieren.android.ueberspringen}
            </button>
          </>
        )}

        {step === 'code' && (
          <form onSubmit={submitCode}>
            <h2 class="font-display text-xl">{T.onboarding.code.titel}</h2>
            <p class="mt-2 text-sm">{T.onboarding.code.text}</p>
            <input
              class="input mt-4 w-full font-mono"
              value={code}
              onInput={(e) => setCode(e.currentTarget.value)}
              placeholder={T.onboarding.code.feld}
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
              {busy ? <span class="loading loading-spinner loading-sm" /> : T.onboarding.code.knopf}
            </button>
          </form>
        )}

        {step === 'login' && (
          <form onSubmit={submitLogin}>
            <h2 class="font-display text-xl">{T.onboarding.login.titel}</h2>
            <ul class="mt-2 list-disc space-y-1 pl-5 text-sm">
              {T.onboarding.login.punkte.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
            <input
              class="input mt-4 w-full"
              value={user}
              onInput={(e) => setUser(e.currentTarget.value)}
              placeholder={LOGIN_EXAMPLE}
              aria-label={T.onboarding.login.titel}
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
              placeholder={T.onboarding.login.passwort}
              autocomplete="current-password"
              required
            />
            {error && (
              <p class="mt-3 text-sm font-bold text-error" role="alert">
                {error}
              </p>
            )}
            <button class="btn btn-primary mt-4 w-full" disabled={busy}>
              {busy ? <span class="loading loading-spinner loading-sm" /> : T.onboarding.login.knopf}
            </button>
            {busy && <p class="mt-2 text-center text-xs opacity-70">{T.onboarding.login.laedt}</p>}
          </form>
        )}

        {step === 'push' && (
          <>
            <h2 class="font-display text-xl">{T.onboarding.angemeldet.titel}</h2>
            <p class="mt-2 text-sm">
              {cancelled
                ? T.onboarding.angemeldet.abgebrochen(restored?.open ?? 0, restored?.done ?? 0)
                : restored
                  ? T.onboarding.angemeldet.zurueck(restored.open, restored.done)
                  : count === 0
                    ? T.onboarding.angemeldet.keineNoten
                    : T.onboarding.angemeldet.noten(count)}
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
                {T.onboarding.angemeldet.installieren}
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
                {busy ? <span class="loading loading-spinner loading-sm" /> : T.onboarding.angemeldet.pushKnopf}
              </button>
            ) : (
              <p class="mt-3 text-sm opacity-80">{T.onboarding.angemeldet.pushNichtMoeglich}</p>
            )}
            <button type="button" class="btn btn-ghost btn-sm mt-2 w-full" onClick={() => setStep('demo')}>
              {T.onboarding.angemeldet.spaeter}
            </button>
          </>
        )}

        {step === 'demo' && (
          <>
            <h2 class="font-display text-xl">{T.onboarding.fertig.titel}</h2>
            <p class="mt-2 text-sm">{count > 0 ? T.onboarding.fertig.text(count) : T.onboarding.fertig.leer}</p>
            <button type="button" class="btn btn-primary btn-lg mt-4 w-full" onClick={toStack}>
              {T.onboarding.fertig.knopf}
            </button>
            {/* Probe-Los: nur für Testnutzer */}
            {getState().tester && (
              <button type="button" class="btn btn-ghost btn-sm mt-2 w-full" onClick={finish}>
                Erst ein Probe-Los
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

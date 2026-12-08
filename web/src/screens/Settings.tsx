import type { ComponentChildren, RefObject } from 'preact'
import { useRef, useState } from 'preact/hooks'
import { BackIcon } from '../components/icons'
import { ERROR_TEXT, requestDeletion } from '../lib/api'
import { SCALE, SYMBOL_FAIL, SYMBOL_PASS } from '../lib/grades'
import { disablePush, enablePush, isIOS, isStandalone, pushProblem, pushSupported, testPush } from '../lib/push'
import { addTickets, getState, update, useStore, wipe } from '../lib/store'
import { endSession, forgetSynced, pushAll, syncErrorKind } from '../lib/sync'
import { createDemoStack, createDemoTicket } from '../lib/tickets'
import type { TicketKind } from '../lib/types'
import { T } from '../texte'

/** Bestätigungs- und Info-Fenster (unten auf dem Handy, mittig auf großen Bildschirmen) */
function Modal({ ref, title, children, actions }: { ref: RefObject<HTMLDialogElement | null>; title: string; children: ComponentChildren; actions?: ComponentChildren }) {
  return (
    <dialog ref={ref} class="modal modal-bottom sm:modal-middle">
      <div class="modal-box">
        <h3 class="font-display text-lg">{title}</h3>
        <div class="space-y-2 py-2 text-sm">{children}</div>
        <div class="modal-action">
          <form method="dialog">
            <button class="btn">{actions ? T.einstellungen.abbrechen : T.einstellungen.schliessen}</button>
          </form>
          {actions}
        </div>
      </div>
      <form method="dialog" class="modal-backdrop">
        <button aria-label={T.einstellungen.schliessen} />
      </form>
    </dialog>
  )
}

export function Settings() {
  const { settings, pushEndpoint, creds, vault, tickets, tester } = useStore()
  const demos = tickets.filter((t) => t.demo).length
  const [kind, setKind] = useState<TicketKind | ''>('')
  const [grade, setGrade] = useState('')
  const [pushNote, setPushNote] = useState('')
  const [test, setTest] = useState<'idle' | 'busy' | 'sent' | 'error'>('idle')
  const [busy, setBusy] = useState(false)
  const [unsaved, setUnsaved] = useState(false)
  const [deletionError, setDeletionError] = useState('')
  const info = useRef<HTMLDialogElement>(null)
  const logoutDialog = useRef<HTMLDialogElement>(null)
  const deletionDialog = useRef<HTMLDialogElement>(null)

  // iPhones können im Web nicht vibrieren; Benachrichtigungen gibt es dort nur in der installierten App
  const canVibrate = !isIOS() && 'vibrate' in navigator
  const pushLocked = !pushSupported() || (isIOS() && !isStandalone())

  const togglePush = async () => {
    setPushNote('')
    if (pushEndpoint) return disablePush()
    const result = await enablePush()
    if (result !== 'ok') setPushNote(pushProblem(result))
  }

  const runTest = async () => {
    setTest('busy')
    setTest((await testPush()) ? 'sent' : 'error')
  }

  const demo = () => {
    const t = createDemoTicket(kind || undefined, grade || undefined)
    addTickets([t])
    location.hash = `#/los/${t.id}`
  }

  const fill = (n: number) => {
    addTickets(createDemoStack(n))
    location.hash = '#/'
  }

  const logout = async () => {
    setBusy(true)
    // Beim zweiten Antippen nach der Warnung ohne Hochladen abmelden
    if (!unsaved) {
      try {
        await pushAll()
      } catch {
        setUnsaved(true)
        setBusy(false)
        return
      }
    }
    await disablePush()
    forgetSynced()
    await wipe()
    location.hash = '#/'
    location.reload()
  }

  // Antrag stellen und dieses Gerät sofort abmelden; die anderen folgen beim nächsten Abgleich
  const requestDelete = async () => {
    const { vault: keys, code } = getState()
    if (!keys) return
    setBusy(true)
    setDeletionError('')
    try {
      await requestDeletion(keys.id, code)
      // Kein Neuladen: das Onboarding erscheint sofort und zeigt den Hinweis genau einmal
      await endSession('requested')
    } catch (e) {
      setDeletionError(ERROR_TEXT[syncErrorKind(e)])
      setBusy(false)
    }
  }

  return (
    <div class="screen">
      <header class="flex items-center pb-3">
        <a href="#/" class="icon-btn icon-btn-lg -ml-2" aria-label={T.einstellungen.zurueckZuLosen} title={T.einstellungen.zurueck}>
          <BackIcon />
        </a>
      </header>

      <section class="panel">
        <h2 class="font-display text-xl">{T.einstellungen.titel}</h2>
        <label class="mt-4 flex items-center justify-between gap-3">
          <span class="font-bold">{T.einstellungen.ton}</span>
          <input type="checkbox" class="toggle toggle-primary" checked={settings.sound} onChange={(e) => update({ settings: { ...settings, sound: e.currentTarget.checked } })} />
        </label>
        <label class={`mt-4 flex items-center justify-between gap-3 ${canVibrate ? '' : 'opacity-60'}`}>
          <span>
            <span class="block font-bold">{T.einstellungen.vibration}</span>
            {!canVibrate && <span class="block text-xs">{T.einstellungen.nurAndroid}</span>}
          </span>
          <input
            type="checkbox"
            class="toggle toggle-primary"
            checked={canVibrate && settings.haptics}
            disabled={!canVibrate}
            onChange={(e) => update({ settings: { ...settings, haptics: e.currentTarget.checked } })}
          />
        </label>
        <label class={`mt-4 flex items-center justify-between gap-3 ${pushLocked ? 'opacity-60' : ''}`}>
          <span>
            <span class="block font-bold">{T.einstellungen.push.titel}</span>
            <span class="block text-xs">{pushNote || (pushLocked ? T.einstellungen.push.gesperrt : T.einstellungen.push.text)}</span>
          </span>
          <input type="checkbox" class="toggle toggle-primary" checked={!pushLocked && !!pushEndpoint} disabled={pushLocked} onChange={togglePush} />
        </label>
        {pushEndpoint && !pushLocked && (
          <div class="mt-3">
            <button type="button" class="btn btn-outline btn-sm w-full" disabled={test === 'busy'} onClick={runTest}>
              {test === 'busy' ? <span class="loading loading-spinner loading-xs" /> : T.einstellungen.push.testKnopf}
            </button>
            {test === 'sent' && (
              <p class="mt-2 text-xs" aria-live="polite">
                {T.einstellungen.push.testGesendet(isIOS() ? T.einstellungen.push.fuerApp : T.einstellungen.push.fuerBrowser, systemHint())}
              </p>
            )}
            {test === 'error' && (
              <p class="mt-2 text-xs font-bold text-error" aria-live="polite">
                {T.einstellungen.push.testFehler}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Beta und Probe-Los: nur für Testnutzer */}
      {tester && (
        <section class="panel mt-4">
          <label class="flex items-center justify-between gap-3">
            <span class="font-bold">Blätter-Heft (Beta)</span>
            <input type="checkbox" class="toggle toggle-primary" checked={!!settings.heft} onChange={(e) => update({ settings: { ...settings, heft: e.currentTarget.checked } })} />
          </label>
        </section>
      )}
      {tester && (
        <section class="panel mt-4">
          <h2 class="font-display text-xl">Probe-Los</h2>
          <div class="mt-3 grid grid-cols-2 gap-3">
            <select class="select w-full" aria-label="Los-Art" value={kind} onChange={(e) => setKind(e.currentTarget.value as TicketKind | '')}>
              <option value="">Art: Zufall</option>
              {(Object.keys(T.los.art) as TicketKind[]).map((k) => (
                <option key={k} value={k}>
                  {T.los.art[k]}
                </option>
              ))}
            </select>
            <select class="select w-full" aria-label="Note" value={grade} onChange={(e) => setGrade(e.currentTarget.value)}>
              <option value="">Note: Zufall</option>
              {[...SCALE, SYMBOL_PASS, SYMBOL_FAIL].map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <button type="button" class="btn btn-secondary mt-3 w-full" onClick={demo}>
            Probe-Los ziehen
          </button>
          <p class="mt-5 font-bold">Stapel füllen</p>
          <div class="mt-2 grid grid-cols-3 gap-3">
            {[3, 8, 20].map((n) => (
              <button key={n} type="button" class="btn btn-outline" onClick={() => fill(n)}>
                {n} Lose
              </button>
            ))}
          </div>
          {demos > 0 && (
            <button type="button" class="btn btn-error btn-outline mt-3 w-full" onClick={() => update({ tickets: tickets.filter((t) => !t.demo) })}>
              {demos === 1 ? 'Probe-Los entfernen' : `Alle ${demos} Probe-Lose entfernen`}
            </button>
          )}
        </section>
      )}

      <section class="panel mt-4">
        <h2 class="font-display text-xl">{T.einstellungen.daten.titel}</h2>
        <p class="mt-2 text-sm">
          {T.einstellungen.daten.text}{' '}
          <button type="button" class="link font-bold" onClick={() => info.current?.showModal()}>
            {T.einstellungen.daten.mehr}
          </button>
        </p>
        {creds && <p class="mt-2 text-sm opacity-70">{T.einstellungen.daten.angemeldetAls(creds.user)}</p>}

        <div class="mt-3 grid gap-3">
          <button type="button" class="btn btn-outline" onClick={() => {
            setUnsaved(false)
            logoutDialog.current?.showModal()
          }}>
            {T.einstellungen.daten.abmelden}
          </button>
          {vault && (
            <button type="button" class="btn btn-error btn-outline" onClick={() => deletionDialog.current?.showModal()}>
              {T.einstellungen.daten.loeschen}
            </button>
          )}
        </div>
      </section>

      <Modal ref={info} title={T.einstellungen.datenFenster.titel}>
        {T.einstellungen.datenFenster.absaetze.map((a, i) => (
          <p key={i}>
            <strong>{a.fett}</strong> {a.rest}
          </p>
        ))}
      </Modal>

      <Modal
        ref={logoutDialog}
        title={T.einstellungen.abmeldenFenster.titel}
        actions={
          <button type="button" class="btn btn-primary" disabled={busy} onClick={logout}>
            {busy ? <span class="loading loading-spinner loading-sm" /> : unsaved ? T.einstellungen.abmeldenFenster.trotzdem : T.einstellungen.abmeldenFenster.knopf}
          </button>
        }
      >
        {T.einstellungen.abmeldenFenster.absaetze.map((a, i) => (
          <p key={i}>{a}</p>
        ))}
        {unsaved && (
          <p class="font-bold text-error" role="alert">
            {T.einstellungen.abmeldenFenster.nichtGesichert}
          </p>
        )}
      </Modal>

      <Modal
        ref={deletionDialog}
        title={T.einstellungen.loeschenFenster.titel}
        actions={
          <button type="button" class="btn btn-error" disabled={busy} onClick={requestDelete}>
            {busy ? <span class="loading loading-spinner loading-sm" /> : T.einstellungen.loeschenFenster.knopf}
          </button>
        }
      >
        {T.einstellungen.loeschenFenster.absaetze.map((a, i) => (
          <p key={i}>{a}</p>
        ))}
        {deletionError && <p class="font-bold text-error">{deletionError}</p>}
      </Modal>
    </div>
  )
}

/** Wo man die Mitteilungen des Systems findet – eine Website kann eine Sperre dort nicht erkennen */
function systemHint(): string {
  const ua = navigator.userAgent
  if (isIOS()) return T.einstellungen.push.wo.iphone
  if (/Android/.test(ua)) return T.einstellungen.push.wo.android
  if (/Mac/.test(ua)) return T.einstellungen.push.wo.mac
  if (/Windows/.test(ua)) return T.einstellungen.push.wo.windows
  return T.einstellungen.push.wo.sonst
}

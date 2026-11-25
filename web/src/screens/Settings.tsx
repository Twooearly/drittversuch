import type { ComponentChildren, RefObject } from 'preact'
import { useRef, useState } from 'preact/hooks'
import { BackIcon } from '../components/icons'
import { ERROR_TEXT, cancelDeletion, requestDeletion } from '../lib/api'
import { SCALE } from '../lib/grades'
import { disablePush, enablePush, isIOS, isStandalone, pushProblem, pushSupported, testPush } from '../lib/push'
import { addTickets, getState, update, useStore, wipe } from '../lib/store'
import { forgetSynced, syncErrorKind } from '../lib/sync'
import { createDemoTicket } from '../lib/tickets'
import type { TicketKind } from '../lib/types'
import { KIND_NAME } from './TicketScreen'

function day(iso: string): string {
  return new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

/** Bestätigungs- und Info-Fenster (unten auf dem Handy, mittig auf großen Bildschirmen) */
function Modal({ ref, title, children, actions }: { ref: RefObject<HTMLDialogElement | null>; title: string; children: ComponentChildren; actions?: ComponentChildren }) {
  return (
    <dialog ref={ref} class="modal modal-bottom sm:modal-middle">
      <div class="modal-box">
        <h3 class="font-display text-lg">{title}</h3>
        <div class="space-y-2 py-2 text-sm">{children}</div>
        <div class="modal-action">
          <form method="dialog">
            <button class="btn">{actions ? 'Abbrechen' : 'Schließen'}</button>
          </form>
          {actions}
        </div>
      </div>
      <form method="dialog" class="modal-backdrop">
        <button aria-label="Schließen" />
      </form>
    </dialog>
  )
}

export function Settings() {
  const { settings, pushEndpoint, creds, deletion } = useStore()
  const [kind, setKind] = useState<TicketKind | ''>('')
  const [grade, setGrade] = useState('')
  const [pushNote, setPushNote] = useState('')
  const [test, setTest] = useState<'idle' | 'busy' | 'sent' | 'error'>('idle')
  const [busy, setBusy] = useState(false)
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

  const logout = async () => {
    await disablePush()
    forgetSynced()
    await wipe()
    location.hash = '#/'
    location.reload()
  }

  const requestDelete = async () => {
    setBusy(true)
    setDeletionError('')
    try {
      const { vault, pushEndpoint: endpoint, code } = getState()
      const result = await requestDeletion(vault?.id ?? null, endpoint, code)
      update({ deletion: result })
      deletionDialog.current?.close()
    } catch (e) {
      setDeletionError(ERROR_TEXT[syncErrorKind(e)])
    }
    setBusy(false)
  }

  const cancelDelete = async () => {
    if (!deletion) return
    setBusy(true)
    setDeletionError('')
    try {
      await cancelDeletion(deletion.token, getState().code)
      update({ deletion: null })
    } catch (e) {
      setDeletionError(ERROR_TEXT[syncErrorKind(e)])
    }
    setBusy(false)
  }

  return (
    <div class="screen">
      <header class="flex items-center pb-3">
        <a href="#/" class="icon-btn icon-btn-lg -ml-2" aria-label="Zurück zu den Losen" title="Zurück">
          <BackIcon />
        </a>
      </header>

      <section class="panel">
        <h2 class="font-display text-xl">Einstellungen</h2>
        <label class="mt-4 flex items-center justify-between gap-3">
          <span class="font-bold">Ton</span>
          <input type="checkbox" class="toggle toggle-primary" checked={settings.sound} onChange={(e) => update({ settings: { ...settings, sound: e.currentTarget.checked } })} />
        </label>
        <label class={`mt-4 flex items-center justify-between gap-3 ${canVibrate ? '' : 'opacity-60'}`}>
          <span>
            <span class="block font-bold">Vibration</span>
            {!canVibrate && <span class="block text-xs">Nur auf Android</span>}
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
            <span class="block font-bold">Benachrichtigungen</span>
            <span class="block text-xs">{pushNote || (pushLocked ? 'Nur als installierte App möglich' : 'Meldung, sobald ein neues Los da ist.')}</span>
          </span>
          <input type="checkbox" class="toggle toggle-primary" checked={!pushLocked && !!pushEndpoint} disabled={pushLocked} onChange={togglePush} />
        </label>
        {pushEndpoint && !pushLocked && (
          <div class="mt-3">
            <button type="button" class="btn btn-outline btn-sm w-full" disabled={test === 'busy'} onClick={runTest}>
              {test === 'busy' ? <span class="loading loading-spinner loading-xs" /> : 'Test-Benachrichtigung schicken'}
            </button>
            {test === 'sent' && (
              <p class="mt-2 text-xs" aria-live="polite">
                Ist unterwegs und sollte in ein paar Sekunden da sein. Nichts gekommen? Dann sind Mitteilungen für {isIOS() ? 'Naklos' : 'diesen Browser'} im
                System ausgeschaltet: {systemHint()}
              </p>
            )}
            {test === 'error' && (
              <p class="mt-2 text-xs font-bold text-error" aria-live="polite">
                Das hat nicht geklappt. Schalte Benachrichtigungen aus und wieder ein.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Probe-Los: vor dem Livegang entfernen */}
      <section class="panel mt-4">
        <h2 class="font-display text-xl">Probe-Los</h2>
        <div class="mt-3 grid grid-cols-2 gap-3">
          <select class="select w-full" aria-label="Los-Art" value={kind} onChange={(e) => setKind(e.currentTarget.value as TicketKind | '')}>
            <option value="">Art: Zufall</option>
            {(Object.keys(KIND_NAME) as TicketKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_NAME[k]}
              </option>
            ))}
          </select>
          <select class="select w-full" aria-label="Note" value={grade} onChange={(e) => setGrade(e.currentTarget.value)}>
            <option value="">Note: Zufall</option>
            {SCALE.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>
        <button type="button" class="btn btn-secondary mt-3 w-full" onClick={demo}>
          Probe-Los ziehen
        </button>
      </section>

      <section class="panel mt-4">
        <h2 class="font-display text-xl">Deine Daten</h2>
        <p class="mt-2 text-sm">
          Dein Login bleibt auf diesem Gerät, deine Lose liegen verschlüsselt auf dem Server.{' '}
          <button type="button" class="link font-bold" onClick={() => info.current?.showModal()}>
            Mehr dazu
          </button>
        </p>
        {creds && <p class="mt-2 text-sm opacity-70">Angemeldet als {creds.user}</p>}

        {deletion && (
          <div class="mt-3 rounded-xl border-2 border-error p-3 text-sm">
            <p class="font-bold text-error">Löschung beantragt</p>
            <p class="mt-1">Am {day(deletion.dueAt)} löschen wir alle deine Daten vom Server.</p>
          </div>
        )}
        {deletionError && (
          <p class="mt-3 text-sm font-bold text-error" role="alert">
            {deletionError}
          </p>
        )}

        <div class="mt-3 grid gap-3">
          <button type="button" class="btn btn-outline" onClick={() => logoutDialog.current?.showModal()}>
            Abmelden
          </button>
          {deletion ? (
            <button type="button" class="btn btn-outline" disabled={busy} onClick={cancelDelete}>
              {busy ? <span class="loading loading-spinner loading-sm" /> : 'Zurücknehmen'}
            </button>
          ) : (
            <button type="button" class="btn btn-error btn-outline" onClick={() => deletionDialog.current?.showModal()}>
              Löschung beantragen
            </button>
          )}
        </div>
      </section>

      <Modal ref={info} title="Was mit deinen Daten passiert">
        <p>
          <strong>Dein CIS-Login</strong> bleibt auf diesem Gerät. Der Naklos-Server reicht ihn nur zum Abruf ans CIS durch und
          speichert ihn nicht.
        </p>
        <p>
          <strong>Deine Lose und deine Sammlung</strong> liegen zusätzlich verschlüsselt auf dem Server, damit du auf jedem Gerät
          denselben Stand hast. Den Schlüssel hat nur, wer deinen CIS-Login kennt.
        </p>
        <p>
          <strong>Für Benachrichtigungen</strong> kennt der Server die Adresse dieses Geräts und die Nummern deiner Module – keine
          Noten, keinen Namen.
        </p>
      </Modal>

      <Modal
        ref={logoutDialog}
        title="Abmelden?"
        actions={
          <button type="button" class="btn btn-primary" onClick={logout}>
            Abmelden
          </button>
        }
      >
        <p>Login, Lose und Sammlung werden von diesem Gerät gelöscht.</p>
        <p>Auf dem Server bleibt die verschlüsselte Kopie. Meldest du dich wieder an, ist alles zurück.</p>
      </Modal>

      <Modal
        ref={deletionDialog}
        title="Löschung beantragen?"
        actions={
          <button type="button" class="btn btn-error" disabled={busy} onClick={requestDelete}>
            {busy ? <span class="loading loading-spinner loading-sm" /> : 'Löschung beantragen'}
          </button>
        }
      >
        <p>
          In 30 Tagen löschen wir alles, was der Server von dir hat: deine verschlüsselten Lose und deine Sammlung – auch für deine
          anderen Geräte – und die Adresse für Benachrichtigungen.
        </p>
        <p>Bis dahin läuft Naklos normal weiter und du kannst den Antrag hier zurücknehmen. Du bekommst eine Bestätigung per Mail.</p>
        {deletionError && <p class="font-bold text-error">{deletionError}</p>}
      </Modal>
    </div>
  )
}

/** Wo man die Mitteilungen des Systems findet – eine Website kann eine Sperre dort nicht erkennen */
function systemHint(): string {
  const ua = navigator.userAgent
  if (isIOS()) return 'Einstellungen → Mitteilungen → Naklos.'
  if (/Android/.test(ua)) return 'Einstellungen → Apps → dein Browser → Benachrichtigungen.'
  if (/Mac/.test(ua)) return 'Systemeinstellungen → Mitteilungen → dein Browser, und kein Fokus-Modus an.'
  if (/Windows/.test(ua)) return 'Einstellungen → System → Benachrichtigungen → dein Browser.'
  return 'Schau in den Benachrichtigungs-Einstellungen deines Systems nach.'
}

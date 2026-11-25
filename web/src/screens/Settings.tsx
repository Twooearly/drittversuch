import { useRef, useState } from 'preact/hooks'
import { SCALE } from '../lib/grades'
import { disablePush, enablePush, isIOS, pushProblem, pushSupported, testPush } from '../lib/push'
import { addTickets, update, useStore, wipe } from '../lib/store'
import { forgetSynced } from '../lib/sync'
import { createDemoTicket } from '../lib/tickets'
import type { TicketKind } from '../lib/types'
import { KIND_NAME } from './TicketScreen'

export function Settings() {
  const { settings, pushEndpoint, creds } = useStore()
  const [kind, setKind] = useState<TicketKind | ''>('')
  const [grade, setGrade] = useState('')
  const [pushNote, setPushNote] = useState('')
  const [test, setTest] = useState<'idle' | 'busy' | 'sent' | 'error'>('idle')
  const dialog = useRef<HTMLDialogElement>(null)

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

  return (
    <div class="screen">
      <header class="flex items-center pb-4">
        <a href="#/" class="btn btn-ghost btn-sm px-2 text-white">‹ Lose</a>
      </header>

      <section class="panel">
        <h2 class="font-display text-xl">Einstellungen</h2>
        <label class="mt-4 flex items-center justify-between gap-3">
          <span class="font-bold">Ton</span>
          <input type="checkbox" class="toggle toggle-primary" checked={settings.sound} onChange={(e) => update({ settings: { ...settings, sound: e.currentTarget.checked } })} />
        </label>
        <label class="mt-4 flex items-center justify-between gap-3">
          <span>
            <span class="block font-bold">Vibration</span>
            <span class="block text-xs opacity-70">Nur auf Android – iPhones lassen das im Web nicht zu.</span>
          </span>
          <input type="checkbox" class="toggle toggle-primary" checked={settings.haptics} onChange={(e) => update({ settings: { ...settings, haptics: e.currentTarget.checked } })} />
        </label>
        <label class="mt-4 flex items-center justify-between gap-3">
          <span>
            <span class="block font-bold">Benachrichtigungen</span>
            <span class="block text-xs opacity-70">{pushNote || (pushSupported() ? 'Meldung, sobald ein neues Los da ist.' : 'Nur als installierte App möglich.')}</span>
          </span>
          <input type="checkbox" class="toggle toggle-primary" checked={!!pushEndpoint} disabled={!pushSupported()} onChange={togglePush} />
        </label>
        {pushEndpoint && (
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
          Dein Login bleibt auf diesem Gerät. Damit deine anderen Geräte denselben Stand haben, liegen Lose und Sammlung zusätzlich
          verschlüsselt auf dem Server – den Schlüssel hat nur, wer deinen CIS-Login kennt. Außerdem kennt der Server die Adresse für
          Benachrichtigungen und die Nummern deiner Module.
        </p>
        {creds && <p class="mt-2 text-sm opacity-70">Angemeldet als {creds.user}</p>}
        <button type="button" class="btn btn-error btn-outline mt-3 w-full" onClick={() => dialog.current?.showModal()}>
          Abmelden und alles löschen
        </button>
      </section>

      <dialog ref={dialog} class="modal modal-bottom sm:modal-middle">
        <div class="modal-box">
          <h3 class="font-display text-lg">Wirklich alles löschen?</h3>
          <p class="py-2 text-sm">
            Login, Sammlung und ungerubbelte Lose werden von diesem Gerät entfernt. Die verschlüsselte Kopie für deine anderen Geräte
            bleibt; meldest du dich wieder an, ist alles zurück.
          </p>
          <div class="modal-action">
            <form method="dialog">
              <button class="btn">Abbrechen</button>
            </form>
            <button type="button" class="btn btn-error" onClick={logout}>
              Löschen
            </button>
          </div>
        </div>
        <form method="dialog" class="modal-backdrop">
          <button aria-label="Schließen" />
        </form>
      </dialog>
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

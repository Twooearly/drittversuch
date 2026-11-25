import { useEffect, useState } from 'preact/hooks'
import { ERROR_TEXT } from '../lib/api'
import { getState } from '../lib/store'
import { sync, syncErrorKind } from '../lib/sync'

/** Ziel eines Push-Klicks: gleicht ab und springt zum Los des Moduls, sobald es eines gibt. */
export function Pending({ moduleNr }: { moduleNr: string }) {
  const [state, setState] = useState<'busy' | 'waiting' | 'error'>('busy')
  const [error, setError] = useState('')

  const look = async () => {
    setState('busy')
    try {
      await sync()
    } catch (e) {
      setError(ERROR_TEXT[syncErrorKind(e)])
      setState('error')
      return
    }
    const ticket = getState().tickets.find((t) => !t.done && t.moduleNr === moduleNr) ?? getState().tickets.find((t) => !t.done)
    if (ticket) location.replace(`#/los/${ticket.id}`)
    else setState('waiting')
  }

  useEffect(() => {
    void look()
  }, [moduleNr])

  return (
    <div class="screen flex min-h-[70dvh] flex-col justify-center">
      <div class="panel text-center">
        {state === 'busy' ? (
          <>
            <span class="loading loading-spinner loading-lg text-primary" />
            <p class="mt-3 font-bold">Dein Los wird gedruckt …</p>
          </>
        ) : (
          <>
            <p class="font-display text-xl">{state === 'error' ? 'Druckerstau' : 'Dein Los ist noch im Druck'}</p>
            <p class="mt-1 text-sm opacity-80">
              {state === 'error' ? error : 'Die Note ist bei dir noch nicht eingetragen. Versuch es gleich nochmal.'}
            </p>
            <button type="button" class="btn btn-primary mt-4 w-full" onClick={look}>
              Nochmal nachsehen
            </button>
            <a href="#/" class="btn btn-ghost mt-2 w-full">
              Zurück
            </a>
          </>
        )}
      </div>
    </div>
  )
}

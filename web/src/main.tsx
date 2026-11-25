import { render } from 'preact'
import { App } from './app'
import { getState, loadState, subscribe, update } from './lib/store'
import { flushPush, schedulePush, sync } from './lib/sync'
import { unlockAudio } from './scratch/audio'
import './style.css'

// Einladungslink: …/?code=XYZ
const invite = new URLSearchParams(location.search).get('code')

addEventListener('pointerdown', unlockAudio, { passive: true })

const quietSync = () => {
  if (getState().onboarded && document.visibilityState === 'visible') sync().catch(() => {})
}

void loadState().then(() => {
  if (invite && !getState().code) update({ code: invite })
  if (invite) history.replaceState(null, '', location.pathname + location.hash)
  render(<App />, document.getElementById('app')!)
  quietSync()
})

document.addEventListener('visibilitychange', quietSync)

// Rubbel-Fortschritt zu den anderen Geräten: kurz nach jeder Änderung, sofort beim Verlassen der App
let lastTickets = getState().tickets
subscribe(() => {
  const { tickets, ready } = getState()
  if (!ready || tickets === lastTickets) return
  lastTickets = tickets
  schedulePush()
})
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void flushPush(true)
})

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('/sw.js')
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'open' && typeof e.data.hash === 'string') location.hash = e.data.hash
    if (e.data?.type === 'sync') quietSync()
  })
}

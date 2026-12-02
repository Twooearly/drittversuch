import { render } from 'preact'
import { App } from './app'
import { getState, loadState, subscribe, update } from './lib/store'
import { flushPush, schedulePush, sync } from './lib/sync'
import { unlockAudio } from './scratch/audio'
import './style.css'

// Einladungslink: …/#code=XYZ. Der Teil nach # verlässt das Gerät nicht und steht so in keinem Server-Log. ?code= gilt für alte Links weiter.
const hashCode = () => (location.hash.startsWith('#code=') ? new URLSearchParams(location.hash.slice(1)).get('code') : null)
const inviteHash = hashCode()
const invite = inviteHash ?? new URLSearchParams(location.search).get('code')

addEventListener('pointerdown', unlockAudio, { passive: true })

const quietSync = () => {
  // Mit abgelehntem Login nicht weiter probieren: jeder Versuch zählt als Fehlversuch und würde das Konto sperren
  if (getState().onboarded && !getState().loginFailed && document.visibilityState === 'visible') sync().catch(() => {})
}

void loadState().then(() => {
  if (invite && !getState().code) update({ code: invite })
  if (invite) history.replaceState(null, '', location.pathname + (inviteHash ? '' : location.hash))
  render(<App />, document.getElementById('app')!)
  quietSync()
})

document.addEventListener('visibilitychange', quietSync)
// Einladungslink bei schon offener App: der Browser lädt dann nicht neu
addEventListener('hashchange', () => {
  if (hashCode()) location.reload()
})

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
  const reg = navigator.serviceWorker.register('/sw.js')
  // iOS holt eine PWA oft nur aus dem Hintergrund statt sie neu zu laden und sucht dann nicht nach Updates
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') reg.then((r) => r.update()).catch(() => {})
  })
  // Neuer Service Worker übernimmt: neu laden, aber nie mitten in einem Los – dann erst beim Verlassen der App
  const updating = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!updating) return
    if (/^#?\/?$/.test(location.hash)) return location.reload()
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void flushPush(true).then(() => location.reload())
    })
  })
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'open' && typeof e.data.hash === 'string') location.hash = e.data.hash
    if (e.data?.type === 'sync') quietSync()
  })
}

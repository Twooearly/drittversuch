import { render } from 'preact'
import { App } from './app'
import { getState, loadState, update } from './lib/store'
import { sync } from './lib/sync'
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

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('/sw.js')
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'open' && typeof e.data.hash === 'string') location.hash = e.data.hash
    if (e.data?.type === 'sync') quietSync()
  })
}

import { useEffect, useState } from 'preact/hooks'
import { useStore } from './lib/store'
import { Book } from './screens/Book'
import { Home } from './screens/Home'
import { Onboarding } from './screens/Onboarding'
import { Pending } from './screens/Pending'
import { Settings } from './screens/Settings'
import { TicketScreen } from './screens/TicketScreen'

function useHash(): string {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const on = () => setHash(location.hash)
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return hash
}

/** Ein kaputter Link führt zur Startseite statt zu einer weißen Seite */
function decode(arg = ''): string {
  try {
    return decodeURIComponent(arg)
  } catch {
    return ''
  }
}

export function App() {
  const { ready, onboarded } = useStore()
  const hash = useHash()
  if (!ready) return null

  const [, route, arg] = hash.replace(/^#/, '').split('/')
  const id = decode(arg)
  // Ein Los darf man auch mitten im Onboarding öffnen (Probe-Los)
  if (route === 'los' && id) return <TicketScreen key={id} id={id} />
  if (!onboarded) return <Onboarding />
  if (route === 'modul' && id) return <Pending key={id} moduleNr={id} />
  if (route === 'einstellungen') return <Settings />
  if (route === 'heft') return <Book />
  return <Home />
}

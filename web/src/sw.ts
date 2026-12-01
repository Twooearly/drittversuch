/// <reference lib="webworker" />
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: { url: string; revision: string | null }[] }
const sw = self

cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST, { ignoreURLParametersMatching: [/.*/] })

sw.addEventListener('install', () => void sw.skipWaiting())
sw.addEventListener('activate', (e) => e.waitUntil(sw.clients.claim()))

interface PushData {
  type?: string
  module_nr?: string
  title?: string
}

sw.addEventListener('push', (event) => {
  let data: PushData = {}
  try {
    data = event.data?.json() ?? {}
  } catch {
    /* leere Nachricht: allgemeiner Hinweis */
  }
  if (data.type === 'test') {
    event.waitUntil(
      sw.registration.showNotification('Drittversuch-Test 🔔', {
        body: 'Benachrichtigungen funktionieren. So meldet sich Drittversuch bei einer neuen Note.',
        icon: '/pwa-192x192.png',
        badge: '/badge-96x96.png',
        tag: 'drittversuch-test',
        data: { hash: '#/einstellungen' },
      }),
    )
    return
  }
  const hash = data.module_nr ? `#/modul/${encodeURIComponent(data.module_nr)}` : '#/'
  event.waitUntil(
    (async () => {
      // Die Note selbst steht nie in der Nachricht – nur, dass ein Los wartet
      await sw.registration.showNotification('Neues Rubbellos! 🎟️', {
        body: data.title ? `${data.title} – jetzt freirubbeln.` : 'Eine neue Note wartet auf dich.',
        icon: '/pwa-192x192.png',
        badge: '/badge-96x96.png',
        tag: `drittversuch-${data.module_nr ?? 'neu'}`,
        data: { hash },
      })
      for (const client of await sw.clients.matchAll({ type: 'window' })) client.postMessage({ type: 'sync' })
    })(),
  )
})

sw.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const hash: string = event.notification.data?.hash ?? '#/'
  event.waitUntil(
    (async () => {
      const [client] = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (client) {
        await client.focus()
        client.postMessage({ type: 'open', hash })
      } else {
        await sw.clients.openWindow(`/${hash}`)
      }
    })(),
  )
})

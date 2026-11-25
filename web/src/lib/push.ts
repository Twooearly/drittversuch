import { deleteSubscription, getConfig, saveSubscription } from './api'
import { getState, update } from './store'

export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export function isStandalone(): boolean {
  return matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
}

export function isIOS(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4)
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export type PushResult = 'ok' | 'denied' | 'unsupported' | 'error'

export async function enablePush(): Promise<PushResult> {
  if (!pushSupported()) return 'unsupported'
  try {
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') return 'denied'
    const reg = await navigator.serviceWorker.ready
    const { vapidPublicKey } = await getConfig()
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidPublicKey) }))
    const { modules, code } = getState()
    await saveSubscription(sub.toJSON(), modules, code)
    update({ pushEndpoint: sub.endpoint })
    return 'ok'
  } catch {
    return 'error'
  }
}

/** Modul-Liste auf dem Server aktuell halten, damit die richtigen Pushes ankommen */
export async function refreshSubscription(): Promise<void> {
  if (!pushSupported() || !getState().pushEndpoint) return
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (!sub) {
      update({ pushEndpoint: null })
      return
    }
    const { modules, code } = getState()
    await saveSubscription(sub.toJSON(), modules, code)
    if (sub.endpoint !== getState().pushEndpoint) update({ pushEndpoint: sub.endpoint })
  } catch {
    /* beim nächsten Start erneut */
  }
}

export async function disablePush(): Promise<void> {
  const { pushEndpoint, code } = getState()
  try {
    if (pushSupported()) {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription()
      await sub?.unsubscribe()
    }
    if (pushEndpoint) await deleteSubscription(pushEndpoint, code)
  } catch {
    /* lokal trotzdem abmelden */
  }
  update({ pushEndpoint: null })
}

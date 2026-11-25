import { deleteSubscription, getConfig, saveSubscription, sendTestPush } from './api'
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

/** Text, wenn das Einschalten nicht geklappt hat */
export function pushProblem(result: Exclude<PushResult, 'ok'>): string {
  if (result === 'denied') return 'Benachrichtigungen sind blockiert. Erlaube sie in den Browser- bzw. Handy-Einstellungen.'
  if (result === 'unsupported' && import.meta.env.DEV) return 'Im Dev-Modus gibt es keine Benachrichtigungen – erst im gebauten Stand.'
  if (result === 'unsupported') return 'Hier sind keine Benachrichtigungen möglich.'
  return 'Das hat nicht geklappt. Versuch es nochmal.'
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([promise, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))])
}

/** Service Worker holen, ohne ewig zu warten: ohne Registrierung (z. B. im Dev-Modus) löst `ready` nie auf */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!(await navigator.serviceWorker.getRegistration())) return null
  return withTimeout(navigator.serviceWorker.ready, 10_000)
}

export async function enablePush(): Promise<PushResult> {
  if (!pushSupported()) return 'unsupported'
  try {
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') return 'denied'
    const reg = await registration()
    if (!reg) return 'unsupported'
    const { vapidPublicKey } = await getConfig()
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await withTimeout(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidPublicKey) }), 20_000))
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
    const reg = await registration()
    if (!reg) return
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

/** Schickt über den Server eine Test-Benachrichtigung an dieses Gerät – prüft die ganze Kette bis zur Anzeige */
export async function testPush(): Promise<boolean> {
  // Vorher neu anmelden: falls der Server die Adresse nicht (mehr) kennt
  await refreshSubscription()
  const { pushEndpoint, code } = getState()
  if (!pushEndpoint) return false
  try {
    await sendTestPush(pushEndpoint, code)
    return true
  } catch {
    return false
  }
}

export async function disablePush(): Promise<void> {
  const { pushEndpoint, code } = getState()
  try {
    if (pushSupported()) {
      const reg = await registration()
      const sub = await reg?.pushManager.getSubscription()
      await sub?.unsubscribe()
    }
    if (pushEndpoint) await deleteSubscription(pushEndpoint, code)
  } catch {
    /* lokal trotzdem abmelden */
  }
  update({ pushEndpoint: null })
}

import type { ApiModule, Creds } from './types'

export type ApiErrorKind = 'login' | 'code' | 'cis' | 'rate' | 'network'

export class ApiError extends Error {
  kind: ApiErrorKind
  constructor(kind: ApiErrorKind) {
    super(kind)
    this.kind = kind
  }
}

export const ERROR_TEXT: Record<ApiErrorKind, string> = {
  login: 'Benutzername oder Passwort stimmen nicht.',
  code: 'Der Einladungscode ist ungültig.',
  cis: 'Das CIS antwortet gerade nicht. Versuch es gleich nochmal.',
  rate: 'Zu viele Versuche. Warte kurz.',
  network: 'Keine Verbindung zum Naklos-Server.',
}

async function call<T>(path: string, code: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      ...init,
      headers: { 'content-type': 'application/json', 'x-naklos-code': code, ...init.headers },
    })
  } catch {
    throw new ApiError('network')
  }
  if (res.ok) return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
  if (res.status === 401) throw new ApiError('login')
  if (res.status === 403) throw new ApiError('code')
  if (res.status === 429) throw new ApiError('rate')
  throw new ApiError('cis')
}

export function fetchGrades(creds: Creds, code: string): Promise<{ modules: ApiModule[] }> {
  return call('/api/grades', code, { method: 'POST', body: JSON.stringify(creds) })
}

export function getConfig(): Promise<{ vapidPublicKey: string }> {
  return call('/api/config', '')
}

export function checkCode(code: string): Promise<void> {
  return call('/api/code', code, { method: 'POST', body: '{}' })
}

export function saveSubscription(sub: PushSubscriptionJSON, modules: string[], code: string): Promise<void> {
  return call('/api/subscribe', code, { method: 'POST', body: JSON.stringify({ subscription: sub, modules }) })
}

export function sendTestPush(endpoint: string, code: string): Promise<void> {
  return call('/api/push/test', code, { method: 'POST', body: JSON.stringify({ endpoint }) })
}

export function deleteSubscription(endpoint: string, code: string): Promise<void> {
  return call('/api/subscribe', code, { method: 'DELETE', body: JSON.stringify({ endpoint }) })
}

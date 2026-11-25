import type { ApiModule, Creds } from './types'

export type ApiErrorKind = 'login' | 'code' | 'cis' | 'rate' | 'network' | 'gone'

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
  gone: 'Deine Daten wurden gelöscht.',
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

// ───────── Geräte-Sync ─────────

export interface VaultBlob {
  rev: number
  data: string
}

async function vaultFetch(id: string, code: string, init: RequestInit = {}): Promise<Response> {
  try {
    // content-type nur mit Inhalt: Fastify lehnt einen leeren JSON-Body ab (z.B. beim DELETE)
    const headers: Record<string, string> = { 'x-naklos-code': code }
    if (init.body) headers['content-type'] = 'application/json'
    return await fetch(`/api/vault/${id}`, { ...init, headers })
  } catch {
    throw new ApiError('network')
  }
}

function vaultError(res: Response): ApiError {
  return new ApiError(res.status === 403 ? 'code' : res.status === 429 ? 'rate' : res.status === 410 ? 'gone' : 'network')
}

/** null = für diese ID liegt noch nichts auf dem Server */
export async function getVault(id: string, code: string): Promise<VaultBlob | null> {
  const res = await vaultFetch(id, code)
  if (res.status === 404) return null
  if (!res.ok) throw vaultError(res)
  return (await res.json()) as VaultBlob
}

/** Schreibt, wenn `rev` aktuell ist; sonst kommt der neuere Stand vom Server zurück (zum Zusammenführen) */
export async function putVault(id: string, code: string, data: string, rev: number, keepalive = false): Promise<{ ok: true; rev: number } | { ok: false; current: VaultBlob | null }> {
  const res = await vaultFetch(id, code, { method: 'PUT', body: JSON.stringify({ data, rev }), keepalive: keepalive && data.length < 60_000 })
  if (res.status === 409) {
    const current = (await res.json()) as Partial<VaultBlob>
    return { ok: false, current: current.data ? (current as VaultBlob) : null }
  }
  if (!res.ok) throw vaultError(res)
  return { ok: true, rev: ((await res.json()) as { rev: number }).rev }
}

export async function deleteVault(id: string, code: string): Promise<void> {
  const res = await vaultFetch(id, code, { method: 'DELETE' })
  if (!res.ok && res.status !== 404) throw vaultError(res)
}

// ───────── Löschantrag ─────────

export function requestDeletion(vaultId: string | null, endpoint: string | null, code: string): Promise<{ token: string; dueAt: string }> {
  return call('/api/deletion', code, { method: 'POST', body: JSON.stringify({ vaultId, endpoint }) })
}

export async function cancelDeletion(token: string, code: string): Promise<void> {
  let res: Response
  try {
    res = await fetch(`/api/deletion/${token}`, { method: 'DELETE', headers: { 'x-naklos-code': code } })
  } catch {
    throw new ApiError('network')
  }
  // 404: schon ausgeführt oder anderswo zurückgenommen – für das Gerät ist der Antrag so oder so erledigt
  if (!res.ok && res.status !== 404) throw new ApiError(res.status === 403 ? 'code' : res.status === 429 ? 'rate' : 'network')
}

export function deleteSubscription(endpoint: string, code: string): Promise<void> {
  return call('/api/subscribe', code, { method: 'DELETE', body: JSON.stringify({ endpoint }) })
}

import type { ApiModule, Creds } from './types'
import { T } from '../texte'

export type ApiErrorKind = 'login' | 'code' | 'zenturie' | 'cis' | 'rate' | 'network' | 'gone' | 'pending'

export class ApiError extends Error {
  kind: ApiErrorKind
  constructor(kind: ApiErrorKind) {
    super(kind)
    this.kind = kind
  }
}

export const ERROR_TEXT: Record<ApiErrorKind, string> = T.fehler

async function call<T>(path: string, code: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      ...init,
      headers: { 'content-type': 'application/json', 'x-drittversuch-code': code, ...init.headers },
    })
  } catch {
    throw new ApiError('network')
  }
  if (res.ok) return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
  if (res.status === 401) throw new ApiError('login')
  if (res.status === 403) throw new ApiError(((await res.json().catch(() => null)) as { error?: string } | null)?.error === 'zenturie' ? 'zenturie' : 'code')
  if (res.status === 429) throw new ApiError('rate')
  throw new ApiError('cis')
}

/** `endpoint`: eigenes Push-Gerät, damit eine Note, die man gerade selbst abholt, nicht auch noch als Push kommt. `plan`: Studienplan mitholen */
export function fetchGrades(creds: Creds, code: string, endpoint?: string | null, plan = false): Promise<{ modules: ApiModule[]; tester?: boolean; plan?: Record<string, number> }> {
  return call('/api/grades', code, { method: 'POST', body: JSON.stringify({ ...creds, endpoint: endpoint ?? undefined, plan: plan || undefined }) })
}

export interface Count {
  got: number
  opened: number
  /** Platz beim Öffnen, 0 = noch nicht geöffnet */
  rank: number
}

export function markCount(group: string, token: string, opened: boolean, code: string): Promise<Count> {
  return call('/api/zenturie', code, { method: 'POST', body: JSON.stringify({ group, token, opened }) })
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
  /** Die Anmeldung hat einen offenen Löschantrag abgebrochen */
  cancelledDeletion?: boolean
}

async function vaultFetch(id: string, code: string, init: RequestInit = {}): Promise<Response> {
  try {
    // content-type nur mit Inhalt: Fastify lehnt einen leeren JSON-Body ab (z.B. beim DELETE)
    const headers: Record<string, string> = { 'x-drittversuch-code': code }
    if (init.body) headers['content-type'] = 'application/json'
    return await fetch(`/api/vault/${id}`, { ...init, headers })
  } catch {
    throw new ApiError('network')
  }
}

async function vaultError(res: Response): Promise<ApiError> {
  if (res.status === 410) {
    // 410 heißt: Löschung beantragt (pending) oder schon ausgeführt (gone)
    const body = (await res.json().catch(() => ({}))) as { error?: string }
    return new ApiError(body.error === 'pending' ? 'pending' : 'gone')
  }
  return new ApiError(res.status === 403 ? 'code' : res.status === 429 ? 'rate' : 'network')
}

/** null = für diese ID liegt noch nichts auf dem Server. `login`: bei einer Anmeldung (bricht einen Löschantrag ab) */
export async function getVault(id: string, code: string, login = false): Promise<VaultBlob | null> {
  const res = await vaultFetch(login ? `${id}?login=1` : id, code)
  if (res.status === 404) return null
  if (!res.ok) throw await vaultError(res)
  return (await res.json()) as VaultBlob
}

/** Schreibt, wenn `rev` aktuell ist; sonst kommt der neuere Stand vom Server zurück (zum Zusammenführen) */
export async function putVault(id: string, code: string, data: string, rev: number, keepalive = false): Promise<{ ok: true; rev: number } | { ok: false; current: VaultBlob | null }> {
  const res = await vaultFetch(id, code, { method: 'PUT', body: JSON.stringify({ data, rev }), keepalive: keepalive && data.length < 60_000 })
  if (res.status === 409) {
    const current = (await res.json()) as Partial<VaultBlob>
    return { ok: false, current: current.data ? (current as VaultBlob) : null }
  }
  if (!res.ok) throw await vaultError(res)
  return { ok: true, rev: ((await res.json()) as { rev: number }).rev }
}

export async function deleteVault(id: string, code: string): Promise<void> {
  const res = await vaultFetch(id, code, { method: 'DELETE' })
  if (!res.ok && res.status !== 404) throw await vaultError(res)
}

// ───────── Löschantrag ─────────

export function requestDeletion(vaultId: string, code: string): Promise<{ dueAt: string }> {
  return call('/api/deletion', code, { method: 'POST', body: JSON.stringify({ vaultId }) })
}

export function deleteSubscription(endpoint: string, code: string): Promise<void> {
  return call('/api/subscribe', code, { method: 'DELETE', body: JSON.stringify({ endpoint }) })
}

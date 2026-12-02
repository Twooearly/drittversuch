import { migrateTicket } from './tickets'
import type { Creds, Ticket } from './types'

/**
 * Geräte-Sync, Ende-zu-Ende verschlüsselt. Aus dem CIS-Login entsteht per PBKDF2 ein Hauptschlüssel;
 * daraus werden abgeleitet:
 *  - die Ablage-ID auf dem Server (verrät nichts über die Person),
 *  - der AES-GCM-Schlüssel für den Inhalt,
 *  - der Los-Schlüssel, der jedes Los auf allen Geräten gleich macht.
 * Der Server bekommt nur ID und Chiffretext.
 */

export interface VaultKeys {
  /** Ablage-ID (64 Hex-Zeichen) */
  id: string
  /** Hauptschlüssel (Hex) – liegt nur auf dem Gerät, wie der Login selbst */
  master: string
}

/** Was synchronisiert wird. Ton, Vibration, Push-Adresse usw. bleiben pro Gerät. */
export interface VaultPayload {
  v: 1
  known: string[]
  tickets: Ticket[]
}

/*
 * Die „naklos“-Texte in den Ableitungen sind Teil der Schlüssel und bleiben trotz Umbenennung in „Drittversuch“ so:
 * Jede Änderung würde alle vorhandenen Ablagen unlesbar machen.
 */
export const PBKDF2_ITERATIONS = 600_000

const enc = new TextEncoder()
const toHex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const fromHex = (hex: string) => new Uint8Array(new ArrayBuffer(hex.length / 2)).map((_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16))

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const raw = atob(b64)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

async function hmac(masterHex: string, label: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', fromHex(masterHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(label)))
}

export async function deriveVault(creds: Creds, iterations = PBKDF2_ITERATIONS): Promise<VaultKeys> {
  const base = await crypto.subtle.importKey('raw', enc.encode(creds.pass), 'PBKDF2', false, ['deriveBits'])
  const salt = enc.encode(`naklos-sync-v1|${creds.user.trim().toLowerCase()}`)
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, 256)
  const master = toHex(bits)
  return { id: toHex(await hmac(master, 'naklos/id')), master }
}

async function aesKey(keys: VaultKeys): Promise<CryptoKey> {
  const raw = (await hmac(keys.master, 'naklos/aes')).slice()
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

/** Base64 von IV (12 Byte) + Chiffretext. Die Ablage-ID ist als Zusatzdaten gebunden. */
export async function seal(keys: VaultKeys, payload: VaultPayload): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = enc.encode(JSON.stringify(payload))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(keys.id) }, await aesKey(keys), data))
  const out = new Uint8Array(iv.length + ct.length)
  out.set(iv)
  out.set(ct, iv.length)
  return toBase64(out)
}

export async function open(keys: VaultKeys, sealed: string): Promise<VaultPayload> {
  const bytes = fromBase64(sealed)
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: enc.encode(keys.id) },
    await aesKey(keys),
    bytes.slice(12),
  )
  const payload = JSON.parse(new TextDecoder().decode(plain)) as VaultPayload
  if (payload.v !== 1 || !Array.isArray(payload.known) || !Array.isArray(payload.tickets)) throw new Error('unbekanntes Format')
  return { ...payload, tickets: payload.tickets.map(migrateTicket) }
}

/** Seed und ID eines Loses aus Note und Los-Schlüssel: jedes Gerät erzeugt für dieselbe Note dasselbe Los */
export async function ticketIdentity(keys: VaultKeys, gradeKey: string): Promise<{ seed: number; id: string }> {
  const mac = await hmac(keys.master, `naklos/ticket|${gradeKey}`)
  const seed = new DataView(mac.buffer, mac.byteOffset).getUint32(0)
  return { seed, id: `t-${toHex(mac.slice(4, 14))}` }
}

/** Anonyme Kennung für den Zenturie-Zähler: je Person und Gruppe gleich, zwischen Gruppen nicht verknüpfbar */
export async function countToken(keys: VaultKeys, group: string): Promise<string> {
  return toHex(await hmac(keys.master, `drittversuch/zaehler|${group}`))
}

// ───────── Zusammenführen ─────────
// Fortschritt kann nur wachsen (Felder werden frei, Lose werden fertig). Deshalb lässt sich jeder
// Stand mit jedem anderen zusammenführen, egal in welcher Reihenfolge die Geräte synchronisieren.

const progress = (t: Ticket) => (t.done ? 1e6 : 0) + t.revealed.filter(Boolean).length + t.pullsDone + (t.unwrapped ? 0.5 : 0)

function minDefined(a?: number, b?: number): number | undefined {
  if (a === undefined) return b
  if (b === undefined) return a
  return Math.min(a, b)
}

export function mergeTicket(a: Ticket, b: Ticket): Ticket {
  // Unterschiedliche Lose für dieselbe Note (z.B. aus der Zeit vor dem Sync oder mit anderer Los-Art): das weiter gerubbelte gewinnt
  if (a.id !== b.id || a.kind !== b.kind) return progress(b) > progress(a) || (progress(b) === progress(a) && b.createdAt < a.createdAt) ? b : a
  const done = a.done || b.done
  return {
    ...a,
    revealed: a.revealed.map((r, i) => r || !!b.revealed[i]),
    pullsDone: Math.max(a.pullsDone, b.pullsDone),
    unwrapped: a.unwrapped || b.unwrapped || undefined,
    done,
    doneAt: done ? minDefined(a.done ? a.doneAt : undefined, b.done ? b.doneAt : undefined) : undefined,
    createdAt: Math.min(a.createdAt, b.createdAt),
    backfill: a.backfill && b.backfill ? true : undefined,
    guess: a.guess ?? b.guess,
    bet: a.bet ?? b.bet,
  }
}

export function mergeTickets(a: readonly Ticket[], b: readonly Ticket[]): Ticket[] {
  const byKey = new Map<string, Ticket>()
  const demos = new Map<string, Ticket>()
  for (const t of [...a, ...b]) {
    // Probe-Lose sind erfunden und bleiben auf ihrem Gerät
    if (t.demo) demos.set(t.id, demos.get(t.id) ?? t)
    else {
      const prev = byKey.get(t.key)
      byKey.set(t.key, prev ? mergeTicket(prev, t) : t)
    }
  }
  return [...byKey.values(), ...demos.values()]
}

export function mergeKnown(a: readonly string[] | null, b: readonly string[] | null): string[] | null {
  if (a === null && b === null) return null
  return [...new Set([...(a ?? []), ...(b ?? [])])]
}

/** Gleicher Inhalt? Reihenfolge der Lose und bekannten Noten spielt keine Rolle. */
export function samePayload(a: VaultPayload, b: VaultPayload): boolean {
  const norm = (p: VaultPayload) =>
    stable({ known: [...p.known].sort(), tickets: [...p.tickets].sort((x, y) => x.key.localeCompare(y.key)) })
  return norm(a) === norm(b)
}

/** JSON mit sortierten Schlüsseln; undefined-Felder fallen weg wie bei JSON.stringify */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? 'null' : stable(v))).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined).sort(([x], [y]) => (x < y ? -1 : 1))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

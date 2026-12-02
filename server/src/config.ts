import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const env = process.env
const production = env.NODE_ENV === 'production'

export interface Account {
  id: string
  user: string
  pass: string
}

export interface Config {
  port: number
  host: string
  dataDir: string
  /** Hier entstehen die kurzlebigen Sitzungsordner des Relays (je Abruf einer, danach gelöscht) */
  relayDir: string
  webDir: string
  nakBin: string
  inviteCode: string
  /** Nur Logins aus dieser Zenturie (z.B. A25a); leer = keine Prüfung */
  zenturie: string
  adminToken: string
  watchIntervalMin: number
  /** Watcher-Accounts. V1: nur der Betreiber; Helfer für Wahlmodule kämen hier dazu. */
  accounts: Account[]
  /** Logins, die sich Probe-Lose geben dürfen (normalisiert). Der Betreiber gehört immer dazu. */
  testUsers: Set<string>
  vapidSubject: string
  /** Zahl der Reverse Proxys davor: so viele Einträge von rechts in X-Forwarded-For gelten. 0 = keiner */
  trustProxy: number
}

/** Wie in der App: klein, ohne Leerzeichen, die Nummer allein bekommt die Hochschul-Domain */
export function normalizeLogin(input: string): string {
  const value = input.replace(/\s+/g, '').toLowerCase()
  return /^\d+$/.test(value) ? `${value}@nordakademie.de` : value
}

/** Erwartet einen normalisierten Login */
export function isValidLogin(login: string): boolean {
  return /^\d{1,12}@nordakademie\.de$/.test(login)
}

/** TEST_USERS (durch Komma getrennt) plus der Betreiber */
export function parseTestUsers(list: string | undefined, owner: string | undefined): Set<string> {
  return new Set([...(list ?? '').split(','), owner ?? ''].map(normalizeLogin).filter(Boolean))
}

export function loadConfig(): Config {
  const inviteCode = env.INVITE_CODE ?? (production ? '' : 'dev')
  if (!inviteCode) throw new Error('INVITE_CODE fehlt: ohne Code wäre der Relay ein offener CIS-Zugang.')
  // Apple lehnt Pushes mit Platzhalter-Kontakt ab – dann kämen auf iPhones stillschweigend keine Benachrichtigungen an
  const vapidSubject = env.VAPID_SUBJECT ?? (production ? '' : 'mailto:drittversuch@localhost')
  const validSubject = /^(mailto:[^@\s]+@[^@\s]+\.[a-z]{2,}|https:\/\/\S+)$/i.test(vapidSubject) && !/example\.|localhost/i.test(vapidSubject)
  if (production && !validSubject) {
    throw new Error('VAPID_SUBJECT fehlt oder ist ein Platzhalter: nötig ist eine echte mailto:- oder https:-Adresse, sonst bekommen iPhones keine Benachrichtigungen.')
  }
  const accounts: Account[] = env.CIS_USER && env.CIS_PASS ? [{ id: 'owner', user: env.CIS_USER, pass: env.CIS_PASS }] : []
  return {
    port: Number(env.PORT ?? 8787),
    host: env.HOST ?? '127.0.0.1',
    dataDir: path.resolve(env.DATA_DIR ?? path.join(here, '../data')),
    relayDir: path.resolve(env.RELAY_DIR ?? path.join(os.tmpdir(), 'drittversuch-relay')),
    webDir: path.resolve(env.WEB_DIR ?? path.join(here, '../../web/dist')),
    nakBin: env.NAK_BIN ?? 'nak',
    inviteCode,
    zenturie: (env.ZENTURIE ?? '').trim(),
    adminToken: env.ADMIN_TOKEN ?? '',
    watchIntervalMin: Math.max(1, Number(env.WATCH_INTERVAL_MIN ?? 15)),
    accounts,
    testUsers: parseTestUsers(env.TEST_USERS, env.CIS_USER),
    vapidSubject,
    trustProxy: Math.max(0, Math.trunc(Number(env.TRUST_PROXY ?? 0)) || 0),
  }
}

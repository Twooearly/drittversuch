import path from 'node:path'
import * as webpush from 'web-push'
import { isPushEndpoint } from './security.ts'
import { readJson, writeJson } from './store.ts'

export interface Subscription {
  endpoint: string
  keys: { p256dh: string; auth: string }
  /** Noch nicht bestandene Modulnummern des Geräts – die einzige teilnehmerbezogene Angabe auf dem Server */
  modules: string[]
  createdAt: string
}

export interface PushPayload {
  type: 'new-ticket'
  module_nr: string
  title: string
}

/** Selbsttest aus den Einstellungen: zeigt nur „funktioniert“, löst keinen Abgleich aus */
export interface TestPayload {
  type: 'test'
}

/** Mehr Geräte nimmt der Server nicht an */
export const MAX_SUBSCRIPTIONS = 500
/** Ein Push-Dienst, der nicht antwortet, darf niemanden aufhalten */
const SEND_TIMEOUT_MS = 10_000

type Sender = (sub: Subscription, payload: string) => Promise<unknown>

export class Push {
  publicKey = ''
  private subs: Subscription[] = []
  private file: string
  private keyFile: string
  private send: Sender
  private subject: string
  private timeoutMs: number

  constructor(dataDir: string, subject: string, send?: Sender, timeoutMs = SEND_TIMEOUT_MS) {
    this.timeoutMs = timeoutMs
    this.subject = subject
    this.file = path.join(dataDir, 'subscriptions.json')
    this.keyFile = path.join(dataDir, 'vapid.json')
    this.send = send ?? ((sub, payload) => webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload, { TTL: 60 * 60 * 24, timeout: SEND_TIMEOUT_MS }))
  }

  async init(): Promise<void> {
    let keys = await readJson<{ publicKey: string; privateKey: string } | null>(this.keyFile, null)
    if (!keys) {
      keys = webpush.generateVAPIDKeys()
      await writeJson(this.keyFile, keys)
    }
    this.publicKey = keys.publicKey
    webpush.setVapidDetails(this.subject, keys.publicKey, keys.privateKey)
    // Auch früher gespeicherte Adressen müssen zu einem Push-Dienst gehören
    this.subs = (await readJson<Subscription[]>(this.file, [])).filter((s) => isPushEndpoint(s.endpoint))
  }

  get count(): number {
    return this.subs.length
  }

  async add(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, modules: string[]): Promise<boolean> {
    const existing = this.subs.find((s) => s.endpoint === sub.endpoint)
    if (!existing && this.subs.length >= MAX_SUBSCRIPTIONS) return false
    const entry: Subscription = { endpoint: sub.endpoint, keys: sub.keys, modules, createdAt: existing?.createdAt ?? new Date().toISOString() }
    this.subs = [...this.subs.filter((s) => s.endpoint !== sub.endpoint), entry]
    await writeJson(this.file, this.subs)
    return true
  }

  /** Zustellen mit fester Obergrenze: das Socket-Timeout allein greift nur bei Stille */
  private async deliver(sub: Subscription, body: string): Promise<void> {
    let timer: NodeJS.Timeout | undefined
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Push-Dienst antwortet nicht')), this.timeoutMs)
    })
    try {
      await Promise.race([this.send(sub, body), limit])
    } finally {
      clearTimeout(timer)
    }
  }

  async remove(endpoint: string): Promise<void> {
    const before = this.subs.length
    this.subs = this.subs.filter((s) => s.endpoint !== endpoint)
    if (this.subs.length !== before) await writeJson(this.file, this.subs)
  }

  /** Test-Benachrichtigung an genau ein Gerät. Unbekannte oder abgelaufene Adressen melden sich als 'unknown'. */
  async test(endpoint: string): Promise<'sent' | 'unknown' | 'failed'> {
    const sub = this.subs.find((s) => s.endpoint === endpoint)
    if (!sub) return 'unknown'
    try {
      await this.deliver(sub, JSON.stringify({ type: 'test' } satisfies TestPayload))
      return 'sent'
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      if (status !== 404 && status !== 410) return 'failed'
      await this.remove(endpoint)
      return 'unknown'
    }
  }

  /** Schickt an alle Geräte, die dieses Modul belegen (außer `except`). Gibt die Zahl der Zustellungen zurück. */
  async notify(payload: PushPayload, toAll = false, except?: string): Promise<number> {
    const wanted = new Set(payload.module_nr.split(',').map((s) => s.trim()))
    const targets = this.subs.filter((s) => s.endpoint !== except && (toAll || s.modules.some((m) => m.split(',').some((part) => wanted.has(part.trim())))))
    const body = JSON.stringify(payload)
    const gone: string[] = []
    let sent = 0
    await Promise.all(
      targets.map(async (sub) => {
        try {
          await this.deliver(sub, body)
          sent++
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode
          if (status === 404 || status === 410) gone.push(sub.endpoint)
        }
      }),
    )
    if (gone.length) {
      this.subs = this.subs.filter((s) => !gone.includes(s.endpoint))
      await writeJson(this.file, this.subs)
    }
    return sent
  }
}

import path from 'node:path'
import * as webpush from 'web-push'
import { readJson, writeJson } from './store.ts'

export interface Subscription {
  endpoint: string
  keys: { p256dh: string; auth: string }
  /** Modulnummern des Geräts – die einzige teilnehmerbezogene Angabe auf dem Server */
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

type Sender = (sub: Subscription, payload: string) => Promise<unknown>

export class Push {
  publicKey = ''
  private subs: Subscription[] = []
  private file: string
  private keyFile: string
  private send: Sender
  private subject: string

  constructor(dataDir: string, subject: string, send?: Sender) {
    this.subject = subject
    this.file = path.join(dataDir, 'subscriptions.json')
    this.keyFile = path.join(dataDir, 'vapid.json')
    this.send = send ?? ((sub, payload) => webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload, { TTL: 60 * 60 * 24 }))
  }

  async init(): Promise<void> {
    let keys = await readJson<{ publicKey: string; privateKey: string } | null>(this.keyFile, null)
    if (!keys) {
      keys = webpush.generateVAPIDKeys()
      await writeJson(this.keyFile, keys)
    }
    this.publicKey = keys.publicKey
    webpush.setVapidDetails(this.subject, keys.publicKey, keys.privateKey)
    this.subs = await readJson<Subscription[]>(this.file, [])
  }

  get count(): number {
    return this.subs.length
  }

  async add(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, modules: string[]): Promise<void> {
    const existing = this.subs.find((s) => s.endpoint === sub.endpoint)
    const entry: Subscription = { endpoint: sub.endpoint, keys: sub.keys, modules, createdAt: existing?.createdAt ?? new Date().toISOString() }
    this.subs = [...this.subs.filter((s) => s.endpoint !== sub.endpoint), entry]
    await writeJson(this.file, this.subs)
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
      await this.send(sub, JSON.stringify({ type: 'test' } satisfies TestPayload))
      return 'sent'
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      if (status !== 404 && status !== 410) return 'failed'
      await this.remove(endpoint)
      return 'unknown'
    }
  }

  /** Schickt an alle Geräte, die dieses Modul belegen. Gibt die Zahl der Zustellungen zurück. */
  async notify(payload: PushPayload, toAll = false): Promise<number> {
    const wanted = new Set(payload.module_nr.split(',').map((s) => s.trim()))
    const targets = this.subs.filter((s) => toAll || s.modules.some((m) => m.split(',').some((part) => wanted.has(part.trim()))))
    const body = JSON.stringify(payload)
    const gone: string[] = []
    let sent = 0
    await Promise.all(
      targets.map(async (sub) => {
        try {
          await this.send(sub, body)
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

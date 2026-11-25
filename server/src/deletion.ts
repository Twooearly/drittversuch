import { randomBytes } from 'node:crypto'
import path from 'node:path'
import type { Push } from './push.ts'
import { readJson, writeJson } from './store.ts'
import type { Vaults } from './vault.ts'

export const DELETION_DAYS = 30
const DAY = 24 * 60 * 60 * 1000

/**
 * Löschanträge: nach DELETION_DAYS verschwindet alles, was der Server von einer Person hat –
 * die verschlüsselte Ablage und die Push-Adresse des Geräts, das den Antrag gestellt hat.
 * Bis dahin lässt sich der Antrag zurücknehmen.
 */
export interface DeletionRequest {
  /** Zum Zurücknehmen; liegt nur auf dem Gerät, das den Antrag gestellt hat */
  token: string
  vaultId: string | null
  endpoint: string | null
  requestedAt: string
  dueAt: string
}

interface DeletionState {
  pending: DeletionRequest[]
  /**
   * Ablage-IDs (nicht rückrechenbare Hashes), deren Inhalt gelöscht wurde. Geräte, die noch angemeldet sind,
   * erfahren daran, dass sie sich abmelden und lokal aufräumen sollen.
   */
  tombstones: string[]
}

/** Wird nach einem Antrag aufgerufen, z.B. für die Bestätigungsmail. Bekommt nur Fälligkeitsdatum und Token. */
export type DeletionNotifier = (request: Pick<DeletionRequest, 'token' | 'dueAt'>) => Promise<void>

export class Deletions {
  private file: string
  private state: DeletionState = { pending: [], tombstones: [] }
  private queue: Promise<unknown> = Promise.resolve()

  private vaults: Vaults
  private push: Push
  private notify: DeletionNotifier

  constructor(dataDir: string, vaults: Vaults, push: Push, notify: DeletionNotifier = async () => {}) {
    this.file = path.join(dataDir, 'deletions.json')
    this.vaults = vaults
    this.push = push
    this.notify = notify
  }

  async init(): Promise<void> {
    this.state = await readJson<DeletionState>(this.file, { pending: [], tombstones: [] })
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn)
    this.queue = next.catch(() => {})
    return next
  }

  private save(): Promise<void> {
    return writeJson(this.file, this.state)
  }

  request(vaultId: string | null, endpoint: string | null, now = Date.now()): Promise<DeletionRequest> {
    return this.serial(async () => {
      // Ein neuer Antrag für dieselbe Ablage ersetzt den alten
      this.state.pending = this.state.pending.filter((r) => !(vaultId && r.vaultId === vaultId))
      const request: DeletionRequest = {
        token: randomBytes(16).toString('hex'),
        vaultId,
        endpoint,
        requestedAt: new Date(now).toISOString(),
        dueAt: new Date(now + DELETION_DAYS * DAY).toISOString(),
      }
      this.state.pending.push(request)
      await this.save()
      // Ein Fehler beim Benachrichtigen darf den Antrag nicht kippen
      await this.notify({ token: request.token, dueAt: request.dueAt }).catch(() => {})
      return request
    })
  }

  cancel(token: string): Promise<boolean> {
    return this.serial(async () => {
      const before = this.state.pending.length
      this.state.pending = this.state.pending.filter((r) => r.token !== token)
      if (this.state.pending.length === before) return false
      await this.save()
      return true
    })
  }

  pendingFor(token: string): DeletionRequest | null {
    return this.state.pending.find((r) => r.token === token) ?? null
  }

  /** Fällige Anträge ausführen; gibt die Zahl der erledigten zurück */
  runDue(now = Date.now()): Promise<number> {
    return this.serial(async () => {
      const due = this.state.pending.filter((r) => Date.parse(r.dueAt) <= now)
      if (!due.length) return 0
      for (const r of due) {
        if (r.vaultId) {
          await this.vaults.remove(r.vaultId)
          if (!this.state.tombstones.includes(r.vaultId)) this.state.tombstones.push(r.vaultId)
        }
        if (r.endpoint) await this.push.remove(r.endpoint)
      }
      this.state.pending = this.state.pending.filter((r) => !due.includes(r))
      await this.save()
      return due.length
    })
  }

  isGone(vaultId: string): boolean {
    return this.state.tombstones.includes(vaultId)
  }

  /** Jemand meldet sich nach der Löschung neu an: die Ablage darf wieder entstehen */
  revive(vaultId: string): Promise<void> {
    return this.serial(async () => {
      if (!this.state.tombstones.includes(vaultId)) return
      this.state.tombstones = this.state.tombstones.filter((id) => id !== vaultId)
      await this.save()
    })
  }

  start(intervalMs = 60 * 60 * 1000): () => void {
    const tick = () => void this.runDue().catch(() => {})
    tick()
    const timer = setInterval(tick, intervalMs)
    return () => clearInterval(timer)
  }
}

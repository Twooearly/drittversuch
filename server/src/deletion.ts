import path from 'node:path'
import { readJson, writeJson } from './store.ts'
import type { Vaults } from './vault.ts'

export const DELETION_DAYS = 30
/** Obergrenzen, damit die Datei nicht beliebig wächst */
const MAX_PENDING = 2000
const MAX_TOMBSTONES = 5000
const DAY = 24 * 60 * 60 * 1000

/**
 * Löschanträge. Ein Antrag meldet sofort alle Geräte ab (sie bekommen für die Ablage 410 und räumen lokal auf);
 * gelöscht wird die verschlüsselte Ablage nach DELETION_DAYS. Meldet sich die Person vorher wieder an,
 * ist der Antrag abgebrochen und alles wieder da.
 */
export interface DeletionRequest {
  vaultId: string
  requestedAt: string
  dueAt: string
}

interface DeletionState {
  pending: DeletionRequest[]
  /**
   * Ablage-IDs (nicht rückrechenbare Hashes), deren Inhalt gelöscht wurde. Geräte, die die ganze Zeit offline waren,
   * erfahren daran, dass sie sich abmelden sollen.
   */
  tombstones: string[]
}

export class Deletions {
  private file: string
  private state: DeletionState = { pending: [], tombstones: [] }
  private queue: Promise<unknown> = Promise.resolve()
  private vaults: Vaults

  constructor(dataDir: string, vaults: Vaults) {
    this.file = path.join(dataDir, 'deletions.json')
    this.vaults = vaults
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

  /** null = zu viele offene Anträge */
  request(vaultId: string, now = Date.now()): Promise<DeletionRequest | null> {
    return this.serial(async () => {
      if (!this.isPending(vaultId) && this.state.pending.length >= MAX_PENDING) return null
      const request: DeletionRequest = {
        vaultId,
        requestedAt: new Date(now).toISOString(),
        dueAt: new Date(now + DELETION_DAYS * DAY).toISOString(),
      }
      // Ein neuer Antrag für dieselbe Ablage ersetzt den alten
      this.state.pending = [...this.state.pending.filter((r) => r.vaultId !== vaultId), request]
      await this.save()
      return request
    })
  }

  isPending(vaultId: string): boolean {
    return this.state.pending.some((r) => r.vaultId === vaultId)
  }

  /** Erneute Anmeldung: Antrag abbrechen. Gibt true zurück, wenn es einen gab. */
  cancel(vaultId: string): Promise<boolean> {
    return this.serial(async () => {
      const request = this.state.pending.find((r) => r.vaultId === vaultId)
      if (!request) return false
      this.state.pending = this.state.pending.filter((r) => r !== request)
      await this.save()
      return true
    })
  }

  /** Fällige Anträge ausführen; gibt die Zahl der erledigten zurück */
  runDue(now = Date.now()): Promise<number> {
    return this.serial(async () => {
      const due = this.state.pending.filter((r) => Date.parse(r.dueAt) <= now)
      if (!due.length) return 0
      for (const r of due) {
        await this.vaults.remove(r.vaultId)
        if (!this.state.tombstones.includes(r.vaultId)) this.state.tombstones.push(r.vaultId)
      }
      this.state.tombstones = this.state.tombstones.slice(-MAX_TOMBSTONES)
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

  start(log: (message: string) => void, intervalMs = 60 * 60 * 1000): () => void {
    const tick = () => void this.runDue().catch((e: NodeJS.ErrnoException) => log(`Löschung fehlgeschlagen (${e.code ?? e.name})`))
    tick()
    const timer = setInterval(tick, intervalMs)
    return () => clearInterval(timer)
  }
}

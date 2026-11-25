import { rm } from 'node:fs/promises'
import path from 'node:path'
import { readJson, writeJson } from './store.ts'

/**
 * Verschlüsselte Geräte-Sync-Ablagen. Der Server sieht nur eine ID und Chiffretext:
 * Schlüssel und ID entstehen auf dem Gerät aus dem CIS-Login, Inhalte kann er nicht lesen.
 */
export interface VaultEntry {
  rev: number
  data: string
  updatedAt: string
}

export type PutResult = { ok: true; rev: number } | { ok: false; current: VaultEntry | null }

export const VAULT_ID = /^[0-9a-f]{64}$/
/** Base64 des Chiffretexts; großzügig für ein paar hundert Lose */
export const MAX_DATA = 900_000

export class Vaults {
  private dir: string
  private locks = new Map<string, Promise<unknown>>()

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, 'vaults')
  }

  private file(id: string): string {
    if (!VAULT_ID.test(id)) throw new Error('ungültige Ablage-ID')
    return path.join(this.dir, `${id}.json`)
  }

  /** Schreibzugriffe je Ablage nacheinander, damit die rev-Prüfung nicht überholt wird */
  private exclusive<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const before = this.locks.get(id) ?? Promise.resolve()
    const next = before.then(fn, fn)
    this.locks.set(id, next)
    void next.finally(() => {
      if (this.locks.get(id) === next) this.locks.delete(id)
    }).catch(() => {})
    return next
  }

  get(id: string): Promise<VaultEntry | null> {
    return readJson<VaultEntry | null>(this.file(id), null)
  }

  /** Schreibt nur, wenn `rev` dem aktuellen Stand entspricht (0 = neu); sonst kommt der aktuelle Stand zurück */
  put(id: string, data: string, rev: number): Promise<PutResult> {
    return this.exclusive(id, async () => {
      const current = await this.get(id)
      if ((current?.rev ?? 0) !== rev) return { ok: false, current }
      const entry: VaultEntry = { rev: rev + 1, data, updatedAt: new Date().toISOString() }
      await writeJson(this.file(id), entry)
      return { ok: true, rev: entry.rev }
    })
  }

  remove(id: string): Promise<void> {
    return this.exclusive(id, () => rm(this.file(id), { force: true }))
  }
}

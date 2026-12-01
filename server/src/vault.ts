import { readdir, rm, stat } from 'node:fs/promises'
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

export type PutResult = { ok: true; rev: number } | { ok: false; current: VaultEntry | null } | { ok: false; full: true }

export const VAULT_ID = /^[0-9a-f]{64}$/
/** Base64 des Chiffretexts; großzügig für ein paar hundert Lose */
export const MAX_DATA = 900_000

/** Grenzen für alle Ablagen zusammen, damit niemand die Platte vollschreibt */
export const MAX_VAULTS = 1000
export const MAX_TOTAL = 300 * 1024 * 1024

export class Vaults {
  /** Größe je Ablage in Byte, beim ersten Schreiben von der Platte gelesen */
  private sizes: Promise<Map<string, number>> | null = null
  private limits: { count: number; total: number }
  private dir: string
  private locks = new Map<string, Promise<unknown>>()

  constructor(dataDir: string, limits = { count: MAX_VAULTS, total: MAX_TOTAL }) {
    this.limits = limits
    this.dir = path.join(dataDir, 'vaults')
  }

  private usage(): Promise<Map<string, number>> {
    this.sizes ??= this.scan().catch((e) => {
      this.sizes = null
      throw e
    })
    return this.sizes
  }

  private async scan(): Promise<Map<string, number>> {
    const sizes = new Map<string, number>()
    const names = await readdir(this.dir).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return [] as string[]
      throw e
    })
    for (const name of names) {
      const id = name.replace(/\.json$/, '')
      if (VAULT_ID.test(id)) sizes.set(id, (await stat(path.join(this.dir, name))).size)
    }
    return sizes
  }

  async has(id: string): Promise<boolean> {
    return (await this.usage()).has(id)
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
      const sizes = await this.usage()
      // Prüfen und belegen ohne await dazwischen, damit sich gleichzeitige Schreiber nicht überholen
      const before = sizes.get(id)
      let total = data.length - (before ?? 0)
      for (const size of sizes.values()) total += size
      if ((before === undefined && sizes.size >= this.limits.count) || total > this.limits.total) return { ok: false, full: true }
      sizes.set(id, data.length)
      const entry: VaultEntry = { rev: rev + 1, data, updatedAt: new Date().toISOString() }
      try {
        await writeJson(this.file(id), entry)
      } catch (e) {
        if (before === undefined) sizes.delete(id)
        else sizes.set(id, before)
        throw e
      }
      return { ok: true, rev: entry.rev }
    })
  }

  remove(id: string): Promise<void> {
    return this.exclusive(id, async () => {
      await rm(this.file(id), { force: true })
      ;(await this.usage()).delete(id)
    })
  }
}

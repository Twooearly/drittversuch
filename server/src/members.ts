import { createHash, randomBytes } from 'node:crypto'
import path from 'node:path'
import { readJson, writeJson } from './store.ts'

/** Logins, deren Zenturie schon geprüft ist. Nur gesalzene Hashes, nie der Login selbst. */
export class Members {
  private file: string
  private state = { salt: '', logins: [] as string[] }

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'members.json')
  }

  async init(): Promise<void> {
    this.state = await readJson(this.file, { salt: randomBytes(16).toString('hex'), logins: [] as string[] })
  }

  private hash(login: string): string {
    return createHash('sha256').update(`${this.state.salt}|${login}`).digest('hex').slice(0, 32)
  }

  has(login: string): boolean {
    return this.state.logins.includes(this.hash(login))
  }

  async add(login: string): Promise<void> {
    if (this.has(login)) return
    this.state.logins.push(this.hash(login))
    await writeJson(this.file, this.state)
  }
}

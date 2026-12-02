import { createHash, randomBytes } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import type { Account } from './config.ts'
import type { NakModule } from './nak.ts'
import type { PushPayload } from './push.ts'
import { type Releases, announceable, attemptOf } from './releases.ts'
import { readJson, writeJson } from './store.ts'

interface SeenState {
  salt: string
  /** je Account: „Modulnummer:Hash“ → Hash aus Note und Versuch (ältere Einträge: nur Modulnummer). Notenwerte stehen hier nie im Klartext. */
  accounts: Record<string, Record<string, string>>
}

export interface WatcherDeps {
  dataDir: string
  accounts: Account[]
  fetch: (account: Account, sessionDir: string) => Promise<NakModule[]>
  notify: (payload: PushPayload) => Promise<number>
  log: (message: string) => void
  /** Gemeinsam mit dem Relay, damit eine Note nicht doppelt gemeldet wird */
  releases?: Releases
}

function normalize(m: NakModule): string {
  const numeric = typeof m.grade_value === 'number' ? m.grade_value.toFixed(1) : m.grade.replace(/\(.*?\)/g, '').trim().toLowerCase()
  return `${numeric}|${attemptOf(m)}`
}

export class Watcher {
  private file: string
  private timer: NodeJS.Timeout | null = null
  private busy = false
  private deps: WatcherDeps
  private intervalMin = 15
  /** Letzter Durchlauf, in dem jeder Account abgerufen werden konnte; Start zählt als Schonfrist */
  private lastOk = Date.now()

  constructor(deps: WatcherDeps) {
    this.deps = deps
    this.file = path.join(deps.dataDir, 'seen.json')
  }

  /** Ein Fehler (z.B. kaputte seen.json) darf weder den Server beenden noch den Takt anhalten */
  private async safeTick(): Promise<void> {
    try {
      await this.tick()
    } catch (e) {
      this.deps.log(`Watcher: Durchlauf fehlgeschlagen (${(e as NodeJS.ErrnoException).code ?? (e as Error).name})`)
    }
  }

  start(intervalMin: number): void {
    if (!this.deps.accounts.length) {
      this.deps.log('Watcher aus: CIS_USER/CIS_PASS nicht gesetzt.')
      return
    }
    this.intervalMin = intervalMin
    const loop = () => {
      // etwas Streuung, damit das CIS keinen festen Takt sieht
      const wait = intervalMin * 60_000 * (0.9 + Math.random() * 0.2)
      this.timer = setTimeout(() => void this.safeTick().finally(loop), wait)
    }
    void this.safeTick().finally(loop)
  }

  /** Für /api/health/watcher: false, wenn seit vier Takten kein Abruf mehr durchging (z.B. Passwort abgelaufen) */
  healthy(now = Date.now()): boolean {
    return !this.deps.accounts.length || now - this.lastOk < 4 * this.intervalMin * 60_000
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
  }

  /** Ein Durchlauf über alle Accounts. Gibt die gemeldeten Module zurück. */
  async tick(): Promise<string[]> {
    if (this.busy) return []
    this.busy = true
    const fresh: NakModule[] = []
    let failed = false
    try {
      const state = await readJson<SeenState>(this.file, { salt: randomBytes(16).toString('hex'), accounts: {} })
      // Was ein Account schon gemeldet hat, meldet ein zweiter nicht nochmal
      const everSeen = new Set(Object.values(state.accounts).flatMap((a) => Object.entries(a).map(([k, h]) => (k.endsWith(`:${h}`) ? k : `${k}:${h}`))))

      for (const account of this.deps.accounts) {
        const sessionDir = path.join(this.deps.dataDir, `watch-${account.id}`)
        await mkdir(sessionDir, { recursive: true, mode: 0o700 })
        let modules: NakModule[]
        try {
          modules = await this.deps.fetch(account, sessionDir)
        } catch (e) {
          this.deps.log(`Watcher ${account.id}: ${(e as Error).message}`)
          failed = true
          continue
        }
        const baseline = !(account.id in state.accounts)
        // Eine leere Antwort taugt nicht als Ausgangslage: danach gälte jede alte Note als neu
        if (baseline && !modules.length) continue
        const seen = (state.accounts[account.id] ??= {})
        for (const m of modules) {
          if (!m.grade.trim() || !m.module_nr) continue
          const hash = createHash('sha256').update(`${state.salt}|${m.module_nr}|${normalize(m)}`).digest('hex').slice(0, 32)
          const key = `${m.module_nr}:${hash}`
          seen[key] = hash
          // Erster Lauf eines Accounts legt nur die Ausgangslage fest
          if (baseline || everSeen.has(key)) {
            this.deps.releases?.fromWatcher(m, false)
            continue
          }
          everSeen.add(key)
          // Schon über den Login eines anderen gemeldet
          if (this.deps.releases?.fromWatcher(m, true) || !announceable(m)) continue
          fresh.push(m)
        }
        if (baseline) this.deps.log(`Watcher ${account.id}: Ausgangslage mit ${Object.keys(seen).length} Noten gespeichert.`)
      }
      // Erst merken, dann melden: sonst käme bei voller Platte in jedem Durchlauf dieselbe Nachricht
      await writeJson(this.file, state)
      await this.deps.releases?.save()
      if (!failed) this.lastOk = Date.now()
      for (const m of fresh) {
        const sent = await this.deps.notify({ type: 'new-ticket', module_nr: m.module_nr, title: m.title })
        this.deps.log(`Neue Note in ${m.module_nr}: ${sent} Benachrichtigung(en) verschickt.`)
      }
    } finally {
      this.busy = false
    }
    return fresh.map((m) => m.module_nr)
  }
}

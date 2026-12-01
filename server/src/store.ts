import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

/** Nur eine fehlende Datei zählt als leer. Ist sie kaputt oder unlesbar, darf niemand sie stillschweigend überschreiben. */
export async function readJson<T>(file: string, fallback: T): Promise<T> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return fallback
    throw e
  }
  return JSON.parse(text) as T
}

const writing = new Map<string, Promise<void>>()

/** Schreibt erst in eine Nachbardatei und benennt dann um: nie eine halbe Datei. Je Datei nacheinander, der letzte Stand gewinnt. */
export function writeJson(file: string, value: unknown): Promise<void> {
  // Sofort festhalten: der Stand zählt zum Zeitpunkt des Aufrufs
  const text = JSON.stringify(value, null, 2)
  const next = (writing.get(file) ?? Promise.resolve()).then(
    () => replace(file, text),
    () => replace(file, text),
  )
  writing.set(file, next)
  const done = () => {
    if (writing.get(file) === next) writing.delete(file)
  }
  next.then(done, done)
  return next
}

async function replace(file: string, text: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(tmp, text, { mode: 0o600 })
    await rename(tmp, file)
  } catch (e) {
    await rm(tmp, { force: true })
    throw e
  }
}

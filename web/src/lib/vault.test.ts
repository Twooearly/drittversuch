import { describe, expect, it } from 'vitest'
import { createTicket } from './tickets'
import type { ApiModule, Ticket } from './types'
import { deriveVault, mergeKnown, mergeTickets, open, samePayload, seal, ticketIdentity, type VaultPayload } from './vault'

const FAST = 1000 // in Tests weniger Runden; die App nutzt PBKDF2_ITERATIONS
const mod = (nr: string, grade = '1,7'): ApiModule => ({
  module_nr: nr, title: `Modul ${nr}`, grade, grade_value: Number(grade.replace(',', '.')), attempt: 1, status: 'bestanden', credits: '5',
})

async function ticketFor(keys: Awaited<ReturnType<typeof deriveVault>>, m: ApiModule, now = 0): Promise<Ticket> {
  const { gradeKey } = await import('./grades')
  return createTicket(m, { ...(await ticketIdentity(keys, gradeKey(m))), now })
}

describe('Schlüssel', () => {
  it('sind für denselben Login gleich, sonst verschieden; Groß-/Kleinschreibung des Namens zählt nicht', async () => {
    const a = await deriveVault({ user: 'Erika', pass: 'geheim' }, FAST)
    const b = await deriveVault({ user: ' erika ', pass: 'geheim' }, FAST)
    const c = await deriveVault({ user: 'erika', pass: 'anders' }, FAST)
    const d = await deriveVault({ user: 'max', pass: 'geheim' }, FAST)
    expect(a).toEqual(b)
    expect(a.id).toMatch(/^[0-9a-f]{64}$/)
    expect(new Set([a.id, c.id, d.id]).size).toBe(3)
    // Die ID verrät den Schlüssel nicht
    expect(a.id).not.toBe(a.master)
  })
})

describe('Verschlüsselung', () => {
  const payload: VaultPayload = { v: 1, known: ['I101|1|1,7'], tickets: [] }

  it('kommt mit dem richtigen Schlüssel unverändert zurück, der Chiffretext verrät nichts', async () => {
    const keys = await deriveVault({ user: 'erika', pass: 'geheim' }, FAST)
    const sealed = await seal(keys, payload)
    expect(sealed).not.toContain('I101')
    expect(atob(sealed)).not.toContain('1,7')
    expect(await open(keys, sealed)).toEqual(payload)
    // Jedes Mal neuer IV
    expect(await seal(keys, payload)).not.toBe(sealed)
  })

  it('scheitert mit falschem Schlüssel und bei manipuliertem Inhalt', async () => {
    const keys = await deriveVault({ user: 'erika', pass: 'geheim' }, FAST)
    const other = await deriveVault({ user: 'erika', pass: 'anders' }, FAST)
    const sealed = await seal(keys, payload)
    await expect(open(other, sealed)).rejects.toThrow()
    const bytes = Uint8Array.from(atob(sealed), (ch) => ch.charCodeAt(0))
    bytes[bytes.length - 1] ^= 1
    await expect(open(keys, btoa(String.fromCharCode(...bytes)))).rejects.toThrow()
    // An eine andere Ablage-ID umgehängt: ebenfalls ungültig
    await expect(open({ ...keys, id: other.id }, sealed)).rejects.toThrow()
  })
})

describe('Gleiche Lose auf allen Geräten', () => {
  it('zwei Geräte erzeugen für dieselbe Note unabhängig dasselbe Los', async () => {
    const keys = await deriveVault({ user: 'erika', pass: 'geheim' }, FAST)
    const onPhone = await ticketFor(keys, mod('I151', '2,3'), 1000)
    const onLaptop = await ticketFor(keys, mod('I151', '2,3'), 5000)
    expect(onLaptop.id).toBe(onPhone.id)
    expect(onLaptop.kind).toBe(onPhone.kind)
    expect(onLaptop.cells).toEqual(onPhone.cells)
    expect(onLaptop.pulls).toEqual(onPhone.pulls)
  })

  it('andere Person oder andere Note ergibt ein anderes Los', async () => {
    const erika = await deriveVault({ user: 'erika', pass: 'geheim' }, FAST)
    const max = await deriveVault({ user: 'max', pass: 'geheim' }, FAST)
    const a = await ticketIdentity(erika, 'I151|1|2,3')
    expect((await ticketIdentity(max, 'I151|1|2,3')).id).not.toBe(a.id)
    expect((await ticketIdentity(erika, 'I151|2|2,3')).id).not.toBe(a.id)
  })
})

describe('Zusammenführen', () => {
  it('Fortschritt von beiden Geräten bleibt erhalten, egal in welcher Reihenfolge', async () => {
    const keys = await deriveVault({ user: 'erika', pass: 'geheim' }, FAST)
    const base = await ticketFor(keys, mod('I151', '2,3'), 1000)
    const n = base.revealed.length
    const phone = { ...base, revealed: base.revealed.map((_, i) => i < 2) }
    const laptop = { ...base, createdAt: 500, revealed: base.revealed.map((_, i) => i === n - 1) }
    const ab = mergeTickets([phone], [laptop])
    const ba = mergeTickets([laptop], [phone])
    expect(ab).toEqual(ba)
    expect(ab).toHaveLength(1)
    expect(ab[0].revealed.filter(Boolean)).toHaveLength(3)
    expect(ab[0].createdAt).toBe(500)
    // Idempotent
    expect(mergeTickets(ab, ab)).toEqual(ab)
  })

  it('fertig bleibt fertig, mit dem frühesten Zeitpunkt', async () => {
    const keys = await deriveVault({ user: 'erika', pass: 'geheim' }, FAST)
    const base = await ticketFor(keys, mod('I101'))
    const done1 = { ...base, done: true, doneAt: 300 }
    const done2 = { ...base, done: true, doneAt: 200 }
    expect(mergeTickets([base], [done1])[0]).toMatchObject({ done: true, doneAt: 300 })
    expect(mergeTickets([done1], [done2])[0].doneAt).toBe(200)
  })

  it('ausgepackt bleibt ausgepackt', async () => {
    const keys = await deriveVault({ user: 'erika', pass: 'geheim' }, FAST)
    const base = await ticketFor(keys, mod('I101'))
    const opened = { ...base, unwrapped: true }
    expect(mergeTickets([base], [opened])[0].unwrapped).toBe(true)
    expect(mergeTickets([opened], [base])[0].unwrapped).toBe(true)
    expect(mergeTickets([base], [base])[0].unwrapped).toBeFalsy()
  })

  it('zwei verschiedene Lose für dieselbe Note (aus der Zeit vor dem Sync): das weiter gerubbelte gewinnt', () => {
    const a = createTicket(mod('I101'), { seed: 1, now: 1 })
    const b = { ...createTicket(mod('I101'), { seed: 2, now: 2 }), done: true, doneAt: 9 }
    expect(mergeTickets([a], [b]).map((t) => t.id)).toEqual([b.id])
    expect(mergeTickets([b], [a]).map((t) => t.id)).toEqual([b.id])
  })

  it('Probe-Lose bleiben auf ihrem Gerät und werden nicht mit echten vermischt', () => {
    const real = createTicket(mod('I101'), { seed: 1 })
    const demo = createTicket(mod('I101'), { seed: 3, demo: true })
    expect(mergeTickets([real, demo], [real])).toHaveLength(2)
  })

  it('bekannte Noten: Vereinigung; null nur, wenn beide Seiten nichts wissen', () => {
    expect(mergeKnown(null, null)).toBeNull()
    expect(mergeKnown(null, ['a'])).toEqual(['a'])
    expect(mergeKnown(['a', 'b'], ['b', 'c'])?.sort()).toEqual(['a', 'b', 'c'])
  })

  it('gleicher Inhalt in anderer Reihenfolge gilt als gleich', () => {
    const t1 = createTicket(mod('I101'), { seed: 1 })
    const t2 = createTicket(mod('I102'), { seed: 2 })
    const reordered = Object.fromEntries(Object.entries(t1).reverse()) as unknown as Ticket
    expect(samePayload({ v: 1, known: ['x', 'y'], tickets: [t1, t2] }, { v: 1, known: ['y', 'x'], tickets: [t2, reordered] })).toBe(true)
    expect(samePayload({ v: 1, known: ['x'], tickets: [t1] }, { v: 1, known: ['x'], tickets: [{ ...t1, done: true }] })).toBe(false)
  })
})

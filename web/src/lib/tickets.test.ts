import { describe, expect, it } from 'vitest'
import { SCALE, average, gradeKey, guessResult, labelOf, newGrades, normalizeGrade, tierOf } from './grades'
import { rng } from './rng'
import { buildGrid3, buildPulls, buildSpins, buildSymbolPulls, createDemoTicket, createTicket, isWrapped, migrateTicket, openTicketFor, parseEntryDate, stackOrder } from './tickets'
import type { ApiModule, Ticket } from './types'

const count = (xs: string[], x: string) => xs.filter((c) => c === x).length
const mod = (over: Partial<ApiModule> = {}): ApiModule => ({
  module_nr: 'I151', title: 'Rechnernetze', grade: '1,7', grade_value: 1.7, attempt: 1, status: 'bestanden', credits: '5', ...over,
})

describe('3x3-Los', () => {
  it('zeigt die echte Note genau 3x und jede andere höchstens 2x', () => {
    for (const real of [...SCALE, '✓', '✗']) {
      for (let seed = 1; seed <= 300; seed++) {
        const cells = buildGrid3(real, rng(seed))
        expect(cells).toHaveLength(9)
        expect(cells.every(Boolean)).toBe(true)
        expect(count(cells, real)).toBe(3)
        for (const c of new Set(cells)) if (c !== real) expect(count(cells, c)).toBeLessThanOrEqual(2)
      }
    }
  })

  it('enthält ein benachbartes Köder-Paar, das besser ist als die echte Note', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const cells = buildGrid3('2,7', rng(seed))
      const adjacentBetter = cells.some((c, i) => {
        if (c === '2,7' || SCALE.indexOf(c as never) >= SCALE.indexOf('2,7')) return false
        const right = i % 3 < 2 && cells[i + 1] === c
        const below = i < 6 && cells[i + 3] === c
        return right || below
      })
      expect(adjacentBetter).toBe(true)
    }
  })
})

describe('Frühere Paar-Lose', () => {
  const old = (over: object = {}) =>
    ({ ...createTicket(mod(), { kind: 'grid3', seed: 7, now: 1 }), kind: 'pair', cells: ['1,7', '1,7', '1,3', '2,0', '3,0', '5,0'], revealed: Array(6).fill(false), ...over }) as unknown as Ticket

  it('werden auf jedem Gerät zum selben 3x3-Los, auch ohne Zahl', () => {
    for (const label of ['1,7', '✓', '✗']) {
      const a = migrateTicket(old({ label }))
      expect(a).toEqual(migrateTicket(old({ label })))
      expect(a.kind).toBe('grid3')
      expect(count(a.cells, label)).toBe(3)
      expect(a.revealed).toEqual(Array(9).fill(false))
      expect(isWrapped(a)).toBe(true)
    }
  })

  it('angefangene bleiben ausgepackt, fertige fertig; andere Lose bleiben unverändert', () => {
    expect(migrateTicket(old({ revealed: [true, ...Array(5).fill(false)] }))).toMatchObject({ unwrapped: true, done: false })
    expect(migrateTicket(old({ done: true, doneAt: 5 }))).toMatchObject({ done: true, doneAt: 5, kind: 'grid3' })
    const slot = createDemoTicket('slot', '2,0')
    expect(migrateTicket(slot)).toBe(slot)
  })
})

describe('Bandit', () => {
  it('mit ✓/✗: endet mit drei Gleichen, davor nie, nur Haken und Kreuz', () => {
    for (const real of ['✓', '✗']) {
      for (let seed = 1; seed <= 300; seed++) {
        const pulls = buildSymbolPulls(real, rng(seed))
        expect(pulls.length).toBeGreaterThanOrEqual(2)
        expect(pulls.length).toBeLessThanOrEqual(5)
        expect(pulls.at(-1)).toEqual([real, real, real])
        for (const p of pulls.slice(0, -1)) {
          expect(new Set(p).size).toBe(2)
          expect(p.every((g) => g === '✓' || g === '✗')).toBe(true)
        }
      }
    }
  })

  it('endet nach 2–5 Zügen mit drei Gleichen, davor nie', () => {
    for (const real of SCALE) {
      for (let seed = 1; seed <= 300; seed++) {
        const pulls = buildPulls(real, rng(seed))
        expect(pulls.length).toBeGreaterThanOrEqual(2)
        expect(pulls.length).toBeLessThanOrEqual(5)
        expect(pulls.at(-1)).toEqual([real, real, real])
        for (const p of pulls.slice(0, -1)) {
          expect(p).toHaveLength(3)
          expect(new Set(p).size).toBeGreaterThanOrEqual(2)
          expect(p.every((g) => (SCALE as readonly string[]).includes(g))).toBe(true)
        }
      }
    }
  })
})

  it('verrät die echte Note nicht über den Verlauf', () => {
    let realPairs = 0, otherPairs = 0, noPair = 0, repeats = 0
    for (let seed = 1; seed <= 2000; seed++) {
      const pulls = buildPulls('2,3', rng(seed)).slice(0, -1)
      let prev = ''
      for (const p of pulls) {
        const pair = p.find((g) => p.filter((x) => x === g).length === 2) ?? ''
        if (!pair) noPair++
        else if (pair === '2,3') realPairs++
        else otherPairs++
        if (pair && pair === prev) repeats++
        prev = pair
      }
    }
    expect(repeats).toBe(0)
    expect(noPair).toBeGreaterThan(200)
    expect(otherPairs).toBeGreaterThan(realPairs * 2)
  })

describe('Probe-Los', () => {
  it('koppelt Note und Los-Art nicht aneinander', () => {
    const grades = new Set<string>()
    for (let i = 0; i < 300; i++) {
      const t = createDemoTicket()
      if (t.kind === 'slot') grades.add(t.label)
    }
    expect(grades.size).toBeGreaterThan(8)
  })
})

describe('createTicket', () => {
  it('ist mit gleichem Seed identisch', () => {
    const a = createTicket(mod(), { seed: 42, now: 1 })
    const b = createTicket(mod(), { seed: 42, now: 1 })
    expect(a).toEqual(b)
  })

  it('gibt ✓/✗-Noten den Banditen mit Haken und Kreuz oder das Roulette, nie das 3x3-Los', () => {
    const kinds = new Set<string>()
    for (let seed = 1; seed < 50; seed++) {
      const t = createTicket(mod({ grade: 'bestanden', grade_value: null }), { seed })
      kinds.add(t.kind)
      expect(t.label).toBe('✓')
      if (t.kind === 'slot') expect(t.pulls.at(-1)).toEqual(['✓', '✓', '✓'])
    }
    expect([...kinds].sort()).toEqual(['roulette', 'slot'])
  })

  it('gibt Zahl-Noten alle drei Los-Arten', () => {
    const kinds = new Set<string>()
    for (let seed = 1; seed <= 200; seed++) kinds.add(createTicket(mod(), { seed }).kind)
    expect([...kinds].sort()).toEqual(['grid3', 'roulette', 'slot'])
  })

  it('Roulette: höchstens zweimal III, dann das Ergebnis', () => {
    let zeros = 0
    for (let seed = 1; seed <= 500; seed++) {
      const spins = buildSpins(rng(seed))
      expect(spins.length).toBeLessThanOrEqual(3)
      expect(spins.at(-1)).toEqual(['ergebnis'])
      if (spins.length > 1) zeros++
    }
    expect(zeros).toBeGreaterThan(130)
    expect(zeros).toBeLessThan(220)
  })
})

describe('Schnitt und Schätzung', () => {
  const t = (value: number | null, credits: string, status = 'bestanden') => ({ value, credits, status })
  it('gewichtet nach Credits und lässt Durchgefallene und Module ohne Credits weg', () => {
    expect(average([])).toBeNull()
    expect(average([t(1.0, '10'), t(2.0, '5')])).toBeCloseTo(4 / 3)
    expect(average([t(1.0, '5'), t(5.0, '5', 'nicht bestanden'), t(3.0, ''), t(null, '5')])).toBe(1)
    expect(average([t(2.0, '2,5')])).toBe(2)
  })
  it('wertet die Schätzung aus', () => {
    expect(guessResult(undefined, '1,7')).toBeNull()
    expect(guessResult('', '1,7')).toBeNull()
    expect(guessResult('1,7', '1,7')).toBe('exact')
    expect(guessResult('2,0', '1,7')).toBe('near')
    expect(guessResult('1,3', '1,7')).toBe('near')
    expect(guessResult('1,0', '1,7')).toBe('off')
    expect(guessResult('✓', '✓')).toBe('exact')
    expect(guessResult('✗', '✓')).toBe('off')
  })
})

describe('Noten', () => {
  it('normalisiert Versuche weg', () => {
    expect(normalizeGrade(mod({ grade: '5,0 (2.Versuch)', grade_value: 5 }))).toBe('5,0')
    expect(normalizeGrade(mod({ grade: '2.3', grade_value: undefined }))).toBe('2,3')
    expect(labelOf(mod({ grade: 'nicht bestanden', grade_value: null, status: 'nicht bestanden' }))).toBe('✗')
  })

  it('erkennt neue und geänderte Noten, ignoriert offene Module', () => {
    const known = [gradeKey(mod())]
    const list = [
      mod(),
      mod({ module_nr: 'I152', grade: '' }),
      mod({ module_nr: 'I153', grade: '5,0', grade_value: 5, status: 'nicht bestanden' }),
    ]
    expect(newGrades(known, list).map((m) => m.module_nr)).toEqual(['I153'])
    // zweiter Versuch im selben Modul ist ein neues Los
    const retry = mod({ module_nr: 'I153', grade: '3,0 (2.Versuch)', grade_value: 3, attempt: 2 })
    expect(newGrades([...known, gradeKey(list[2])], [retry])).toHaveLength(1)
    // Das CIS zeigt nur den neuesten Versuch: wer neu einsteigt, bekommt die Versuche davor als 5,0 dazu
    const third = mod({ module_nr: 'I155', grade: '2,0 (3.Versuch)', grade_value: 2, attempt: 3 })
    expect(newGrades([], [third]).map((m) => [m.attempt, labelOf(m)])).toEqual([[1, '5,0'], [2, '5,0'], [3, '2,0']])
    // geänderte Note ebenfalls
    expect(newGrades(known, [mod({ grade: '1,3', grade_value: 1.3 })])).toHaveLength(1)

    // anerkannt: kein Los
    expect(newGrades([], [mod({ module_nr: 'I154', recognized: true })])).toHaveLength(0)
  })

  it('stuft Noten ein', () => {
    expect(tierOf(1.0, 'bestanden')).toBe('jackpot')
    expect(tierOf(1.3, 'bestanden')).toBe('jackpot')
    expect(tierOf(2.7, 'bestanden')).toBe('win')
    expect(tierOf(4.0, 'bestanden')).toBe('small')
    expect(tierOf(5.0, 'nicht bestanden')).toBe('niete')
    expect(tierOf(null, 'bestanden')).toBe('win')
    expect(tierOf(null, 'nicht bestanden')).toBe('niete')
  })
})

describe('Stapel', () => {
  it('liest das Eintragsdatum aus dem CIS', () => {
    expect(new Date(parseEntryDate('24.06.2025')!).toDateString()).toBe(new Date(2025, 5, 24).toDateString())
    expect(parseEntryDate('')).toBeUndefined()
    expect(parseEntryDate('2025-06-24')).toBeUndefined()
  })

  it('legt Angefangenes oben, dann neue Noten (neueste zuerst), dann Nachgeholtes (älteste zuerst)', () => {
    const t = (nr: string, opts: { backfill?: boolean; now?: number; date?: string } = {}) =>
      createTicket(mod({ module_nr: nr, entry_date: opts.date }), { kind: 'grid3', seed: 1, backfill: opts.backfill, now: opts.now ?? 0 })
    const oldB = t('B-alt', { backfill: true, date: '01.03.2024' })
    const newB = t('B-neu', { backfill: true, date: '15.09.2025' })
    const fresh1 = t('N1', { now: 100 })
    const fresh2 = t('N2', { now: 200 })
    const started = { ...t('B-mitte', { backfill: true, date: '01.01.2025' }), revealed: [true, ...Array(8).fill(false)] }
    const finished = { ...t('fertig', { now: 300 }), done: true }
    const order = stackOrder([newB, fresh1, finished, oldB, started, fresh2]).map((x) => x.moduleNr)
    expect(order).toEqual(['B-mitte', 'N2', 'N1', 'B-alt', 'B-neu'])
  })
})

describe('Push-Klick', () => {
  it('findet nur ein offenes, echtes Los dieses Moduls', () => {
    const t = createTicket(mod({ module_nr: 'I151, I152' }), { kind: 'grid3', seed: 1 })
    expect(openTicketFor([t], 'I152')).toBe(t)
    expect(openTicketFor([t], 'I15')).toBeUndefined()
    expect(openTicketFor([{ ...t, done: true }], 'I152')).toBeUndefined()
    expect(openTicketFor([{ ...t, demo: true }], 'I152')).toBeUndefined()
  })
})

describe('Verpackung', () => {
  it('neue Lose sind verpackt; ausgepackte, angerubbelte und fertige nicht', () => {
    const t = createDemoTicket('grid3', '1,3')
    expect(isWrapped(t)).toBe(true)
    expect(isWrapped({ ...t, unwrapped: true })).toBe(false)
    expect(isWrapped({ ...t, revealed: t.revealed.map((_, i) => i === 0) })).toBe(false)
    expect(isWrapped({ ...createDemoTicket('slot', '2,0'), pullsDone: 1 })).toBe(false)
    expect(isWrapped({ ...t, done: true })).toBe(false)
  })
})

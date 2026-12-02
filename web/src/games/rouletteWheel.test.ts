import { describe, expect, it } from 'vitest'
import { SCALE } from '../lib/grades'
import { GRADE_POCKETS, POCKETS, RING, colorOf, fittingPockets, pocketAt, simulateSpin, steer } from './rouletteWheel'

describe('Roulette-Kessel', () => {
  it('trägt jede Note genau zweimal, nie zweimal nebeneinander', () => {
    expect(GRADE_POCKETS).toHaveLength(POCKETS)
    for (const g of SCALE) expect(GRADE_POCKETS.filter((x) => x === g)).toHaveLength(2)
    for (let i = 1; i < POCKETS; i++) expect(GRADE_POCKETS[i]).not.toBe(GRADE_POCKETS[(i % (POCKETS - 1)) + 1])
  })

  it('passende Fächer: III, Note oder Farbe', () => {
    expect(fittingPockets(true, '1,7', null)).toEqual([0])
    expect(fittingPockets(false, '1,7', null).map((i) => GRADE_POCKETS[i])).toEqual(['1,7', '1,7'])
    expect(fittingPockets(false, '✓', 'rot').every((i) => colorOf(i) === 'rot')).toBe(true)
    expect(fittingPockets(false, '✓', 'schwarz')).toHaveLength(11)
  })

  it('Kugel kommt zur Ruhe, jeder Dreh anders, Ergebnis lässt sich festlegen ohne Sprung', () => {
    const pockets = new Set<number>()
    const shapes = new Set<string>()
    for (const start of [{ wheel: 0, a: 0, r: 88 }, { wheel: 2, a: 1, r: 60 }]) {
      for (const power of [0.4, 0.9, 1.4]) {
        for (let seed = 1; seed <= 8; seed++) {
          const raw = simulateSpin(start, power, seed)
          const seconds = raw.frames.length / raw.fps
          expect(seconds).toBeGreaterThan(3)
          expect(seconds).toBeLessThan(13)
          const end = raw.frames.at(-1)!
          expect(end.z).toBe(0)
          expect(end.r).toBeLessThan(RING)
          pockets.add(raw.pocket)
          shapes.add(raw.hits.map((h) => h.kind[0]).join(''))
          // Während der Kessel verdreht wird, berührt die Kugel keine Stege
          for (const f of raw.frames.slice(5, raw.fps)) expect(f.r > RING || f.z > 1.6).toBe(true)
          for (const fits of [[0], fittingPockets(false, '2,3', null), fittingPockets(false, '✗', 'rot')]) {
            const { spin, pocket } = steer(raw, fits)
            expect(fits).toContain(pocket)
            const last = spin.frames.at(-1)!
            expect(pocketAt(last.a - last.wheel)).toBe(pocket)
            // Kessel springt nicht: Bild für Bild nur kleine Schritte
            for (let i = 1; i < spin.frames.length; i++) expect(Math.abs(spin.frames[i].wheel - spin.frames[i - 1].wheel)).toBeLessThan(0.25)
          }
        }
      }
    }
    expect(pockets.size).toBeGreaterThan(10)
    expect(shapes.size).toBeGreaterThan(20)
  })
})

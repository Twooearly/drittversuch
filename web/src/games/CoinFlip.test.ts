import { describe, expect, it } from 'vitest'
import { plan } from './CoinFlip'

describe('Münzwurf-Plan', () => {
  it('endet in der richtigen Lage, Klirren liegt in der Animation', () => {
    for (const [outcome, mod] of [['edge', 90], ['pass', 0], ['fail', 180]] as const) {
      for (const power of [0.4, 0.9, 1.4]) {
        const p = plan(power, outcome)
        expect(p.rest % 360).toBe(mod)
        expect(String(p.coin.at(-1)!.transform)).toMatch(new RegExp(`rotateX\\(${p.rest}deg\\)$`))
        expect(p.coin.at(-1)!.offset).toBe(1)
        for (const c of p.clinks) expect(c.at).toBeLessThanOrEqual(p.duration)
      }
    }
  })
  it('flach gelandet klirrt sie immer schneller', () => {
    const at = plan(1, 'pass').clinks.slice(3).map((c) => c.at)
    const gaps = at.slice(1).map((t, i) => t - at[i])
    expect(gaps.length).toBeGreaterThan(8)
    expect(gaps.at(-1)!).toBeLessThan(gaps[0])
  })
})

/** Form der Packung wie ein goldenes Ticket, 3:2 in einem 300×200-Raster: ausgerundete Ecken, Zähne links und rechts. */
const W = 300
const H = 200
const M = 8
const CORNER = 18
const BITES = 7
const BITE = 7

function outline(): string {
  const top = M + CORNER
  const pitch = (H - 2 * top) / BITES
  const gap = (pitch - 2 * BITE) / 2
  const x1 = W - M
  let d = `M${M + CORNER} ${M}H${x1 - CORNER}A${CORNER} ${CORNER} 0 0 0 ${x1} ${top}`
  for (let i = 0; i < BITES; i++) d += `v${gap}a${BITE} ${BITE} 0 0 0 0 ${2 * BITE}v${gap}`
  d += `A${CORNER} ${CORNER} 0 0 0 ${x1 - CORNER} ${H - M}H${M + CORNER}A${CORNER} ${CORNER} 0 0 0 ${M} ${H - top}`
  for (let i = 0; i < BITES; i++) d += `v${-gap}a${BITE} ${BITE} 0 0 0 0 ${-2 * BITE}v${-gap}`
  return `${d}A${CORNER} ${CORNER} 0 0 0 ${M + CORNER} ${M}Z`
}

function frame(): string {
  const a = 24
  const r = 10
  const t = 20
  return `M${a + r} ${t}H${W - a - r}A${r} ${r} 0 0 0 ${W - a} ${t + r}V${H - t - r}A${r} ${r} 0 0 0 ${W - a - r} ${H - t}H${a + r}A${r} ${r} 0 0 0 ${a} ${H - t - r}V${t + r}A${r} ${r} 0 0 0 ${a + r} ${t}Z`
}

const svg = (body: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${body}</svg>`)}")`

/** Masken und Rahmenlinie als CSS-Variablen (siehe .pack-foil) */
export const PACK_VARS: Record<string, string> = {
  '--pack-outer': svg(`<path d="${outline()}" stroke="#000" stroke-width="7" stroke-linejoin="round"/>`),
  '--pack-inner': svg(`<path d="${outline()}"/>`),
  '--pack-frame': svg(`<path d="${frame()}" fill="none" stroke="#6b3f05" stroke-opacity=".75" stroke-width="1.3"/>`),
}

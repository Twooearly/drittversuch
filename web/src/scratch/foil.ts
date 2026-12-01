import { T } from '../texte'
export type FoilTone = 'silver' | 'gold'
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

const STOPS: Record<FoilTone, string[]> = {
  silver: ['#aeb3ba', '#eef0f3', '#9a9fa7', '#dfe2e6', '#b9bdc4', '#f3f4f6', '#a4a9b1'],
  gold: ['#c9962a', '#fbe58a', '#b98320', '#f6d566', '#d2a437', '#fff0a8', '#c08a22'],
}

export const FLAKE_COLORS: Record<FoilTone, string[]> = {
  silver: ['#c4c8ce', '#e9ebee', '#9fa4ab', '#d5d8dd'],
  gold: ['#e2b545', '#fbe58a', '#c08a22', '#f6d566'],
}

/** Erzeugt die Rubbelschicht: Metallverlauf, Körnung, Muster und ein "?" je Feld. */
export function makeFoil(w: number, h: number, dpr: number, tone: FoilTone, cells: Rect[], plain?: { stops: string[] }): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * dpr))
  c.height = Math.max(1, Math.round(h * dpr))
  const g = c.getContext('2d')!
  g.scale(dpr, dpr)

  const grad = g.createLinearGradient(0, 0, w, h)
  ;(plain?.stops ?? STOPS[tone]).forEach((color, i, all) => grad.addColorStop(i / (all.length - 1), color))
  g.fillStyle = grad
  g.fillRect(0, 0, w, h)

  // gebürstetes Metall: feine waagerechte Striche
  for (let i = 0; i < (w * h) / 55; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.06)'
    g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 14, 0.6)
  }

  if (plain) return c

  // Sicherheitsmuster wie auf echten Losen
  g.save()
  g.translate(w / 2, h / 2)
  g.rotate(-Math.PI / 7)
  g.font = '700 10px system-ui, sans-serif'
  g.fillStyle = tone === 'gold' ? 'rgba(120,70,0,0.16)' : 'rgba(40,50,70,0.13)'
  const word = `${T.app.logo} ✦ `
  const step = g.measureText(word).width
  const reach = Math.hypot(w, h)
  for (let y = -reach, row = 0; y < reach; y += 15, row++) {
    for (let x = -reach - (row % 2) * (step / 2); x < reach; x += step) g.fillText(word, x, y)
  }
  g.restore()

  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (const cell of cells) {
    const size = Math.min(cell.w, cell.h)
    const cx = cell.x + cell.w / 2
    const cy = cell.y + cell.h / 2
    g.strokeStyle = tone === 'gold' ? 'rgba(120,70,0,0.25)' : 'rgba(40,50,70,0.2)'
    g.lineWidth = 2
    g.setLineDash([5, 5])
    g.beginPath()
    g.arc(cx, cy, size * 0.33, 0, Math.PI * 2)
    g.stroke()
    g.setLineDash([])
    g.font = `900 ${Math.round(size * 0.36)}px system-ui, sans-serif`
    g.fillStyle = tone === 'gold' ? 'rgba(120,70,0,0.3)' : 'rgba(40,50,70,0.26)'
    g.fillText(T.rubbeln.feld, cx, cy + 1)
  }
  return c
}

/** Goldenes Ticket: breite schräge Glanzbänder, nach rechts unten dunkler, ohne Aufdruck */
const PACK_STOPS = ['#e9b93a', '#fbe58a', '#cf9a2a', '#e6b13c', '#fff0a8', '#e2b545', '#a9701c', '#c98f2a']

let packFoil = ''

/** Goldfolie der Lose-Packungen: einmal gerendert, danach nur noch als Hintergrundbild verwendet */
export function ensurePackFoil(): void {
  if (packFoil || typeof document === 'undefined') return
  packFoil = makeFoil(360, 240, 2, 'gold', [], { stops: PACK_STOPS }).toDataURL('image/jpeg', 0.85)
  document.documentElement.style.setProperty('--pack-foil', `url("${packFoil}")`)
}

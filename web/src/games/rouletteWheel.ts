import { rng } from '../lib/rng'

/** Fach 0 ist die grüne „III“, dann 22 Fächer abwechselnd rot (ungerade) und schwarz (gerade) */
export const POCKETS = 23
/** Breite eines Fachs in Grad */
export const P = 360 / POCKETS
const PR = (2 * Math.PI) / POCKETS

/** Radien im Kessel (SVG-Einheiten, Mitte 0) */
export const WALL = 92 // Außenwand der Kugelbahn
export const RING = 76 // Außenkante der Fächer
export const CONE = 54 // Innenkante der Fächer (Kegel in der Mitte)
export const DIAMOND_R = 81 // Rauten am Hang, unterhalb der Laufbahn an der Wand
export const BALL = 3.6
const DIAMOND_SIZE = 2.6
/** Rauten: feststehend, acht Stück */
export const DIAMONDS = Array.from({ length: 8 }, (_, i) => ((i * 45 + 22.5) * Math.PI) / 180)
/** Über so hohe Stege fliegt die Kugel hinweg */
const FRET_HEIGHT = 1.6

export type Color = 'rot' | 'schwarz'
export const colorOf = (i: number): Color | 'gruen' => (i === 0 ? 'gruen' : i % 2 ? 'rot' : 'schwarz')

/**
 * Noten auf den Fächern 1–22: jede Note zweimal, gemischt, damit gute und schlechte Noten nebeneinander liegen.
 * Die beiden gleichen sind nie Nachbarn.
 */
export const GRADE_POCKETS: readonly string[] = [
  '', '1,3', '4,0', '2,0', '3,3', '1,0', '5,0', '2,7', '3,7', '1,7', '3,0', '2,3',
  '3,3', '1,0', '4,0', '2,7', '1,7', '5,0', '2,0', '3,7', '1,3', '3,0', '2,3',
]

/** Fächer, die als Ergebnis passen: die III, alle mit der Note oder alle der Farbe */
export function fittingPockets(zero: boolean, label: string, color: Color | null): number[] {
  if (zero) return [0]
  return Array.from({ length: POCKETS - 1 }, (_, i) => i + 1).filter((i) => (color ? colorOf(i) === color : GRADE_POCKETS[i] === label))
}

/** Feste Wahl aus den passenden Fächern, für ein schon fertiges Los (Anzeige nach dem Öffnen) */
export function restingPocket(seed: number, fits: number[]): number {
  return rng(seed).pick(fits)
}

const mod = (a: number, n: number) => ((a % n) + n) % n
/** Welches Fach liegt unter dem Winkel (Bogenmaß, relativ zum Kessel, im Uhrzeigersinn ab oben)? */
export const pocketAt = (rel: number) => mod(Math.round(rel / PR), POCKETS)

/** Lage im Bild: Winkel im Uhrzeigersinn ab oben, Bogenmaß */
export interface Frame {
  wheel: number
  /** Kugel: Winkel, Abstand zur Mitte, Höhe */
  a: number
  r: number
  z: number
  /** Rollgeräusch 0–1 (nur wenn sie rollt) */
  roll: number
}

export interface Hit {
  t: number
  kind: 'steg' | 'raute' | 'landung' | 'wand'
  v: number
}

export interface Spin {
  frames: Frame[]
  hits: Hit[]
  /** Bildrate der Aufzeichnung */
  fps: number
  pocket: number
}

export interface SpinStart {
  wheel: number
  a: number
  r: number
}

const STEP = 1 / 240
const FPS = 60

/**
 * Ein Dreh als 2,5D-Simulation, von oben gesehen. Der Kessel dreht im Uhrzeigersinn, die Kugel läuft gegen ihn an der
 * Außenwand, bis sie zu langsam ist; die geneigte Schüssel zieht sie dann nach innen. Rauten und Stege werfen sie zurück,
 * bei harten Treffern hebt sie ab und fliegt über die Stege. Der drehende Boden reißt sie mit, bis sie im Fach ruht.
 * Kraft 0,4–1,4 bestimmt Kugel- und Kesseltempo.
 */
export function simulateSpin(start: SpinStart, power: number, seed: number): Spin {
  const random = rng(seed)
  const jitter = (s: number) => 1 + (random.next() * 2 - 1) * s
  let wheel = start.wheel
  let omega = (1.7 + 0.7 * power) * jitter(0.1) // Kessel, rad/s im Uhrzeigersinn; läuft langsam aus
  // Kugel: von oben auf die Bahn, gegen den Kessel (gegen den Uhrzeigersinn)
  const fromPocket = start.r < RING
  let x = start.r * Math.sin(start.a)
  let y = -start.r * Math.cos(start.a)
  const speed = (420 + 230 * power) * jitter(0.08)
  // Tangente gegen den Uhrzeigersinn: (-cos a, -sin a)
  let vx = -Math.cos(start.a) * speed
  let vy = -Math.sin(start.a) * speed
  // Aus einem Fach heraus: hochwerfen und nach außen, damit sie zuerst auf die Bahn kommt
  let z = fromPocket ? 4 : 0
  let vz = fromPocket ? 110 : 0
  if (fromPocket) {
    vx += Math.sin(start.a) * 160
    vy += -Math.cos(start.a) * 160
  }

  const frames: Frame[] = []
  const hits: Hit[] = []
  let pocket: number | null = null
  /** Ist unten bei den Fächern angekommen */
  let ringLevel = false
  let seenTrack = !fromPocket
  let still = 0
  let settled = -1
  let roll = 0
  const frameOf = (): Frame => ({ wheel, a: Math.atan2(x, -y), r: Math.hypot(x, y), z: Math.max(0, z), roll })
  const hit = (t: number, kind: Hit['kind'], v: number) => {
    const last = hits[hits.length - 1]
    if (v < 0.04 || (last && t - last.t < 0.02)) return
    hits.push({ t, kind, v: Math.min(1, v) })
  }

  for (let n = 0, t = 0; t < 16; n++, t = n * STEP) {
    const r = Math.hypot(x, y) || 1e-6
    const a = Math.atan2(x, -y)
    const ux = x / r
    const uy = y / r
    // Tangente im Uhrzeigersinn und Bodengeschwindigkeit des Kessels an dieser Stelle
    const tx = -uy
    const ty = ux
    const onWheel = r < RING
    // Unten bei den Fächern erst, wenn sie von der Bahn herunterkommt (nicht beim Hochwerfen aus einem Fach)
    if (r > RING + 1) {
      ringLevel = false
      seenTrack = true
    } else if (r < RING - BALL && seenTrack) ringLevel = true
    const bx = onWheel ? omega * r * tx : 0
    const by = onWheel ? omega * r * ty : 0

    if (settled >= 0) {
      // Liegt im Fach: dreht mit, der Kessel bremst aus
      omega = Math.max(0, omega - 1.6 * STEP)
    } else if (z > 0 || vz > 0) {
      // In der Luft: nur Schwerkraft nach unten
      vz -= 900 * STEP
      z += vz * STEP
      if (z <= 0) {
        z = 0
        if (vz < -25) {
          hit(t, 'landung', -vz / 160)
          vz = -vz * 0.42
          z = 0.01
        } else vz = 0
      }
    } else {
      // Auf dem Boden: Schüssel zieht nach innen, Reibung gegen die Unterlage
      const pull = onWheel ? 70 : 150
      vx -= ux * pull * STEP
      vy -= uy * pull * STEP
      const rx = vx - bx
      const ry = vy - by
      const rel = Math.hypot(rx, ry)
      if (rel > 0) {
        // Rollwiderstand; auf dem Kessel nimmt der Boden die Kugel zusätzlich mit
        const slow = Math.min(rel, (onWheel ? 40 : 45 + 0.22 * rel) * STEP) + (onWheel ? rel * (1 - Math.exp(-2.6 * STEP)) : 0)
        vx -= (rx / rel) * slow
        vy -= (ry / rel) * slow
      }
      roll = Math.min(1, rel / 500)
    }
    if (settled < 0 && z > 0) roll = 0

    // Bewegen
    if (settled >= 0) {
      const rr = Math.hypot(x, y)
      const aa = Math.atan2(x, -y) + omega * STEP
      x = rr * Math.sin(aa)
      y = -rr * Math.cos(aa)
    } else {
      x += vx * STEP
      y += vy * STEP
    }
    wheel += omega * STEP
    if (settled < 0) omega *= Math.exp(-STEP / 9)

    if (settled < 0) {
      const nr = Math.hypot(x, y)
      const nux = x / nr
      const nuy = y / nr
      // Außenwand
      if (nr > WALL - BALL) {
        const vr = vx * nux + vy * nuy
        x = nux * (WALL - BALL)
        y = nuy * (WALL - BALL)
        if (vr > 0) {
          vx -= vr * nux * 1.3
          vy -= vr * nuy * 1.3
          if (vr > 60) hit(t, 'wand', vr / 400)
        }
      }
      // Kegel in der Mitte
      if (nr < CONE + BALL) {
        const vr = vx * nux + vy * nuy
        x = nux * (CONE + BALL)
        y = nuy * (CONE + BALL)
        if (vr < 0) {
          vx -= vr * nux * 1.35
          vy -= vr * nuy * 1.35
        }
      }
      // Rauten
      if (z < 2.5) {
        for (const d of DIAMONDS) {
          const dx = x - DIAMOND_R * Math.sin(d)
          const dy = y + DIAMOND_R * Math.cos(d)
          const dist = Math.hypot(dx, dy)
          if (dist < BALL + DIAMOND_SIZE) {
            const nx = dx / dist
            const ny = dy / dist
            const vn = vx * nx + vy * ny
            x += nx * (BALL + DIAMOND_SIZE - dist)
            y += ny * (BALL + DIAMOND_SIZE - dist)
            if (vn < 0) {
              const e = 0.45 * jitter(0.3)
              vx -= (1 + e) * vn * nx
              vy -= (1 + e) * vn * ny
              // Rauten sind schräg: harte Treffer werfen die Kugel hoch
              vz = Math.max(vz, -vn * 0.32 * jitter(0.35))
              if (vz > 20) z = Math.max(z, 0.01)
              hit(t, 'raute', -vn / 350)
            }
          }
        }
      }
      // Die Fächer liegen tiefer als die Bahn: zurück nach draußen nur mit einem hohen Sprung
      if (ringLevel && z < 3 && nr > RING - BALL) {
        const vr = vx * nux + vy * nuy
        x = nux * (RING - BALL)
        y = nuy * (RING - BALL)
        if (vr > 0) {
          vx -= vr * nux * 1.3
          vy -= vr * nuy * 1.3
        }
      }
      // Stege zwischen den Fächern: nur am Boden, gemessen im mitdrehenden Kessel
      const inRing = nr < RING && z < FRET_HEIGHT
      const relA = Math.atan2(x, -y) - wheel
      if (!inRing) pocket = null
      else if (pocket === null) {
        pocket = pocketAt(relA)
        // Auf einen Steg gefallen? Dann springt sie ab
        const off = Math.abs(mod(relA - pocket * PR + PR / 2, PR) - PR / 2)
        if (off > PR / 2 - BALL / nr) {
          vz = Math.max(vz, 30 + 40 * random.next())
          z = 0.01
          hit(t, 'steg', 0.3)
        }
      } else {
        const center = pocket * PR
        const off = mod(relA - center + Math.PI, 2 * Math.PI) - Math.PI
        const limit = PR / 2 - BALL / nr
        if (Math.abs(off) > limit) {
          // Steg getroffen: Geschwindigkeit relativ zum Kessel quer zum Steg umkehren
          const ang = Math.atan2(x, -y)
          const qx = Math.cos(ang)
          const qy = Math.sin(ang)
          const sx = omega * nr * qx
          const sy = omega * nr * qy
          const vt = (vx - sx) * qx + (vy - sy) * qy
          if (Math.sign(vt) === Math.sign(off)) {
            const e = 0.5 * jitter(0.35)
            vx -= (1 + e) * vt * qx
            vy -= (1 + e) * vt * qy
            if (Math.abs(vt) > 70) {
              vz = Math.abs(vt) * 0.3 * jitter(0.4)
              z = 0.01
            }
            hit(t, 'steg', Math.abs(vt) / 300)
          }
          // zurück ins Fach
          const back = center + wheel + Math.sign(off) * limit
          x = nr * Math.sin(back)
          y = -nr * Math.cos(back)
        }
      }

      // Ruhe: im Fach, am Boden, kaum noch Tempo gegenüber dem Kessel
      if (pocket !== null && z === 0 && vz === 0) {
        const ang = Math.atan2(x, -y)
        const relSpeed = Math.hypot(vx - omega * nr * Math.cos(ang), vy - omega * nr * Math.sin(ang))
        still = relSpeed < 10 ? still + STEP : 0
        if (still > 0.35 || t > 12) {
          settled = t
          roll = 0
          hit(t, 'landung', 0.25)
        }
      } else still = 0
    } else if (omega === 0) {
      frames.push(frameOf())
      break
    }

    if (n % (240 / FPS) === 0) frames.push(frameOf())
  }

  const last = frames[frames.length - 1]
  return { frames, hits, fps: FPS, pocket: pocketAt(last.a - last.wheel) }
}

/**
 * Ergebnis festlegen, ohne die Bewegung anzufassen: Alle Fächer sind physikalisch gleich, also darf der Kessel um ganze
 * Fächer verdreht werden. Das passiert in der ersten Sekunde, solange die Kugel noch draußen auf der Bahn kreist und die
 * Stege nicht berührt. Von den passenden Fächern nimmt es das nächste, damit sich so wenig wie möglich dreht.
 */
export function steer(spin: Spin, fits: number[]): { spin: Spin; pocket: number } {
  const dist = (p: number) => mod(spin.pocket - p + POCKETS / 2, POCKETS) - POCKETS / 2
  const target = fits.reduce((best, p) => (Math.abs(dist(p)) < Math.abs(dist(best)) ? p : best))
  const shift = dist(target) * PR
  const ramp = Math.min(spin.frames.length, spin.fps)
  const frames = spin.frames.map((f, i) => {
    const u = Math.min(1, i / ramp)
    return { ...f, wheel: f.wheel + shift * u * u * (3 - 2 * u) }
  })
  return { spin: { ...spin, frames, pocket: target }, pocket: target }
}

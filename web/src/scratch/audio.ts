import { getState } from '../lib/store'

let ctx: AudioContext | null = null
let master: GainNode | null = null
let scratchGain: GainNode | null = null
let scratchFilter: BiquadFilterNode | null = null
let noise: AudioBuffer | null = null
let rollGain: GainNode | null = null
let rollSrc: AudioBufferSourceNode | null = null

function enabled(): boolean {
  return getState().settings.sound
}

/** Muss in einer Berührung aufgerufen werden – vorher lässt iOS keinen Ton zu. */
export function unlockAudio(): void {
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    ctx = new Ctor()
    master = ctx.createGain()
    master.gain.value = 0.9
    master.connect(ctx.destination)

    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1

    // Dauerhaft laufendes Rauschen, dessen Lautstärke dem Finger folgt
    const src = ctx.createBufferSource()
    src.buffer = noise
    src.loop = true
    scratchFilter = ctx.createBiquadFilter()
    scratchFilter.type = 'bandpass'
    scratchFilter.frequency.value = 2600
    scratchFilter.Q.value = 0.7
    scratchGain = ctx.createGain()
    scratchGain.gain.value = 0
    src.connect(scratchFilter).connect(scratchGain).connect(master)
    src.start()

    // Rollende Kugel: dichte Folge winziger, unregelmäßiger Anschläge auf dem Holz (kein Rauschen, das klingt nach Wind).
    // Die Abspielrate folgt dem Tempo: schneller = dichter und heller.
    const sr = ctx.sampleRate
    const grains = ctx.createBuffer(1, sr * 2, sr)
    const g = grains.getChannelData(0)
    for (let e = 0; e < 1200; e++) {
      const at = Math.floor(Math.random() * g.length)
      const amp = 0.25 + 0.75 * Math.random() ** 2
      for (let n = 0; n < sr * 0.012; n++) {
        const x = n / sr
        g[(at + n) % g.length] += amp * (Math.exp(-x / 0.0008) * Math.sin(2 * Math.PI * 4300 * x) + 0.4 * Math.exp(-x / 0.0015) * Math.sin(2 * Math.PI * 2500 * x))
      }
    }
    const peak = g.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    for (let i = 0; i < g.length; i++) g[i] /= peak
    rollSrc = ctx.createBufferSource()
    rollSrc.buffer = grains
    rollSrc.loop = true
    rollGain = ctx.createGain()
    rollGain.gain.value = 0
    rollSrc.connect(rollGain).connect(master)
    rollSrc.start()
  }
  if (ctx.state === 'suspended') void ctx.resume()
}

/** speed in px/ms; 0 = Finger weg */
export function scratchSound(speed: number): void {
  if (!ctx || !scratchGain || !scratchFilter) return
  const now = ctx.currentTime
  const level = enabled() ? Math.min(1, speed / 1.6) * 0.22 : 0
  scratchGain.gain.cancelScheduledValues(now)
  scratchGain.gain.setTargetAtTime(level, now, speed > 0 ? 0.015 : 0.05)
  // Klingt von selbst aus, sobald keine Bewegung mehr gemeldet wird (Finger steht still)
  if (level > 0) scratchGain.gain.setTargetAtTime(0, now + 0.06, 0.04)
  scratchFilter.frequency.setTargetAtTime(1900 + Math.min(1, speed / 2) * 3200, now, 0.03)
}

/** Rollende Kugel, 0–1 (Tempo am Boden); 0 = still oder in der Luft */
export function rollSound(speed: number): void {
  if (!ctx || !rollGain || !rollSrc) return
  const now = ctx.currentTime
  const s = Math.min(1, speed)
  rollGain.gain.setTargetAtTime(enabled() ? s * s * 0.1 : 0, now, 0.04)
  rollSrc.playbackRate.setTargetAtTime(0.85 + s * 0.35, now, 0.08)
}

interface Tone {
  f: number
  t?: number
  d?: number
  type?: OscillatorType
  v?: number
  to?: number
  /** Anschlag in s */
  a?: number
}

function tones(list: Tone[]): void {
  if (!ctx || !master || !enabled()) return
  const t0 = ctx.currentTime + 0.01
  for (const n of list) {
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    const start = t0 + (n.t ?? 0)
    const dur = n.d ?? 0.18
    osc.type = n.type ?? 'triangle'
    osc.frequency.setValueAtTime(n.f, start)
    if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, start + dur)
    g.gain.setValueAtTime(0, start)
    g.gain.linearRampToValueAtTime(n.v ?? 0.22, start + (n.a ?? 0.008))
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur)
    osc.connect(g).connect(master)
    osc.start(start)
    osc.stop(start + dur + 0.03)
  }
}

function burst(duration: number, freq: number, volume: number, type: BiquadFilterType = 'lowpass'): void {
  if (!ctx || !master || !noise || !enabled()) return
  const src = ctx.createBufferSource()
  src.buffer = noise
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  const g = ctx.createGain()
  const t0 = ctx.currentTime
  g.gain.setValueAtTime(volume, t0)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration)
  src.connect(f).connect(g).connect(master)
  src.start(t0, Math.random())
  src.stop(t0 + duration + 0.02)
}

/** Eigenschwingungen [Hz, Abklingzeit s, Lautstärke]: Metall klingt hoch und kurz nach, Holz dumpf und trocken */
const MATERIALS = {
  /** Steg zwischen den Fächern, Metall */
  steg: { click: 3000, modes: [[2350, 0.06, 0.14], [3870, 0.045, 0.09], [5600, 0.03, 0.05]] },
  /** Raute am Hang, verchromt: heller, klingt länger */
  raute: { click: 3500, modes: [[3100, 0.09, 0.15], [4930, 0.07, 0.1], [7400, 0.05, 0.05]] },
  /** Holzwand der Bahn */
  wand: { click: 1500, modes: [[720, 0.035, 0.2], [1850, 0.02, 0.08]] },
  /** Aufkommen im Fach, Holzboden */
  landung: { click: 1800, modes: [[980, 0.04, 0.2], [2400, 0.025, 0.07], [420, 0.05, 0.12]] },
} satisfies Record<string, { click: number; modes: [number, number, number][] }>

const C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5, E6 = 1318.5, G6 = 1568

export const sfx = {
  /** Feld springt frei */
  pop: () => tones([{ f: 420, to: 880, d: 0.09, type: 'sine', v: 0.25 }]),
  /** zwei Gleiche liegen offen */
  ding: () => tones([{ f: C6, d: 0.35, type: 'sine', v: 0.2 }, { f: E6, t: 0.07, d: 0.4, type: 'sine', v: 0.16 }]),
  tick: () => tones([{ f: 1500, d: 0.03, type: 'square', v: 0.05 }]),
  thunk: () => {
    burst(0.12, 500, 0.5)
    tones([{ f: 150, to: 70, d: 0.14, type: 'sine', v: 0.4 }])
  },
  lever: () => {
    burst(0.2, 1400, 0.25)
    tones([{ f: 240, to: 110, d: 0.22, type: 'sawtooth', v: 0.09 }])
  },
  miss: () => tones([{ f: 330, to: 262, d: 0.22, type: 'triangle', v: 0.16 }]),
  small: () => tones([{ f: C5, d: 0.16 }, { f: E5, t: 0.13, d: 0.3 }]),
  win: () =>
    tones([
      { f: C5, d: 0.14 }, { f: E5, t: 0.11, d: 0.14 }, { f: G5, t: 0.22, d: 0.14 },
      { f: C6, t: 0.33, d: 0.5, v: 0.26 }, { f: E5, t: 0.33, d: 0.5, v: 0.12 },
    ]),
  jackpot: () => {
    const run = [C5, E5, G5, C6, E6, G6]
    tones([
      ...run.map((f, i) => ({ f, t: i * 0.085, d: 0.16, type: 'square' as const, v: 0.1 })),
      ...run.map((f, i) => ({ f: f * 2, t: 0.55 + i * 0.06, d: 0.12, type: 'sine' as const, v: 0.1 })),
      { f: C6, t: 0.95, d: 1.1, v: 0.24 }, { f: E6, t: 0.95, d: 1.1, v: 0.18 }, { f: G6, t: 0.95, d: 1.1, v: 0.14 },
    ])
  },
  /** trocken, kurz, fertig */
  niete: () => tones([{ f: 196, to: 185, d: 0.3, type: 'sawtooth', v: 0.1 }, { f: 147, to: 98, t: 0.3, d: 0.6, type: 'sawtooth', v: 0.1 }]),
  stamp: () => {
    burst(0.1, 900, 0.6)
    tones([{ f: 110, to: 55, d: 0.16, type: 'sine', v: 0.5 }])
  },
  /** Packung reißt auf */
  rip: () => {
    burst(0.3, 5200, 0.5)
    burst(0.12, 900, 0.35)
    tones([{ f: 320, to: 960, d: 0.2, type: 'sine', v: 0.08 }])
  },
  /** Harte Kunststoffkugel trifft etwas im Kessel; v 0–1. Jedes Material klingt immer gleich, nur die Stärke ändert sich */
  hit: (material: keyof typeof MATERIALS, v: number) => {
    const m = MATERIALS[material]
    const k = Math.pow(v, 0.7)
    const j = 1 + (Math.random() - 0.5) * 0.03
    burst(0.012, m.click, 0.5 * k, 'highpass')
    tones(m.modes.map(([f, d, a]) => ({ f: f * j, d, v: a * k, type: 'sine' as const, a: 0.001 })))
  },
  coin: () => tones([{ f: 1976, d: 0.06, type: 'square', v: 0.05 }, { f: 2637, t: 0.05, d: 0.25, type: 'square', v: 0.05 }]),
}

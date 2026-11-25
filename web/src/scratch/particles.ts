interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  rot: number
  vr: number
  size: number
  color: string
  life: number
  ttl: number
  gravity: number
  drag: number
  shape: 'flake' | 'paper' | 'coin'
  wobble: number
}

const MAX = 520
let canvas: HTMLCanvasElement | null = null
let ctx: CanvasRenderingContext2D | null = null
let particles: Particle[] = []
let raf = 0
let lastTime = 0
let dpr = 1
const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

function ensure(): void {
  if (canvas) return
  canvas = document.createElement('canvas')
  canvas.className = 'fx-layer'
  canvas.setAttribute('aria-hidden', 'true')
  document.body.appendChild(canvas)
  ctx = canvas.getContext('2d')
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas!.width = Math.round(innerWidth * dpr)
    canvas!.height = Math.round(innerHeight * dpr)
  }
  resize()
  addEventListener('resize', resize)
}

function add(p: Particle): void {
  if (particles.length >= MAX) particles.shift()
  particles.push(p)
}

function start(): void {
  if (raf) return
  lastTime = performance.now()
  raf = requestAnimationFrame(tick)
}

function tick(now: number): void {
  raf = 0
  if (!ctx || !canvas) return
  const dt = Math.min(0.034, (now - lastTime) / 1000)
  lastTime = now
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, innerWidth, innerHeight)

  const alive: Particle[] = []
  for (const p of particles) {
    p.life += dt
    if (p.life > p.ttl || p.y > innerHeight + 40) continue
    p.vy += p.gravity * dt
    p.vx *= 1 - p.drag * dt
    p.vy *= 1 - p.drag * dt
    p.x += p.vx * dt
    p.y += p.vy * dt
    p.rot += p.vr * dt
    alive.push(p)

    const fade = Math.min(1, (p.ttl - p.life) / 0.35)
    ctx.globalAlpha = fade
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(p.rot)
    if (p.shape === 'coin') {
      // Münze dreht sich um die Hochachse
      const squash = Math.abs(Math.cos(p.life * p.wobble))
      ctx.scale(Math.max(0.12, squash), 1)
      ctx.fillStyle = '#f6c41c'
      ctx.beginPath()
      ctx.arc(0, 0, p.size, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#fff3a6'
      ctx.beginPath()
      ctx.arc(-p.size * 0.2, -p.size * 0.2, p.size * 0.55, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#b9820c'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(0, 0, p.size, 0, Math.PI * 2)
      ctx.stroke()
    } else {
      // Papier flattert, Folienspäne kräuseln sich
      const flip = p.shape === 'paper' ? Math.cos(p.life * p.wobble) : 1
      ctx.scale(1, Math.max(0.15, Math.abs(flip)))
      ctx.fillStyle = p.color
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2)
    }
    ctx.restore()
  }
  ctx.globalAlpha = 1
  particles = alive
  if (particles.length) raf = requestAnimationFrame(tick)
  else ctx.clearRect(0, 0, innerWidth, innerHeight)
}

const rand = (a: number, b: number) => a + Math.random() * (b - a)

export const fx = {
  /** Folienspäne, die am Finger wegfliegen */
  flakes(x: number, y: number, count: number, colors: string[]): void {
    ensure()
    for (let i = 0; i < count; i++) {
      const a = rand(-Math.PI, 0) + rand(-0.5, 0.5)
      const v = rand(40, 190)
      add({
        x: x + rand(-8, 8), y: y + rand(-8, 8),
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30,
        rot: rand(0, 6.3), vr: rand(-9, 9), size: rand(3, 8),
        color: colors[(Math.random() * colors.length) | 0],
        life: 0, ttl: rand(0.5, 1), gravity: 900, drag: 1.4, shape: 'flake', wobble: 0,
      })
    }
    start()
  },

  /** kleiner Funkenkranz um einen Punkt (Feld springt frei) */
  burst(x: number, y: number, colors: string[], count = 14): void {
    ensure()
    for (let i = 0; i < (calm ? 4 : count); i++) {
      const a = rand(0, Math.PI * 2)
      const v = rand(120, 320)
      add({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        rot: rand(0, 6.3), vr: rand(-10, 10), size: rand(4, 9),
        color: colors[(Math.random() * colors.length) | 0],
        life: 0, ttl: rand(0.45, 0.8), gravity: 500, drag: 2.6, shape: 'flake', wobble: 0,
      })
    }
    start()
  },

  /** Konfetti von beiden unteren Ecken */
  confetti(colors: string[], amount = 140): void {
    ensure()
    const n = calm ? Math.min(24, amount) : amount
    for (let i = 0; i < n; i++) {
      const left = i % 2 === 0
      const a = left ? rand(-1.35, -0.75) : rand(-2.4, -1.8)
      const v = rand(650, 1250)
      add({
        x: left ? -10 : innerWidth + 10, y: innerHeight * rand(0.6, 0.85),
        vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        rot: rand(0, 6.3), vr: rand(-8, 8), size: rand(8, 15),
        color: colors[(Math.random() * colors.length) | 0],
        life: -rand(0, 0.25), ttl: rand(2.2, 3.4), gravity: 950, drag: 1.5, shape: 'paper', wobble: rand(6, 14),
      })
    }
    start()
  },

  /** Münzregen von oben */
  coins(count = 36): void {
    ensure()
    for (let i = 0; i < (calm ? 8 : count); i++) {
      add({
        x: rand(0, innerWidth), y: rand(-innerHeight * 0.7, -20),
        vx: rand(-40, 40), vy: rand(120, 380),
        rot: rand(-0.3, 0.3), vr: rand(-1, 1), size: rand(9, 15),
        color: '', life: 0, ttl: 4.5, gravity: 620, drag: 0.15, shape: 'coin', wobble: rand(5, 11),
      })
    }
    start()
  },

  clear(): void {
    particles = []
  },
}

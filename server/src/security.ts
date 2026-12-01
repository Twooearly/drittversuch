import { BlockList, isIPv6 } from 'node:net'

/** Zähler je Schlüssel in einem festen Zeitfenster, nur im Arbeitsspeicher */
export class Throttle {
  private entries = new Map<string, { count: number; until: number }>()
  private max: number
  private windowMs: number
  private maxKeys: number

  constructor(max: number, windowMs: number, maxKeys = 20_000) {
    this.max = max
    this.windowMs = windowMs
    this.maxKeys = maxKeys
  }

  blocked(key: string, now = Date.now()): boolean {
    const entry = this.entries.get(key)
    return !!entry && entry.until > now && entry.count >= this.max
  }

  /** Zählt einen Versuch; false = Grenze erreicht, nicht gezählt */
  take(key: string, now = Date.now()): boolean {
    if (this.blocked(key, now)) return false
    const entry = this.entries.get(key)
    if (entry && entry.until > now) entry.count++
    else {
      this.entries.delete(key)
      if (this.entries.size >= this.maxKeys) this.prune(now)
      this.entries.set(key, { count: 1, until: now + this.windowMs })
    }
    return true
  }

  /** Nimmt einen gezählten Versuch zurück */
  refund(key: string): void {
    const entry = this.entries.get(key)
    if (entry && --entry.count <= 0) this.entries.delete(key)
  }

  private prune(now: number): void {
    for (const [key, entry] of this.entries) if (entry.until <= now) this.entries.delete(key)
    // Immer noch voll: die ältesten weichen, damit der Speicher begrenzt bleibt
    for (const key of this.entries.keys()) {
      if (this.entries.size < this.maxKeys) break
      this.entries.delete(key)
    }
  }
}

/** Bei IPv6 zählt das /64: darin hat ein Anschluss beliebig viele Adressen */
export function ipKey(ip: string): string {
  if (!isIPv6(ip)) return ip
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  if (mapped) return mapped[1]
  const [head, tail] = ip.split('%')[0].split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
  return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':')
}

const LOCAL = new BlockList()
LOCAL.addSubnet('127.0.0.0', 8)
LOCAL.addSubnet('10.0.0.0', 8)
LOCAL.addSubnet('172.16.0.0', 12)
LOCAL.addSubnet('192.168.0.0', 16)
LOCAL.addAddress('::1', 'ipv6')
LOCAL.addSubnet('fc00::', 7, 'ipv6')

/**
 * Wem X-Forwarded-For geglaubt wird: der direkte Nachbar muss lokal sein (Reverse Proxy, Docker), danach zählen von rechts genau
 * so viele Einträge, wie Proxys davor stehen. Alles weiter links kann der Client frei erfinden. (Eine bloße Zahl lehnt Fastify ab.)
 */
export function trustHops(hops: number): (address: string, hop: number) => boolean {
  return (address, hop) => {
    if (hop >= hops) return false
    if (hop > 0) return true
    const ip = address.replace(/^::ffff:/i, '')
    return LOCAL.check(ip, isIPv6(ip) ? 'ipv6' : 'ipv4')
  }
}

/** Fürs Protokoll: ohne Query, ohne Ablage-IDs (die ID ist zusammen mit dem Code die Zugangsberechtigung) */
export function maskUrl(url: string): string {
  return maskIds(url.split(/[?#]/)[0].replace(/(\/vault\/).*/i, '$1…'))
}

export function maskIds(text: string): string {
  return text.replace(/(?:[0-9a-f]|%[0-9a-f]{2}){32,}/gi, '…')
}

/** Nur echte Push-Dienste: sonst ließe sich der Server dazu bringen, beliebige (auch interne) Adressen anzusprechen */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|android\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)+notify\.windows\.com)$/

export function isPushEndpoint(endpoint: string): boolean {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return false
  }
  return url.protocol === 'https:' && !url.port && !url.username && !url.password && PUSH_HOSTS.test(url.hostname)
}

export const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy': [
    "default-src 'self'",
    // SVG-Masken und Muster stecken als data:-URL in CSS und Stilen
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), geolocation=(), microphone=(), payment=(), usb=()',
}

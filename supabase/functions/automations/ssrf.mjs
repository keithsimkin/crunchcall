const BLOCKED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata',
  'metadata.google.internal',
  'metadata.google.com',
  'metadata.internal',
  'instance-data',
  'instance-data.ec2.internal',
  'kubernetes.default',
  'kubernetes.default.svc',
])

const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.localdomain', '.arpa']

const V4_BLOCKS = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
]

function normalizeHost(hostname) {
  let host = String(hostname || '').trim().toLowerCase()
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1)
  if (host.endsWith('.')) host = host.slice(0, -1)
  const zone = host.indexOf('%')
  if (zone >= 0) host = host.slice(0, zone)
  return host
}

function ipv4ToInt(host) {
  const parts = host.split('.')
  if (parts.length !== 4) return null
  let value = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    if (part.length > 1 && part.startsWith('0')) return null
    const octet = Number(part)
    if (octet > 255) return null
    value = ((value << 8) | octet) >>> 0
  }
  return value
}

function inCidr(value, base, bits) {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
  return (value & mask) === (base & mask)
}

export function isBlockedIpv4(host) {
  const value = ipv4ToInt(host)
  if (value == null) return false
  return V4_BLOCKS.some(([base, bits]) => inCidr(value, ipv4ToInt(base), bits))
}

function blockedMappedV4(tail) {
  if (tail.includes('.')) return isBlockedAddress(tail)
  const parts = tail.split(':')
  if (parts.length !== 2) return true
  const hi = Number.parseInt(parts[0], 16)
  const lo = Number.parseInt(parts[1], 16)
  if (!Number.isFinite(hi) || !Number.isFinite(lo) || hi < 0 || lo < 0 || hi > 0xffff || lo > 0xffff) return true
  const dotted = [(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255].join('.')
  return isBlockedAddress(dotted)
}

export function isBlockedIpv6(host) {
  const value = normalizeHost(host)
  if (!value.includes(':')) return false
  if (value === '::' || value === '::1') return true
  if (/^fe[89ab]/i.test(value)) return true
  if (/^f[cd]/i.test(value)) return true
  if (/^ff/i.test(value)) return true
  if (value.startsWith('2001:db8:') || value === '2001:db8::') return true
  if (value.startsWith('::ffff:')) return blockedMappedV4(value.slice('::ffff:'.length))
  return false
}

export function isBlockedAddress(address) {
  const host = normalizeHost(address)
  if (!host) return true
  if (host.includes(':')) return isBlockedIpv6(host)
  if (isBlockedIpv4(host)) return true
  return false
}

export function isIpLiteral(hostname) {
  const host = normalizeHost(hostname)
  if (!host) return false
  if (host.includes(':')) return true
  if (/^\d+(\.\d+){0,3}$/.test(host)) return true
  if (/^0x[0-9a-f]+$/i.test(host)) return true
  return false
}

function blockedHostname(host) {
  if (!host || host.length > 253) return true
  if (BLOCKED_HOSTS.has(host)) return true
  if (BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true
  if (isIpLiteral(host)) {
    if (/^0x/i.test(host)) return true
    if (host.includes(':')) return isBlockedIpv6(host)
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return true
    if (host.split('.').some((part) => part.length > 1 && part.startsWith('0'))) return true
    return isBlockedIpv4(host)
  }
  if (!/^[a-z0-9.-]+$/.test(host)) return true
  if (host.startsWith('.') || host.endsWith('.') || host.includes('..')) return true
  return false
}

export function inspectWebhookUrl(raw) {
  let parsed
  try {
    parsed = new URL(String(raw || '').trim())
  } catch {
    return { ok: false, reason: 'invalid_url' }
  }
  if (parsed.protocol !== 'https:') return { ok: false, reason: 'invalid_url' }
  if (parsed.username || parsed.password) return { ok: false, reason: 'invalid_url' }
  if (parsed.port && parsed.port !== '443') return { ok: false, reason: 'invalid_url' }
  const hostname = normalizeHost(parsed.hostname)
  if (blockedHostname(hostname)) return { ok: false, reason: 'ssrf' }
  return { ok: true, url: parsed.toString(), hostname }
}

export async function assertWebhookDestination(raw, resolveHost) {
  const inspected = inspectWebhookUrl(raw)
  if (!inspected.ok) return inspected
  if (isIpLiteral(inspected.hostname)) {
    if (isBlockedAddress(inspected.hostname)) return { ok: false, reason: 'ssrf' }
    return inspected
  }
  if (typeof resolveHost !== 'function') return inspected
  let addresses
  try {
    addresses = await resolveHost(inspected.hostname)
  } catch {
    return { ok: false, reason: 'ssrf_unresolved' }
  }
  if (!Array.isArray(addresses) || addresses.length === 0) return { ok: false, reason: 'ssrf_unresolved' }
  for (const address of addresses) {
    if (typeof address !== 'string' || isBlockedAddress(address.trim())) return { ok: false, reason: 'ssrf' }
  }
  return inspected
}

export async function resolvePublicHost(hostname) {
  const deno = globalThis.Deno
  if (deno && typeof deno.resolveDns === 'function') {
    const v4 = await deno.resolveDns(hostname, 'A').catch(() => [])
    const v6 = await deno.resolveDns(hostname, 'AAAA').catch(() => [])
    return [...v4, ...v6]
  }
  const dns = await import('node:dns/promises')
  const records = await dns.lookup(hostname, { all: true, verbatim: true })
  return records.map((row) => row.address)
}

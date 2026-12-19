const PREFIX = 'enc:v1'

function bytesToB64url(bytes) {
  let bin = ''
  for (const byte of bytes) bin += String.fromCharCode(byte)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function b64urlToBytes(value) {
  const pad = value.length % 4 === 0 ? '' : '='.repeat(4 - (value.length % 4))
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/') + pad
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
  return out
}

export function tokenKey(env) {
  const dedicated = env && env.AUTOMATIONS_TOKEN_KEY
  if (typeof dedicated === 'string' && dedicated.trim()) return dedicated.trim()
  const service = env && env.SUPABASE_SERVICE_ROLE_KEY
  if (typeof service === 'string' && service.trim()) return `automations:${service.trim()}`
  return ''
}

async function aesKey(secret) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

async function hmacKey(secret) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))
  return crypto.subtle.importKey('raw', digest, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
}

function safeEqual(left, right) {
  const a = String(left || '')
  const b = String(right || '')
  const length = Math.max(a.length, b.length)
  let diff = a.length === b.length ? 0 : 1
  for (let i = 0; i < length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

export async function encryptSecret(plain, secret) {
  const key = await aesKey(secret)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(String(plain)))
  return `${PREFIX}:${bytesToB64url(iv)}:${bytesToB64url(new Uint8Array(cipher))}`
}

export async function decryptSecret(stored, secret) {
  const parts = String(stored || '').split(':')
  if (parts.length !== 4 || `${parts[0]}:${parts[1]}` !== PREFIX) throw new Error('format')
  const key = await aesKey(secret)
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64urlToBytes(parts[2]) },
    key,
    b64urlToBytes(parts[3]),
  )
  return new TextDecoder().decode(plain)
}

export async function openCredentials(stored, env) {
  const raw = typeof stored === 'string' ? stored.trim() : ''
  if (!raw) return ''
  if (!raw.startsWith(`${PREFIX}:`)) return raw
  const secret = tokenKey(env)
  if (!secret) return ''
  try {
    return await decryptSecret(raw, secret)
  } catch {
    return ''
  }
}

export function parseAccessToken(plain) {
  const text = String(plain || '').trim()
  if (!text) return ''
  if (text.startsWith('{')) {
    try {
      const value = JSON.parse(text)
      const token = value && (value.access_token || value.accessToken || value.token || value.bot_token)
      return typeof token === 'string' ? token.trim() : ''
    } catch {
      return ''
    }
  }
  if (text.startsWith('https://') || text.startsWith('http://')) return ''
  return text
}

export function parseCredentialRecord(plain) {
  const text = String(plain || '').trim()
  if (!text.startsWith('{')) return {}
  try {
    const value = JSON.parse(text)
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

export async function signState(payload, secret) {
  const body = bytesToB64url(new TextEncoder().encode(JSON.stringify(payload)))
  const key = await hmacKey(secret)
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))
  return `${body}.${bytesToB64url(new Uint8Array(mac))}`
}

export async function readState(state, secret) {
  const text = String(state || '')
  const dot = text.lastIndexOf('.')
  if (dot <= 0) return null
  const body = text.slice(0, dot)
  const mac = text.slice(dot + 1)
  const key = await hmacKey(secret)
  const expected = bytesToB64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))))
  if (!safeEqual(expected, mac)) return null
  try {
    const json = JSON.parse(new TextDecoder().decode(b64urlToBytes(body)))
    if (!json || typeof json !== 'object') return null
    if (typeof json.exp !== 'number' || json.exp < Date.now()) return null
    if (typeof json.uid !== 'string' || !json.uid) return null
    if (typeof json.provider !== 'string') return null
    return json
  } catch {
    return null
  }
}

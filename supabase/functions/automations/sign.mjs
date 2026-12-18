export function createSigningSecret(bytes = 24) {
  const raw = new Uint8Array(bytes)
  crypto.getRandomValues(raw)
  const hex = [...raw].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `whsec_${hex}`
}

export function readSigningSecret(integration, options, deps) {
  const fromOptions = options && typeof options.signingSecret === 'string' ? options.signingSecret.trim() : ''
  if (fromOptions) return fromOptions
  const config = integration && integration.config && typeof integration.config === 'object' ? integration.config : {}
  if (typeof config.signingSecret === 'string' && config.signingSecret.trim()) return config.signingSecret.trim()
  const plain = deps && typeof deps.credentialPlain === 'string' ? deps.credentialPlain.trim() : ''
  if (plain.startsWith('{')) {
    try {
      const value = JSON.parse(plain)
      if (value && typeof value.signingSecret === 'string' && value.signingSecret.trim()) return value.signingSecret.trim()
    } catch {
      return ''
    }
  }
  return ''
}

export async function signatureHeader(secret, body, now = Date.now()) {
  const timestamp = Math.floor(now / 1000)
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${body}`))
  const hex = [...new Uint8Array(mac)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `t=${timestamp},v1=${hex}`
}

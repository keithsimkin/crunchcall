import crypto from 'node:crypto'

const SESSION_TTL_SEC = 60 * 60 * 8
const CODE_TTL_SEC = 10 * 60

/** @param {Record<string, string | undefined>} env */
export function signingKey(env) {
  if (env && env.MCP_HOSTED_SIGNING_SECRET) return env.MCP_HOSTED_SIGNING_SECRET
  if (env && env.SUPABASE_SERVICE_ROLE_KEY) return env.SUPABASE_SERVICE_ROLE_KEY
  return ''
}

/** @param {Buffer | string} value */
function base64url(value) {
  const buf = Buffer.isBuffer(value) ? value : Buffer.from(value)
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

/** @param {string} value */
function fromBase64url(value) {
  const pad = value.length % 4 === 0 ? '' : '='.repeat(4 - (value.length % 4))
  return Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64')
}

/** @param {string} key @param {string} body */
function sign(key, body) {
  return base64url(crypto.createHmac('sha256', key).update(body).digest())
}

/** @param {string} left @param {string} right */
function safeEqual(left, right) {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

/**
 * @param {string} key
 * @param {string} token
 * @param {string} prefix
 */
function readToken(key, token, prefix) {
  if (!key || typeof token !== 'string' || !token.startsWith(`${prefix}.`)) return null
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== prefix) return null
  const body = parts[1]
  const expected = sign(key, body)
  if (!safeEqual(parts[2], expected)) return null
  try {
    const payload = JSON.parse(fromBase64url(body).toString('utf8'))
    if (!payload || typeof payload !== 'object') return null
    if (typeof payload.exp !== 'number' || payload.exp * 1000 < Date.now()) return null
    if (typeof payload.sub !== 'string' || !payload.sub) return null
    return payload
  } catch {
    return null
  }
}

/** @param {string} key @param {Record<string, unknown>} payload */
function issue(key, prefix, payload) {
  const body = base64url(JSON.stringify(payload))
  return `${prefix}.${body}.${sign(key, body)}`
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ sub: string, email?: string }} user
 */
export function issueSession(env, user) {
  const key = signingKey(env)
  if (!key) return null
  const expiresIn = SESSION_TTL_SEC
  const exp = Math.floor(Date.now() / 1000) + expiresIn
  const token = issue(key, 'amcp', {
    sub: user.sub,
    email: user.email || '',
    exp,
    aud: 'annotated-mcp',
  })
  return {
    token,
    token_type: 'Bearer',
    expires_in: expiresIn,
    expiresAt: new Date(exp * 1000).toISOString(),
  }
}

/** @param {Record<string, string | undefined>} env @param {string} token */
export function verifySession(env, token) {
  const payload = readToken(signingKey(env), token, 'amcp')
  if (!payload || payload.aud !== 'annotated-mcp') return null
  return { sub: payload.sub, email: typeof payload.email === 'string' ? payload.email : '' }
}

/** @param {string} verifier */
export function codeChallengeS256(verifier) {
  return base64url(crypto.createHash('sha256').update(verifier).digest())
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ sub: string, email?: string, redirectUri: string, clientId: string, challenge?: string, method?: string }} input
 */
export function issueAuthCode(env, input) {
  const key = signingKey(env)
  if (!key) return null
  const exp = Math.floor(Date.now() / 1000) + CODE_TTL_SEC
  return issue(key, 'amc', {
    sub: input.sub,
    email: input.email || '',
    exp,
    aud: 'annotated-mcp-code',
    redirect_uri: input.redirectUri,
    client_id: input.clientId,
    challenge: input.challenge || '',
    method: input.method || '',
  })
}

/** @param {Record<string, string | undefined>} env @param {string} code */
export function verifyAuthCode(env, code) {
  const payload = readToken(signingKey(env), code, 'amc')
  if (!payload || payload.aud !== 'annotated-mcp-code') return null
  return payload
}

/** @param {string} value */
export function allowedRedirect(value) {
  if (typeof value !== 'string' || value.length > 2000) return false
  try {
    const url = new URL(value)
    if (url.protocol === 'https:') return true
    if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) return true
    return false
  } catch {
    return false
  }
}

/** @param {string} value */
function esc(value) {
  return String(value).replace(/[&<>"']/g, (char) => {
    if (char === '&') return '&amp;'
    if (char === '<') return '&lt;'
    if (char === '>') return '&gt;'
    if (char === '"') return '&quot;'
    return '&#39;'
  })
}

/**
 * @param {{ clientId: string, redirectUri: string, state: string, challenge: string, method: string, error?: string }} fields
 */
export function authorizePage(fields) {
  const error = fields.error ? `<p class="err">${esc(fields.error)}</p>` : ''
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Connect annotated</title>
  <style>
    body { margin: 0; font: 16px/1.45 Georgia, "Iowan Old Style", serif; background: #f6f4ee; color: #1c2816; }
    main { max-width: 32rem; margin: 8vh auto; padding: 28px 22px; background: #fff; border-radius: 18px; box-shadow: 0 16px 40px rgba(28,40,22,.08); }
    h1 { font-size: 1.7rem; margin: 0 0 8px; }
    p { color: #4d5647; }
    label { display: block; margin: 16px 0 6px; font: 700 12px/1.2 ui-sans-serif, sans-serif; letter-spacing: .04em; text-transform: uppercase; }
    textarea { width: 100%; min-height: 7rem; box-sizing: border-box; border: 1px solid #d9dece; border-radius: 12px; padding: 12px; font: 13px/1.4 ui-monospace, Consolas, monospace; }
    button { margin-top: 14px; border: 0; border-radius: 12px; padding: 10px 14px; background: #dce8c8; font: 650 14px/1 ui-sans-serif, sans-serif; cursor: pointer; }
    .err { color: #8c2f2f; }
  </style>
</head>
<body>
  <main>
    <h1>Connect Claude or ChatGPT</h1>
    <p>Paste the access token from annotated.click/account. annotated will hand this app a short-lived code for your cloud meetings. The local MCP server on your PC is unchanged.</p>
    ${error}
    <form method="post">
      <input type="hidden" name="client_id" value="${esc(fields.clientId)}" />
      <input type="hidden" name="redirect_uri" value="${esc(fields.redirectUri)}" />
      <input type="hidden" name="state" value="${esc(fields.state)}" />
      <input type="hidden" name="code_challenge" value="${esc(fields.challenge)}" />
      <input type="hidden" name="code_challenge_method" value="${esc(fields.method || 'S256')}" />
      <label for="access_token">Account access token</label>
      <textarea id="access_token" name="access_token" required spellcheck="false"></textarea>
      <button type="submit">Allow access</button>
    </form>
  </main>
</body>
</html>`
}

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      ...extra,
    },
  })
}

function html(markup, status = 200) {
  return new Response(markup, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/** @param {Request} request */
async function readParams(request) {
  const type = (request.headers.get('content-type') || '').toLowerCase()
  if (type.includes('application/json')) {
    try {
      const value = await request.json()
      return value && typeof value === 'object' ? value : {}
    } catch {
      return null
    }
  }
  const text = await request.text()
  if (!text) return {}
  return Object.fromEntries(new URLSearchParams(text).entries())
}

/** @param {Request} request */
function wantsJson(request) {
  const accept = request.headers.get('accept') || ''
  const type = request.headers.get('content-type') || ''
  return accept.includes('application/json') || type.includes('application/json')
}

/** @param {string} value */
function cleanId(value) {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 200) return ''
  if (!/^[A-Za-z0-9._:-]+$/.test(trimmed)) return ''
  return trimmed
}

/**
 * OAuth and signed-session routes. Returns null when `path` is not one of them.
 * @param {Request} request
 * @param {Record<string, string | undefined>} env
 * @param {string} path
 * @param {{ issuer: string, resolveUser: (token: string) => Promise<{ id: string, email?: string } | null> }} deps
 */
export async function handleOAuthRequest(request, env, path, deps) {
  if (path.endsWith('/.well-known/oauth-protected-resource') && request.method === 'GET') {
    const resource = deps.issuer
    return json({
      resource,
      authorization_servers: [resource],
      bearer_methods_supported: ['header'],
      scopes_supported: ['meetings:read'],
    })
  }

  if (path.endsWith('/.well-known/oauth-authorization-server') && request.method === 'GET') {
    const resource = deps.issuer
    return json({
      issuer: resource,
      authorization_endpoint: `${resource}/oauth/authorize`,
      token_endpoint: `${resource}/oauth/token`,
      registration_endpoint: `${resource}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'urn:annotated:supabase-session'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
    })
  }

  if (path === '/mcp-hosted/oauth/register' && request.method === 'POST') {
    const body = await readParams(request)
    if (!body) return json({ ok: false, reason: 'invalid_json' }, 400)
    const name = typeof body.client_name === 'string' && body.client_name.trim() ? body.client_name.trim().slice(0, 80) : 'annotated-mcp'
    const clientId = `annotated-${crypto.createHash('sha256').update(name).digest('hex').slice(0, 16)}`
    return json({ client_id: clientId, client_name: name, token_endpoint_auth_method: 'none', grant_types: ['authorization_code'] }, 201)
  }

  if (path === '/mcp-hosted/session' && request.method === 'POST') {
    if (!signingKey(env)) return json({ ok: false, reason: 'unconfigured' }, 503)
    const header = request.headers.get('authorization') || ''
    const match = /^Bearer\s+(\S+)/i.exec(header)
    const token = match ? match[1] : ''
    const user = token ? await deps.resolveUser(token) : null
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    const session = issueSession(env, { sub: user.id, email: user.email })
    if (!session) return json({ ok: false, reason: 'unconfigured' }, 503)
    return json({ ok: true, ...session })
  }

  if (path === '/mcp-hosted/oauth/authorize' && (request.method === 'GET' || request.method === 'POST')) {
    const url = new URL(request.url)
    const posted = request.method === 'POST' ? await readParams(request) : {}
    if (posted === null) return json({ ok: false, reason: 'invalid_json' }, 400)
    const clientId = cleanId(posted.client_id || url.searchParams.get('client_id') || '')
    const redirectUri = String(posted.redirect_uri || url.searchParams.get('redirect_uri') || '')
    const state = String(posted.state || url.searchParams.get('state') || '').slice(0, 500)
    const challenge = String(posted.code_challenge || url.searchParams.get('code_challenge') || '')
    const method = String(posted.code_challenge_method || url.searchParams.get('code_challenge_method') || 'S256')
    const fields = { clientId, redirectUri, state, challenge, method }
    if (!clientId || !allowedRedirect(redirectUri) || !state) {
      if (!wantsJson(request) && request.method === 'GET') return html(authorizePage({ ...fields, error: 'Missing client, redirect, or state.' }))
      return json({ ok: false, reason: 'invalid_request' }, 400)
    }
    const header = request.headers.get('authorization') || ''
    const bearerMatch = /^Bearer\s+(\S+)/i.exec(header)
    const accessToken = String(posted.access_token || url.searchParams.get('access_token') || (bearerMatch ? bearerMatch[1] : ''))
    if (!accessToken) {
      if (wantsJson(request)) return json({ ok: false, reason: 'auth' }, 401)
      return html(authorizePage(fields))
    }
    if (!signingKey(env)) return json({ ok: false, reason: 'unconfigured' }, 503)
    const user = await deps.resolveUser(accessToken)
    if (!user) {
      if (wantsJson(request)) return json({ ok: false, reason: 'auth' }, 401)
      return html(authorizePage({ ...fields, error: 'That access token was not accepted. Copy a fresh one from annotated.click/account.' }))
    }
    const code = issueAuthCode(env, {
      sub: user.id,
      email: user.email,
      redirectUri,
      clientId,
      challenge,
      method: method === 'S256' ? 'S256' : '',
    })
    if (!code) return json({ ok: false, reason: 'unconfigured' }, 503)
    if (wantsJson(request)) return json({ ok: true, code, state })
    const next = new URL(redirectUri)
    next.searchParams.set('code', code)
    next.searchParams.set('state', state)
    return Response.redirect(next, 302)
  }

  if (path === '/mcp-hosted/oauth/token' && request.method === 'POST') {
    if (!signingKey(env)) return json({ ok: false, reason: 'unconfigured' }, 503)
    const body = await readParams(request)
    if (!body) return json({ ok: false, reason: 'invalid_json' }, 400)
    const grant = typeof body.grant_type === 'string' ? body.grant_type : ''
    if (grant === 'urn:annotated:supabase-session') {
      const supabaseToken = typeof body.supabase_access_token === 'string' ? body.supabase_access_token : ''
      const user = supabaseToken ? await deps.resolveUser(supabaseToken) : null
      if (!user) return json({ error: 'invalid_grant' }, 400)
      const session = issueSession(env, { sub: user.id, email: user.email })
      if (!session) return json({ ok: false, reason: 'unconfigured' }, 503)
      return json({ access_token: session.token, token_type: 'Bearer', expires_in: session.expires_in })
    }
    if (grant !== 'authorization_code') return json({ error: 'unsupported_grant_type' }, 400)
    const code = verifyAuthCode(env, typeof body.code === 'string' ? body.code : '')
    if (!code) return json({ error: 'invalid_grant' }, 400)
    const redirectUri = typeof body.redirect_uri === 'string' ? body.redirect_uri : ''
    const clientId = typeof body.client_id === 'string' ? body.client_id : ''
    if (redirectUri !== code.redirect_uri || clientId !== code.client_id) return json({ error: 'invalid_grant' }, 400)
    if (code.challenge) {
      const verifier = typeof body.code_verifier === 'string' ? body.code_verifier : ''
      if (codeChallengeS256(verifier) !== code.challenge) return json({ error: 'invalid_grant' }, 400)
    }
    const session = issueSession(env, { sub: code.sub, email: typeof code.email === 'string' ? code.email : '' })
    if (!session) return json({ ok: false, reason: 'unconfigured' }, 503)
    return json({ access_token: session.token, token_type: 'Bearer', expires_in: session.expires_in })
  }

  return null
}

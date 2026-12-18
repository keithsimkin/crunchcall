/**
 * Supabase magic-link sign-in for the desktop app.
 * Sessions are stored in the main process; on Windows, Electron safeStorage
 * encrypts the file with DPAPI when available.
 */

const fs = require('fs')
const http = require('http')

const SIGN_IN_MS = 5 * 60 * 1000

function supabaseConfig(env = process.env) {
  const url = String(env.VITE_SUPABASE_URL || env.SUPABASE_URL || '')
    .trim()
    .replace(/\/$/, '')
  const anonKey = String(env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || '').trim()
  return { url, anonKey, ready: Boolean(url && anonKey) }
}

function jwtEmail(accessToken) {
  const part = String(accessToken || '').split('.')[1]
  if (!part) return ''
  try {
    const padded = part.replace(/-/g, '+').replace(/_/g, '/')
    const json = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'))
    return typeof json.email === 'string' ? json.email : ''
  } catch {
    return ''
  }
}

function listenLoopback() {
  return new Promise((resolve, reject) => {
    const server = http.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve({
        server,
        port: address.port,
        close: () => {
          if (server.listening) server.close()
        },
      })
    })
  })
}

function callbackPage(res) {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(`<!doctype html><meta charset="utf-8"><title>annotated</title>
<body style="font-family:system-ui,sans-serif;padding:48px">
<h1>Signing you in…</h1>
<p id="msg">Keep this window open for a moment.</p>
<script>
(function () {
  var query = new URLSearchParams(location.search)
  var hash = new URLSearchParams((location.hash || '').replace(/^#/, ''))
  function pick(name) { return hash.get(name) || query.get(name) || '' }
  var payload = {
    access_token: pick('access_token'),
    refresh_token: pick('refresh_token'),
    expires_in: pick('expires_in'),
    token_hash: pick('token_hash'),
    type: pick('type') || 'magiclink',
    error: pick('error') || pick('error_description') || ''
  }
  fetch('/finish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  }).then(function (r) { return r.json() }).then(function (body) {
    var el = document.getElementById('msg')
    if (body && body.ok) {
      el.textContent = 'You are signed in. You can close this window and return to annotated.'
    } else {
      el.textContent = (body && body.error) || 'Sign-in did not finish. Close this window and try again from the app.'
    }
  }).catch(function () {
    document.getElementById('msg').textContent = 'Sign-in did not finish. Close this window and try again.'
  })
})()
</script>
</body>`)
}

async function exchangeTokenHash(fetchImpl, config, tokenHash, type) {
  if (!config.ready || !tokenHash) return null
  const response = await fetchImpl(`${config.url}/auth/v1/verify`, {
    method: 'POST',
    headers: {
      apikey: config.anonKey,
      Authorization: `Bearer ${config.anonKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ type: type || 'magiclink', token_hash: tokenHash }),
  })
  if (!response.ok) return null
  const body = await response.json().catch(() => null)
  if (!body || typeof body.access_token !== 'string') return null
  const expiresIn = Number(body.expires_in || 3600)
  return {
    access_token: body.access_token,
    refresh_token: typeof body.refresh_token === 'string' ? body.refresh_token : '',
    expires_at: Math.floor(Date.now() / 1000) + (Number.isFinite(expiresIn) ? expiresIn : 3600),
    email: jwtEmail(body.access_token),
  }
}

function waitForSession(server, onCancel, exchange) {
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => finish(new Error('timeout')), SIGN_IN_MS)

    function finish(error, session) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error) reject(error)
      else resolve(session)
    }

    onCancel(() => finish(new Error('cancelled')))

    server.on('request', (req, res) => {
      let url
      try {
        url = new URL(req.url || '/', 'http://127.0.0.1')
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Bad request')
        return
      }
      if (url.pathname === '/favicon.ico') {
        res.writeHead(204)
        res.end()
        return
      }
      if (url.pathname === '/callback' && req.method === 'GET') {
        callbackPage(res)
        return
      }
      if (url.pathname === '/finish' && req.method === 'POST') {
        let body = ''
        req.on('data', (chunk) => {
          body += chunk
          if (body.length > 64_000) req.destroy()
        })
        req.on('end', () => {
          let parsed
          try {
            parsed = JSON.parse(body || '{}')
          } catch {
            parsed = {}
          }
          void (async () => {
            if (parsed.error) {
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify({ ok: false, error: String(parsed.error) }))
              finish(new Error('denied'))
              return
            }
            const tokenHash = String(parsed.token_hash || '').trim()
            if (tokenHash) {
              const exchanged = await exchange(tokenHash, String(parsed.type || 'magiclink'))
              if (!exchanged) {
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
                res.end(JSON.stringify({ ok: false, error: 'That sign-in link is invalid or already used.' }))
                finish(new Error('denied'))
                return
              }
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify({ ok: true }))
              finish(null, exchanged)
              return
            }
            const access = String(parsed.access_token || '').trim()
            if (!access) {
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify({ ok: false, error: 'Missing access token.' }))
              finish(new Error('missing'))
              return
            }
            const expiresIn = Number(parsed.expires_in || 3600)
            const session = {
              access_token: access,
              refresh_token: String(parsed.refresh_token || ''),
              expires_at: Math.floor(Date.now() / 1000) + (Number.isFinite(expiresIn) ? expiresIn : 3600),
              email: jwtEmail(access),
            }
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ ok: true }))
            finish(null, session)
          })()
        })
        return
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Not found')
    })
  })
}

function createSiteAuth(options) {
  const fetchImpl = options.fetch || globalThis.fetch
  const file = options.file
  const encrypt = options.encrypt
  const decrypt = options.decrypt
  const config = supabaseConfig(options.env)
  let pending = null

  function readRaw() {
    try {
      if (!fs.existsSync(file)) return null
      const raw = fs.readFileSync(file, 'utf8')
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object') return null
      if (parsed.encrypted && typeof parsed.payload === 'string' && decrypt) {
        try {
          const text = decrypt(parsed.payload)
          return JSON.parse(text)
        } catch {
          return null
        }
      }
      return parsed.session && typeof parsed.session === 'object' ? parsed.session : parsed
    } catch {
      return null
    }
  }

  function writeRaw(session) {
    const text = JSON.stringify(session)
    if (encrypt) {
      const encoded = encrypt(text)
      if (encoded) {
        fs.writeFileSync(file, JSON.stringify({ encrypted: true, payload: encoded }), 'utf8')
        return
      }
    }
    fs.writeFileSync(file, JSON.stringify({ session }), 'utf8')
  }

  function clearRaw() {
    try {
      if (fs.existsSync(file)) fs.unlinkSync(file)
    } catch {
      /* ignore */
    }
  }

  function storageKind() {
    if (!encrypt) return 'local'
    const probe = encrypt('annotated-site-auth-probe')
    return probe ? 'encrypted' : 'local'
  }

  function status() {
    const session = readRaw()
    const email = session ? session.email || jwtEmail(session.access_token) : ''
    return {
      ready: config.ready,
      signedIn: Boolean(session && session.access_token),
      email: email || null,
      storage: storageKind(),
    }
  }

  async function refreshSession(session) {
    if (!config.ready || !session.refresh_token) return null
    const response = await fetchImpl(`${config.url}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${config.anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    })
    if (!response.ok) return null
    const body = await response.json().catch(() => null)
    if (!body || typeof body.access_token !== 'string') return null
    const next = {
      access_token: body.access_token,
      refresh_token: typeof body.refresh_token === 'string' ? body.refresh_token : session.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + Number(body.expires_in || 3600),
      email: jwtEmail(body.access_token) || session.email || '',
    }
    writeRaw(next)
    return next
  }

  async function accessToken() {
    let session = readRaw()
    if (!session || !session.access_token) return { ok: false, error: 'not_signed_in' }
    if (typeof session.expires_at === 'number' && session.expires_at * 1000 < Date.now() + 60_000) {
      const refreshed = await refreshSession(session)
      if (!refreshed) {
        clearRaw()
        return { ok: false, error: 'session_expired' }
      }
      session = refreshed
    }
    return { ok: true, access_token: session.access_token }
  }

  async function signIn(email) {
    const address = String(email || '').trim()
    if (!config.ready) return { ok: false, error: 'Sign-in is not configured in this build.' }
    if (!address || !address.includes('@')) return { ok: false, error: 'Enter a valid email.' }
    if (pending) return { ok: false, error: 'A sign-in is already open.' }

    let server
    try {
      server = await listenLoopback()
    } catch {
      return { ok: false, error: 'Could not start the local sign-in helper.' }
    }

    const redirectUri = `http://127.0.0.1:${server.port}/callback`
    let cancel = () => {}
    pending = { cancel: () => cancel() }

    const wait = waitForSession(server.server, (handler) => {
      cancel = handler
    }, (tokenHash, type) => exchangeTokenHash(fetchImpl, config, tokenHash, type))
    wait.catch(() => {})

    const site = String(options.siteUrl || (options.env && options.env.ANNOTATED_SITE_URL) || 'https://annotated.click')
      .trim()
      .replace(/\/$/, '')
    const mailed = await fetchImpl(`${site}/api/auth/magic-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: address, redirectTo: redirectUri }),
    })

    if (!mailed.ok) {
      if (pending) pending.cancel()
      server.close()
      pending = null
      return { ok: false, error: 'The email could not be sent. Try again.' }
    }

    try {
      const session = await wait
      writeRaw(session)
      return { ok: true, email: session.email || address }
    } catch (error) {
      const reason = error && error.message
      if (reason === 'cancelled') return { ok: false, error: 'Sign-in was cancelled.', cancelled: true }
      if (reason === 'timeout') {
        return { ok: false, error: 'The sign-in window timed out. Open the link from your email and try again.' }
      }
      if (reason === 'denied') return { ok: false, error: 'Sign-in was not completed.' }
      return { ok: false, error: 'Sign-in did not finish. Open the link from your email.' }
    } finally {
      server.close()
      pending = null
    }
  }

  function cancelSignIn() {
    if (!pending) return
    pending.cancel()
    pending = null
  }

  function signOut() {
    clearRaw()
    return status()
  }

  return {
    status,
    accessToken,
    signIn,
    cancelSignIn,
    signOut,
  }
}

module.exports = { createSiteAuth, supabaseConfig, exchangeTokenHash }
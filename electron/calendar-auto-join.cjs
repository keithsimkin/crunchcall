/**
 * Registers the desktop Google refresh token with the calendar-bot worker.
 * The renderer never sees the refresh token; the main process sends it.
 */

function calendarBotRoot(env = {}, supabaseUrl = '') {
  const explicit = String((env && env.CRUNCHCALL_CALENDAR_BOT_URL) || '')
    .trim()
    .replace(/\/$/, '')
  if (explicit) return explicit
  const base = String(supabaseUrl || (env && (env.VITE_SUPABASE_URL || env.SUPABASE_URL)) || '')
    .trim()
    .replace(/\/$/, '')
  if (!base) return ''
  return `${base}/functions/v1/calendar-bot`
}

function endpoint(root, path) {
  return `${root}${path}`
}

async function callJson(fetchImpl, url, { method, token, anonKey, body }) {
  let response
  try {
    response = await fetchImpl(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: anonKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    return { ok: false, error: 'Could not reach the calendar auto-join service.' }
  }
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload || payload.ok === false) {
    return { ok: false, error: failureMessage(payload, response.status) }
  }
  return { ok: true, payload }
}

function failureMessage(payload, status) {
  const reason = payload && payload.reason
  if (reason === 'unauthorized' || status === 401) return 'Sign in to your annotated account again.'
  if (reason === 'unknown_connection') return 'Enable auto-join before choosing how a meeting is joined.'
  if (reason === 'invalid') return 'That calendar connection was not accepted.'
  if (status === 404) return 'Calendar auto-join is not deployed yet.'
  return 'Calendar auto-join did not save. Try again.'
}

function authReady({ supabaseUrl, anonKey, accessToken, env }) {
  const root = calendarBotRoot(env, supabaseUrl)
  if (!root || !anonKey) return { ok: false, error: 'Sign-in is not configured in this build.' }
  if (!accessToken) return { ok: false, error: 'Sign in to your annotated account first.' }
  return { ok: true, root }
}

async function registerAutoJoin({ fetchImpl = fetch, env, supabaseUrl, anonKey, accessToken, refreshToken, accountEmail }) {
  const ready = authReady({ supabaseUrl, anonKey, accessToken, env })
  if (!ready.ok) return ready
  const refresh = typeof refreshToken === 'string' ? refreshToken.trim() : ''
  const email = typeof accountEmail === 'string' ? accountEmail.trim() : ''
  if (!refresh || refresh.startsWith('stub:') || !email.includes('@')) {
    return { ok: false, error: 'Connect Google Calendar first.' }
  }
  const result = await callJson(fetchImpl, endpoint(ready.root, '/api/calendar-bot/connect'), {
    method: 'POST',
    token: accessToken,
    anonKey,
    body: { refreshToken: refresh, accountEmail: email },
  })
  if (!result.ok) return result
  const connection = result.payload.connection || {}
  return {
    ok: true,
    connectionId: connection.connectionId || '',
    accountEmail: connection.accountEmail || email,
  }
}

async function readAutoJoinStatus({ fetchImpl = fetch, env, supabaseUrl, anonKey, accessToken }) {
  const ready = authReady({ supabaseUrl, anonKey, accessToken, env })
  if (!ready.ok) return { ok: true, connected: false, accountEmail: null, connectionId: null }
  const result = await callJson(fetchImpl, endpoint(ready.root, '/api/calendar-bot/status'), {
    method: 'GET',
    token: accessToken,
    anonKey,
  })
  if (!result.ok) return { ok: true, connected: false, accountEmail: null, connectionId: null }
  const first = Array.isArray(result.payload.connections) ? result.payload.connections[0] : null
  return {
    ok: true,
    connected: result.payload.connected === true && Boolean(first),
    accountEmail: first ? first.accountEmail : null,
    connectionId: first ? first.connectionId : null,
  }
}

async function readBotPreferences({ fetchImpl = fetch, env, supabaseUrl, anonKey, accessToken }) {
  const ready = authReady({ supabaseUrl, anonKey, accessToken, env })
  if (!ready.ok) return { ok: true, preferences: {} }
  const result = await callJson(fetchImpl, endpoint(ready.root, '/api/calendar-bot/preferences'), {
    method: 'GET',
    token: accessToken,
    anonKey,
  })
  if (!result.ok) return { ok: true, preferences: {} }
  const preferences = result.payload.preferences && typeof result.payload.preferences === 'object' ? result.payload.preferences : {}
  return { ok: true, preferences }
}

async function saveBotPreference({
  fetchImpl = fetch,
  env,
  supabaseUrl,
  anonKey,
  accessToken,
  eventId,
  preference,
}) {
  const ready = authReady({ supabaseUrl, anonKey, accessToken, env })
  if (!ready.ok) return ready
  const id = typeof eventId === 'string' ? eventId.trim() : ''
  const choice = typeof preference === 'string' ? preference.trim() : ''
  if (!id || !['bot', 'desktop', 'skip', 'policy'].includes(choice || 'policy')) {
    return { ok: false, error: 'Choose bot, desktop, or skip.' }
  }
  const result = await callJson(fetchImpl, endpoint(ready.root, '/api/calendar-bot/preferences'), {
    method: 'PUT',
    token: accessToken,
    anonKey,
    body: { eventId: id, preference: choice || 'policy' },
  })
  if (!result.ok) return result
  return { ok: true, eventId: id, preference: result.payload.preference || choice || 'policy' }
}

module.exports = {
  calendarBotRoot,
  registerAutoJoin,
  readAutoJoinStatus,
  readBotPreferences,
  saveBotPreference,
}

/**
 * Calendar providers for auto-join.
 *
 * Google: refresh_token -> access token (oauth2.googleapis.com/token),
 * then Calendar API v3 events on the primary calendar.
 * Outlook: refresh_token -> access token (Microsoft identity platform),
 * then Microsoft Graph calendarview.
 *
 * Connections seeded with a `stub:` refresh token (or none) keep the old
 * demo behavior: ok with no events. Real tokens require the matching
 * client id/secret env vars (see index.ts); without them the result is a
 * typed `*_not_configured` failure instead of a silent empty calendar.
 */

const DAY_MS = 24 * 60 * 60 * 1000

function envOf(overrides) {
  if (overrides && overrides.env && typeof overrides.env === 'object') return overrides.env
  const proc = typeof process !== 'undefined' ? process.env : undefined
  return proc || {}
}

function pick(env, names) {
  for (const name of names) {
    const value = env && env[name]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

function refreshTokenOf(connection) {
  if (!connection || typeof connection !== 'object') return ''
  const raw =
    typeof connection.refresh_token_stub === 'string' && connection.refresh_token_stub
      ? connection.refresh_token_stub
      : typeof connection.refresh_token === 'string'
        ? connection.refresh_token
        : ''
  if (!raw || raw.startsWith('stub:')) return ''
  return raw.trim()
}

function providerOf(connection) {
  const value = String((connection && connection.provider) || 'google').toLowerCase()
  return value.includes('outlook') || value.includes('microsoft') ? 'outlook' : 'google'
}

async function postForm(url, body, fetchImpl) {
  return fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  })
}

async function exchangeGoogleToken(refreshToken, env, fetchImpl) {
  const clientId = pick(env, ['GOOGLE_CALENDAR_CLIENT_ID', 'GOOGLE_CLIENT_ID'])
  const clientSecret = pick(env, ['GOOGLE_CALENDAR_CLIENT_SECRET', 'GOOGLE_CLIENT_SECRET'])
  if (!clientId || !clientSecret) return { ok: false, reason: 'google_not_configured' }
  const response = await postForm(
    'https://oauth2.googleapis.com/token',
    { grant_type: 'refresh_token', client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken },
    fetchImpl,
  )
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload || typeof payload.access_token !== 'string') {
    return { ok: false, reason: 'google_token_failed', status: response.status }
  }
  return { ok: true, accessToken: payload.access_token }
}

async function exchangeOutlookToken(refreshToken, env, fetchImpl) {
  const clientId = pick(env, ['MICROSOFT_CLIENT_ID', 'MS_CLIENT_ID', 'OUTLOOK_CLIENT_ID'])
  const clientSecret = pick(env, ['MICROSOFT_CLIENT_SECRET', 'MS_CLIENT_SECRET', 'OUTLOOK_CLIENT_SECRET'])
  if (!clientId) return { ok: false, reason: 'outlook_not_configured' }
  const body = {
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: refreshToken,
    scope: 'offline_access https://graph.microsoft.com/Calendars.Read',
  }
  if (clientSecret) body.client_secret = clientSecret
  const response = await postForm(
    'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    body,
    fetchImpl,
  )
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload || typeof payload.access_token !== 'string') {
    return { ok: false, reason: 'outlook_token_failed', status: response.status }
  }
  return { ok: true, accessToken: payload.access_token }
}

function mapGoogleEvent(item) {
  if (!item || typeof item !== 'object') return null
  return {
    id: item.id,
    summary: item.summary || item.title || '',
    start: item.start,
    end: item.end,
    hangoutLink: item.hangoutLink || '',
    location: item.location || '',
    description: item.description || '',
    attendees: Array.isArray(item.attendees)
      ? item.attendees.map((row) => ({ email: row && row.email ? row.email : '', self: row && row.self === true }))
      : [],
    organizer: item.organizer && item.organizer.email ? { email: item.organizer.email } : null,
  }
}

function mapOutlookEvent(item) {
  if (!item || typeof item !== 'object') return null
  const joinUrl =
    item.onlineMeeting && typeof item.onlineMeeting.joinUrl === 'string' ? item.onlineMeeting.joinUrl : ''
  const address = (row) =>
    row && row.emailAddress && typeof row.emailAddress.address === 'string' ? row.emailAddress.address : ''
  return {
    id: item.id,
    summary: item.subject || item.title || '',
    start: item.start && item.start.dateTime ? item.start.dateTime : item.start,
    end: item.end && item.end.dateTime ? item.end.dateTime : item.end,
    hangoutLink: joinUrl,
    location: item.location && item.location.displayName ? item.location.displayName : '',
    description: item.bodyPreview || item.body || '',
    attendees: (Array.isArray(item.attendees) ? item.attendees : []).map((row) => ({
      email: address(row),
      self: row && row.type === 'required' ? false : false,
    })),
    organizer: item.organizer ? { email: address(item.organizer) } : null,
  }
}

export async function listUpcomingGoogleEvents(connection, overrides = {}) {
  const fetchImpl = overrides.fetchImpl || fetch
  const env = envOf(overrides)
  const refresh = refreshTokenOf(connection)
  if (!refresh) return { ok: true, events: [], source: 'stub' }

  const token = await exchangeGoogleToken(refresh, env, fetchImpl)
  if (!token.ok) return token

  const nowMs = typeof overrides.nowMs === 'number' ? overrides.nowMs : Date.now()
  const timeMin = new Date(nowMs - 5 * 60 * 1000).toISOString()
  const timeMax = new Date(nowMs + 14 * DAY_MS).toISOString()
  const url =
    'https://www.googleapis.com/calendar/v3/calendars/primary/events' +
    `?singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&maxResults=50`
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token.accessToken}`, Accept: 'application/json' },
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload) return { ok: false, reason: 'google_events_failed', status: response.status }
  const items = Array.isArray(payload.items) ? payload.items : []
  return { ok: true, events: items.map(mapGoogleEvent).filter(Boolean), source: 'google' }
}

export async function listUpcomingOutlookEvents(connection, overrides = {}) {
  const fetchImpl = overrides.fetchImpl || fetch
  const env = envOf(overrides)
  const refresh = refreshTokenOf(connection)
  if (!refresh) return { ok: true, events: [], source: 'stub' }

  const token = await exchangeOutlookToken(refresh, env, fetchImpl)
  if (!token.ok) return token

  const nowMs = typeof overrides.nowMs === 'number' ? overrides.nowMs : Date.now()
  const startDateTime = new Date(nowMs - 5 * 60 * 1000).toISOString()
  const endDateTime = new Date(nowMs + 14 * DAY_MS).toISOString()
  const params = new URLSearchParams({
    startDateTime,
    endDateTime,
    $top: '50',
    $orderby: 'start/dateTime',
    $select: 'subject,start,end,location,onlineMeeting,organizer,attendees,bodyPreview',
  })
  const response = await fetchImpl(`https://graph.microsoft.com/v1.0/me/calendarview?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token.accessToken}`, Accept: 'application/json' },
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload) return { ok: false, reason: 'outlook_events_failed', status: response.status }
  const items = Array.isArray(payload.value) ? payload.value : []
  return { ok: true, events: items.map(mapOutlookEvent).filter(Boolean), source: 'outlook' }
}

/** Provider-dispatched listing used by the tick + upcoming endpoints. */
export async function listUpcomingCalendarEvents(connection, overrides = {}) {
  return providerOf(connection) === 'outlook'
    ? listUpcomingOutlookEvents(connection, overrides)
    : listUpcomingGoogleEvents(connection, overrides)
}

export { exchangeGoogleToken, exchangeOutlookToken, providerOf }

// Google Calendar read for auto-join. Same desktop client as docs/CALENDAR.md:
// PKCE lives in the desktop app; this worker only refreshes and lists events.

const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token'
const CALENDAR_EVENTS = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
export const DEFAULT_GOOGLE_CLIENT_ID = '333278308187-f51jcakj57d2q3c2bi1v4u3bt2ku03lo.apps.googleusercontent.com'
const WINDOW_MS = 48 * 60 * 60 * 1000

export function isStubRefreshToken(token) {
  const text = typeof token === 'string' ? token.trim() : ''
  return !text || text.startsWith('stub:')
}

export function googleOAuthConfig(env = {}) {
  const clientId = first(
    env.CRUNCHCALL_GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_ID,
    DEFAULT_GOOGLE_CLIENT_ID,
  )
  const clientSecret = first(env.CRUNCHCALL_GOOGLE_CLIENT_SECRET, env.GOOGLE_CLIENT_SECRET)
  return { clientId, clientSecret }
}

function first(...values) {
  for (const value of values) {
    const text = typeof value === 'string' ? value.trim() : ''
    if (text) return text
  }
  return ''
}

export async function listUpcomingGoogleEvents(connection, overrides = {}) {
  const fetchImpl = overrides.fetchImpl || fetch
  const refresh = connection && connection.refresh_token_stub
  if (isStubRefreshToken(refresh)) {
    return { ok: true, events: [], source: 'stub' }
  }
  const oauth = googleOAuthConfig(overrides.env || {})
  if (!oauth.clientSecret) return { ok: false, reason: 'google_unconfigured' }

  const token = await refreshAccessToken(refresh, oauth, fetchImpl)
  if (!token.ok) return token

  const nowMs = Number.isFinite(overrides.nowMs) ? overrides.nowMs : Date.now()
  const listed = await listPrimaryEvents(token.accessToken, nowMs, fetchImpl)
  if (!listed.ok) return listed
  return { ok: true, events: listed.events, source: 'google' }
}

async function refreshAccessToken(refreshToken, oauth, fetchImpl) {
  let response
  try {
    response = await fetchImpl(GOOGLE_TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        client_id: oauth.clientId,
        client_secret: oauth.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    })
  } catch {
    return { ok: false, reason: 'google_unavailable' }
  }
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload || typeof payload.access_token !== 'string' || !payload.access_token) {
    if (payload && payload.error === 'invalid_grant') return { ok: false, reason: 'google_reauth' }
    return { ok: false, reason: 'google_refresh_failed' }
  }
  return { ok: true, accessToken: payload.access_token }
}

async function listPrimaryEvents(accessToken, nowMs, fetchImpl) {
  const events = []
  let pageToken = ''
  for (let step = 0; step < 4; step += 1) {
    const page = new URL(CALENDAR_EVENTS)
    page.searchParams.set('singleEvents', 'true')
    page.searchParams.set('orderBy', 'startTime')
    page.searchParams.set('maxResults', '50')
    page.searchParams.set('timeMin', new Date(nowMs).toISOString())
    page.searchParams.set('timeMax', new Date(nowMs + WINDOW_MS).toISOString())
    page.searchParams.set(
      'fields',
      'items(id,status,summary,description,location,hangoutLink,start,end,attendees(email,self,resource),organizer(email),conferenceData/entryPoints(uri,entryPointType)),nextPageToken',
    )
    if (pageToken) page.searchParams.set('pageToken', pageToken)
    let response
    try {
      response = await fetchImpl(page.toString(), {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      })
    } catch {
      return { ok: false, reason: 'google_unavailable' }
    }
    const payload = await response.json().catch(() => null)
    if (response.status === 401) return { ok: false, reason: 'google_reauth' }
    if (!response.ok || !payload) return { ok: false, reason: 'calendar_unavailable' }
    const items = Array.isArray(payload.items) ? payload.items : []
    for (const item of items) {
      const mapped = mapGoogleEvent(item)
      if (mapped) events.push(mapped)
    }
    pageToken = typeof payload.nextPageToken === 'string' ? payload.nextPageToken : ''
    if (!pageToken) break
  }
  return { ok: true, events }
}

export function mapGoogleEvent(item) {
  if (!item || item.status === 'cancelled' || typeof item.id !== 'string' || !item.id) return null
  const conferenceUrl = entryPointUrl(item)
  return {
    id: item.id,
    summary: typeof item.summary === 'string' ? item.summary : '',
    description: typeof item.description === 'string' ? item.description : '',
    location: typeof item.location === 'string' ? item.location : '',
    hangoutLink: typeof item.hangoutLink === 'string' ? item.hangoutLink : '',
    conferenceUrl,
    start: item.start || null,
    end: item.end || null,
    attendees: Array.isArray(item.attendees) ? item.attendees : [],
    organizer: item.organizer && typeof item.organizer === 'object' ? item.organizer : null,
  }
}

function entryPointUrl(item) {
  const points = item.conferenceData && item.conferenceData.entryPoints
  if (!Array.isArray(points)) return ''
  const video = points.find((point) => point && point.entryPointType === 'video' && point.uri)
  const any = video || points.find((point) => point && point.uri)
  return any && typeof any.uri === 'string' ? any.uri : ''
}

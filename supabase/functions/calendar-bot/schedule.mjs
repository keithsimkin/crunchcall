async function readJson(response) {
  if (!response || !response.ok) return null
  return response.json().catch(() => null)
}

/** Mint a user access token so cron can call POST /api/bot/schedule, which requires a Pro bearer. */
export async function accessTokenForCalendarUser(env, fetchImpl, meta = {}) {
  const provided = typeof meta.accessToken === 'string' ? meta.accessToken.trim() : ''
  if (provided) return provided
  const userId = typeof meta.userId === 'string' ? meta.userId.trim() : ''
  const root = String((env && env.SUPABASE_URL) || '').replace(/\/+$/, '')
  const serviceKey = String((env && env.SUPABASE_SERVICE_ROLE_KEY) || '').trim()
  if (!userId || !root || !serviceKey) return ''
  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
  }
  try {
    const user = await readJson(
      await fetchImpl(`${root}/auth/v1/admin/users/${encodeURIComponent(userId)}`, { method: 'GET', headers }),
    )
    const email = user && typeof user.email === 'string' ? user.email.trim() : ''
    if (!email) return ''
    const link = await readJson(
      await fetchImpl(`${root}/auth/v1/admin/generate_link`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ type: 'magiclink', email }),
      }),
    )
    const hashed =
      link && typeof link.hashed_token === 'string'
        ? link.hashed_token
        : link && link.properties && typeof link.properties.hashed_token === 'string'
          ? link.properties.hashed_token
          : ''
    if (!hashed) return ''
    const session = await readJson(
      await fetchImpl(`${root}/auth/v1/verify`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ type: 'magiclink', token_hash: hashed }),
      }),
    )
    const token =
      session && typeof session.access_token === 'string'
        ? session.access_token
        : session && session.session && typeof session.session.access_token === 'string'
          ? session.session.access_token
          : ''
    return token.trim()
  } catch {
    return ''
  }
}

export function createScheduleBot(env, overrides = {}) {
  const fetchImpl = overrides.fetchImpl || fetch
  const tokensByUser = new Map()
  const schedule =
    overrides.scheduleBot ||
    (async (meetingUrl, event, meta = {}) => {
      const base = String((env && env.BOT_SCHEDULE_URL) || '').replace(/\/+$/, '')
      if (!base) {
        return { ok: false, reason: 'no_schedule_url' }
      }
      const userKey = typeof meta.userId === 'string' ? meta.userId : ''
      let accessToken = typeof meta.accessToken === 'string' ? meta.accessToken.trim() : ''
      if (!accessToken) {
        if (tokensByUser.has(userKey)) accessToken = tokensByUser.get(userKey)
        else {
          accessToken = await accessTokenForCalendarUser(env, fetchImpl, meta)
          tokensByUser.set(userKey, accessToken)
        }
      }
      const serviceKey = String((env && env.SUPABASE_SERVICE_ROLE_KEY) || '').trim()
      if (serviceKey && !accessToken) return { ok: false, reason: 'no_user_token' }
      const path = base.endsWith('/api/bot/schedule') ? '' : '/api/bot/schedule'
      const { accessToken: _accessToken, userId: _userId, ...publicMeta } = meta
      const headers = { 'content-type': 'application/json' }
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`
      const response = await fetchImpl(`${base}${path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          meetingUrl,
          meetingId: event.id,
          eventId: event.id,
          title: event.title,
          start: event.start,
          end: event.end,
          joinAt: new Date(event.start).toISOString(),
          ...publicMeta,
        }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok || !payload || payload.ok !== true) {
        return { ok: false, reason: 'schedule_failed', status: response.status, payload }
      }
      return { ok: true, payload }
    })
  return schedule
}
import { normalizeEvent, upcomingEvents } from './events.mjs'
import { listUpcomingGoogleEvents } from './google.mjs'
import { normalizePolicy, shouldScheduleBot } from './policies.mjs'
import { normalizeEventPreference, preferenceDecision } from './preferences.mjs'
import { createScheduleBot } from './schedule.mjs'
import { createSupabaseCalendarBot } from './store.mjs'

export const LEAD_MS = 2 * 60 * 1000
export const LATE_MS = 3 * 60 * 1000

function log(event, fields) {
  console.log(JSON.stringify({ event, ...fields }))
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

function bearer(request) {
  const header = request.headers.get('authorization') || ''
  const match = /^Bearer\s+(\S+)/i.exec(header)
  return match ? match[1] : ''
}

export function calendarBotPath(url) {
  const path = new URL(url).pathname.replace(/\/+$/, '') || '/'
  const match = path.match(/(?:^|\/)calendar-bot(?=\/|$)(.*)$/)
  if (!match) return path
  return match[1] || '/'
}

function listUpcoming(connection, overrides) {
  if (typeof overrides.listUpcoming === 'function') return overrides.listUpcoming(connection)
  return listUpcomingGoogleEvents(connection, overrides)
}

function cronAllowed(request, env) {
  const secret = String((env && env.CALENDAR_BOT_CRON_SECRET) || '').trim()
  if (!secret) return true
  const header = request.headers.get('x-calendar-bot-cron') || ''
  if (header && header === secret) return true
  return bearer(request) === secret
}

async function readPayload(request) {
  const text = await request.text()
  if (text.length > 256_000) return { error: 'invalid' }
  try {
    const value = JSON.parse(text || '{}')
    return { value: value && typeof value === 'object' ? value : {} }
  } catch {
    return { error: 'invalid' }
  }
}

export function leadDecision(event, nowMs, leadMs = LEAD_MS, lateMs = LATE_MS) {
  const delta = event.start - nowMs
  if (delta > leadMs) return { ok: false, reason: 'before_lead' }
  if (delta < -lateMs) return { ok: false, reason: 'past_lead' }
  return { ok: true }
}

function publicConnection(row) {
  if (!row) return null
  return {
    connectionId: row.connection_id,
    accountEmail: row.account_email,
    provider: row.provider || 'google',
    enabled: row.enabled !== false,
  }
}

export async function processConnectionTick({
  connection,
  policy,
  eventsRaw,
  nowMs,
  scheduleBot,
  preferences = {},
  dispatched = [],
  recordDispatch,
  leadMs = LEAD_MS,
  lateMs = LATE_MS,
}) {
  const schedule = createScheduleBot({}, { scheduleBot })
  const policyNorm = normalizePolicy(policy)
  const already = new Set(Array.isArray(dispatched) ? dispatched : [])
  const normalized = (Array.isArray(eventsRaw) ? eventsRaw : [])
    .map((row) => normalizeEvent(row))
    .filter(Boolean)
  const candidates = upcomingEvents(normalized, nowMs)
  const results = []

  for (const event of candidates) {
    const preference = normalizeEventPreference(preferences[event.id])
    const preferred = preference ? preferenceDecision(event, preference) : null
    const decision = preferred || shouldScheduleBot(event, policyNorm)
    if (!decision.ok) {
      results.push({ eventId: event.id, scheduled: false, reason: decision.reason })
      continue
    }
    const lead = leadDecision(event, nowMs, leadMs, lateMs)
    if (!lead.ok) {
      results.push({ eventId: event.id, scheduled: false, reason: lead.reason })
      continue
    }
    if (already.has(event.id)) {
      results.push({ eventId: event.id, scheduled: false, reason: 'already_scheduled' })
      continue
    }
    const scheduled = await schedule(decision.meetingUrl, event, {
      connectionId: connection.connection_id,
      accountEmail: connection.account_email,
      userId: connection.user_id || '',
      meetingId: event.id,
    })
    if (scheduled.ok) {
      already.add(event.id)
      if (recordDispatch) await recordDispatch(connection.connection_id, event.id, decision.meetingUrl)
    }
    results.push({
      eventId: event.id,
      scheduled: scheduled.ok === true,
      reason: scheduled.ok ? 'scheduled' : scheduled.reason || 'schedule_failed',
      meetingUrl: decision.meetingUrl,
    })
  }

  return {
    connectionId: connection.connection_id,
    policy: policyNorm,
    inspected: candidates.length,
    results,
  }
}

async function tickConnection({ connection, store, eventsFixture, nowMs, scheduleBot, env, overrides }) {
  const policy = await store.getPolicy(connection.connection_id)
  let eventsRaw = eventsFixture
  if (!eventsRaw) {
    const listed = await listUpcomingGoogleEvents(connection, { ...overrides, env, nowMs })
    if (!listed.ok) {
      return {
        connectionId: connection.connection_id,
        ok: false,
        reason: listed.reason || 'calendar_unavailable',
        inspected: 0,
        results: [],
      }
    }
    eventsRaw = listed.events
  }
  const preferences = store.listPreferences ? await store.listPreferences(connection.connection_id) : {}
  const dispatched = store.dispatchedEventIds ? await store.dispatchedEventIds(connection.connection_id) : []
  return processConnectionTick({
    connection,
    policy,
    eventsRaw,
    nowMs,
    scheduleBot,
    preferences,
    dispatched,
    recordDispatch: store.recordDispatch ? store.recordDispatch.bind(store) : undefined,
  })
}

function validEmail(value) {
  const email = typeof value === 'string' ? value.trim() : ''
  if (email.length < 3 || email.length > 254 || !email.includes('@')) return ''
  return email
}

function validRefresh(value) {
  const token = typeof value === 'string' ? value.trim() : ''
  if (!token || token.startsWith('stub:') || token.length > 4096) return ''
  return token
}

function validEventId(value) {
  const id = typeof value === 'string' ? value.trim() : ''
  if (!id || id.length > 1024) return ''
  return id
}

async function requireUser(request, store) {
  const token = bearer(request)
  if (!store.userFromToken) return { error: json({ ok: false, reason: 'unauthorized' }, 401) }
  let user
  try {
    user = await store.userFromToken(token)
  } catch {
    return { error: json({ ok: false, reason: 'unavailable' }, 503) }
  }
  if (!user) return { error: json({ ok: false, reason: 'unauthorized' }, 401) }
  return { user }
}

async function ownedConnection(store, user, connectionId) {
  if (!store.connectionsForUser) return null
  const rows = await store.connectionsForUser(user.id)
  if (connectionId) return rows.find((row) => row.connection_id === connectionId) || null
  return rows[0] || null
}

export async function handleCalendarBot(request, env, overrides = {}) {
  const path = calendarBotPath(request.url)
  const store =
    overrides.store ||
    createSupabaseCalendarBot({
      url: env.SUPABASE_URL,
      serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
      fetchImpl: overrides.fetchImpl,
    })
  const nowMs = overrides.now ? overrides.now() * 1000 : Date.now()
  const scheduleBot = createScheduleBot(env, overrides)

  if ((path === '/api/calendar-bot/tick' || path === '/api/calendar-bot/worker') && (request.method === 'POST' || request.method === 'GET')) {
    const worker = path === '/api/calendar-bot/worker'
    let value = {}
    if (request.method === 'POST') {
      const body = await readPayload(request)
      if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
      value = body.value || {}
    }
    const connectionId = !worker && typeof value.connectionId === 'string' ? value.connectionId : ''
    const eventsFixture = !worker && Array.isArray(value.events) ? value.events : null
    if (!eventsFixture && !cronAllowed(request, env)) return json({ ok: false, reason: 'unauthorized' }, 401)

    if (connectionId) {
      const connection = await store.getConnection(connectionId)
      if (!connection || connection.enabled === false) return json({ ok: false, reason: 'unknown_connection' }, 404)
      const report = await tickConnection({
        connection,
        store,
        eventsFixture,
        nowMs,
        scheduleBot,
        env,
        overrides,
      })
      if (report.ok === false && !eventsFixture) {
        return json({ ok: false, reason: report.reason || 'calendar_unavailable' }, 502)
      }
      log('tick', { ok: true, connectionId, scheduled: (report.results || []).filter((row) => row.scheduled).length })
      return json({ ok: true, ticks: [report] })
    }

    const connections = await store.listEnabledConnections()
    const ticks = []
    for (const connection of connections) {
      ticks.push(
        await tickConnection({
          connection,
          store,
          eventsFixture,
          nowMs,
          scheduleBot,
          env,
          overrides,
        }),
      )
    }
    log('tick', { ok: true, connections: ticks.length, worker })
    return json({ ok: true, ticks })
  }

  if (path === '/api/calendar-bot/upcoming' && request.method === 'GET') {
    const params = new URL(request.url).searchParams
    const connectionId = params.get('connectionId') || ''
    const listOptions = { ...overrides, env, nowMs }
    if (connectionId) {
      const connection = await store.getConnection(connectionId)
      if (!connection) return json({ ok: false, reason: 'unknown_connection' }, 404)
      const listed = await listUpcoming(connection, listOptions)
      if (!listed.ok) return json({ ok: false, reason: listed.reason || 'calendar_unavailable' }, 502)
      return json({ ok: true, source: listed.source || 'google', events: listed.events })
    }

    if (!bearer(request)) return json({ ok: false, reason: 'invalid' }, 400)
    const auth = await requireUser(request, store)
    if (auth.error) return auth.error
    const user = auth.user
    let owned
    try {
      owned = store.connectionsForUser ? await store.connectionsForUser(user.id) : []
    } catch {
      return json({ ok: false, reason: 'unavailable' }, 503)
    }
    const events = []
    const connections = []
    for (const summary of owned) {
      let connection
      try {
        connection = (await store.getConnection(summary.connection_id)) || summary
      } catch {
        return json({ ok: false, reason: 'unavailable' }, 503)
      }
      const listed = await listUpcoming(connection, listOptions)
      if (!listed.ok) {
        connections.push({
          connectionId: connection.connection_id,
          accountEmail: connection.account_email || '',
          source: listed.source || '',
          ok: false,
          reason: listed.reason || 'calendar_unavailable',
        })
        continue
      }
      connections.push({
        connectionId: connection.connection_id,
        accountEmail: connection.account_email || '',
        source: listed.source || 'google',
        ok: true,
      })
      const normalized = (Array.isArray(listed.events) ? listed.events : [])
        .map((row) => normalizeEvent(row))
        .filter(Boolean)
      for (const event of upcomingEvents(normalized, nowMs)) {
        events.push({
          ...event,
          connectionId: connection.connection_id,
          source: listed.source || 'google',
        })
      }
    }
    events.sort((left, right) => left.start - right.start)
    log('upcoming', { ok: true, userId: user.id, connections: connections.length, events: events.length })
    return json({ ok: true, events, connections })
  }

  if (path === '/api/calendar-bot/connect' && request.method === 'POST') {
    const auth = await requireUser(request, store)
    if (auth.error) return auth.error
    const body = await readPayload(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    const accountEmail = validEmail(body.value.accountEmail) || validEmail(auth.user.email)
    const refreshToken = validRefresh(body.value.refreshToken)
    if (!accountEmail || !refreshToken || !store.upsertGoogleConnection) {
      return json({ ok: false, reason: 'invalid' }, 400)
    }
    const row = await store.upsertGoogleConnection({
      userId: auth.user.id,
      accountEmail,
      refreshToken,
    })
    if (!row || !row.connection_id) return json({ ok: false, reason: 'unavailable' }, 502)
    log('connect', { ok: true, connectionId: row.connection_id })
    return json({ ok: true, connection: publicConnection(row) })
  }

  if (path === '/api/calendar-bot/status' && request.method === 'GET') {
    const auth = await requireUser(request, store)
    if (auth.error) return auth.error
    const rows = store.connectionsForUser ? await store.connectionsForUser(auth.user.id) : []
    return json({
      ok: true,
      connected: rows.length > 0,
      connections: rows.map(publicConnection),
    })
  }

  if (path === '/api/calendar-bot/preferences' && request.method === 'GET') {
    const auth = await requireUser(request, store)
    if (auth.error) return auth.error
    const connectionId = new URL(request.url).searchParams.get('connectionId') || ''
    const connection = await ownedConnection(store, auth.user, connectionId)
    if (!connection) return json({ ok: true, preferences: {}, connection: null })
    const preferences = store.listPreferences ? await store.listPreferences(connection.connection_id) : {}
    return json({ ok: true, connection: publicConnection(connection), preferences })
  }

  if (path === '/api/calendar-bot/preferences' && request.method === 'PUT') {
    const auth = await requireUser(request, store)
    if (auth.error) return auth.error
    const body = await readPayload(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    const eventId = validEventId(body.value.eventId)
    const preference = normalizeEventPreference(body.value.preference)
    if (!eventId || preference === null || !store.setPreference) return json({ ok: false, reason: 'invalid' }, 400)
    const requested = typeof body.value.connectionId === 'string' ? body.value.connectionId : ''
    const connection = await ownedConnection(store, auth.user, requested)
    if (!connection) return json({ ok: false, reason: 'unknown_connection' }, 404)
    await store.setPreference(connection.connection_id, eventId, preference)
    log('preference', { ok: true, connectionId: connection.connection_id, preference: preference || 'policy' })
    return json({ ok: true, eventId, preference: preference || 'policy' })
  }

  return json({ ok: false, reason: 'not_found' }, 404)
}

export function runCalendarBotWorker(env, overrides = {}) {
  return handleCalendarBot(
    new Request('https://project.supabase.co/functions/v1/calendar-bot/api/calendar-bot/worker', {
      method: 'POST',
      body: '{}',
    }),
    env,
    overrides,
  )
}

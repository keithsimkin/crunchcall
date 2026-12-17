import { normalizeEvent, upcomingEvents } from './events.mjs'
import { listUpcomingGoogleEvents } from './google.mjs'
import { normalizePolicy, shouldScheduleBot } from './policies.mjs'
import { createScheduleBot } from './schedule.mjs'
import { createSupabaseCalendarBot } from './store.mjs'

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

export async function processConnectionTick({
  connection,
  policy,
  eventsRaw,
  nowMs,
  scheduleBot,
}) {
  const schedule = createScheduleBot({}, { scheduleBot })
  const policyNorm = normalizePolicy(policy)
  const normalized = (Array.isArray(eventsRaw) ? eventsRaw : [])
    .map((row) => normalizeEvent(row))
    .filter(Boolean)
  const candidates = upcomingEvents(normalized, nowMs)
  const results = []

  for (const event of candidates) {
    const decision = shouldScheduleBot(event, policyNorm)
    if (!decision.ok) {
      results.push({ eventId: event.id, scheduled: false, reason: decision.reason })
      continue
    }
    const scheduled = await schedule(decision.meetingUrl, event, {
      connectionId: connection.connection_id,
      accountEmail: connection.account_email,
    })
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

  if (path === '/api/calendar-bot/tick' && request.method === 'POST') {
    const body = await readPayload(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    const value = body.value || {}
    const connectionId = typeof value.connectionId === 'string' ? value.connectionId : ''
    const eventsFixture = Array.isArray(value.events) ? value.events : null

    if (connectionId) {
      const connection = await store.getConnection(connectionId)
      if (!connection || connection.enabled === false) return json({ ok: false, reason: 'unknown_connection' }, 404)
      const policy = await store.getPolicy(connectionId)
      let eventsRaw = eventsFixture
      if (!eventsRaw) {
        const listed = await listUpcomingGoogleEvents(connection, overrides)
        if (!listed.ok) return json({ ok: false, reason: listed.reason || 'calendar_unavailable' }, 502)
        eventsRaw = listed.events
      }
      const report = await processConnectionTick({
        connection,
        policy,
        eventsRaw,
        nowMs,
        scheduleBot,
      })
      log('tick', { ok: true, connectionId, scheduled: report.results.filter((row) => row.scheduled).length })
      return json({ ok: true, ticks: [report] })
    }

    const connections = await store.listEnabledConnections()
    const ticks = []
    for (const connection of connections) {
      const policy = await store.getPolicy(connection.connection_id)
      let eventsRaw = eventsFixture
      if (!eventsRaw) {
        const listed = await listUpcomingGoogleEvents(connection, overrides)
        if (!listed.ok) continue
        eventsRaw = listed.events
      }
      ticks.push(
        await processConnectionTick({
          connection,
          policy,
          eventsRaw,
          nowMs,
          scheduleBot,
        }),
      )
    }
    log('tick', { ok: true, connections: ticks.length })
    return json({ ok: true, ticks })
  }

  if (path === '/api/calendar-bot/upcoming' && request.method === 'GET') {
    const params = new URL(request.url).searchParams
    const connectionId = params.get('connectionId') || ''
    if (connectionId) {
      const connection = await store.getConnection(connectionId)
      if (!connection) return json({ ok: false, reason: 'unknown_connection' }, 404)
      const listed = await listUpcoming(connection, overrides)
      if (!listed.ok) return json({ ok: false, reason: listed.reason || 'calendar_unavailable' }, 502)
      return json({ ok: true, source: listed.source || 'google', events: listed.events })
    }

    const token = bearer(request)
    if (!token) return json({ ok: false, reason: 'invalid' }, 400)
    if (typeof store.userFromToken !== 'function' || typeof store.listConnectionsForUser !== 'function') {
      return json({ ok: false, reason: 'unavailable' }, 503)
    }
    let user
    try {
      user = await store.userFromToken(token)
    } catch {
      return json({ ok: false, reason: 'unavailable' }, 503)
    }
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    let owned
    try {
      owned = await store.listConnectionsForUser(user.id)
    } catch {
      return json({ ok: false, reason: 'unavailable' }, 503)
    }
    const events = []
    const connections = []
    for (const connection of owned) {
      const listed = await listUpcoming(connection, overrides)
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

  return json({ ok: false, reason: 'not_found' }, 404)
}
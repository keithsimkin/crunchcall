import { expect, test } from 'bun:test'
import { extractMeetingUrl, normalizeEvent } from './events.mjs'
import { listUpcomingGoogleEvents, mapGoogleEvent } from './google.mjs'
import { shouldScheduleBot } from './policies.mjs'
import { createMemoryCalendarBot } from './store.mjs'
import { calendarBotPath, handleCalendarBot, processConnectionTick, runCalendarBotWorker } from './worker.mjs'

const CONNECTION = '00000000-0000-4000-8000-000000000001'
const NOW = Date.parse('2026-12-03T17:00:00.000Z')

function storeWith(policy) {
  const memory = createMemoryCalendarBot({
    connections: {
      [CONNECTION]: {
        connection_id: CONNECTION,
        user_id: 'user-1',
        account_email: 'you@annotated.click',
        refresh_token_stub: 'stub:desktop',
        enabled: true,
      },
    },
    policies: policy ? { [CONNECTION]: policy } : {},
  })
  return memory
}

function event(overrides = {}) {
  return {
    id: 'evt-1',
    title: 'Customer demo',
    start: new Date(NOW + 60_000).toISOString(),
    end: new Date(NOW + 60_000 + 3_600_000).toISOString(),
    hangoutLink: 'https://meet.google.com/abc-defg-hij',
    external: true,
    ...overrides,
  }
}

test('calendarBotPath strips the function prefix', () => {
  expect(calendarBotPath('https://x.supabase.co/functions/v1/calendar-bot/api/calendar-bot/tick')).toBe(
    '/api/calendar-bot/tick',
  )
})

test('extractMeetingUrl finds Meet links in description', () => {
  expect(extractMeetingUrl({ description: 'Join https://meet.google.com/zzz-yyyy-xxx please' })).toBe(
    'https://meet.google.com/zzz-yyyy-xxx',
  )
})

test('policy filters: all, external_only, title_regex, skip_keywords', () => {
  const base = normalizeEvent(event())
  expect(shouldScheduleBot(base, { kind: 'all' }).ok).toBe(true)
  expect(shouldScheduleBot({ ...base, external: false }, { kind: 'external_only' }).reason).toBe('not_external')
  expect(shouldScheduleBot(base, { kind: 'title_regex', config: { pattern: 'demo' } }).ok).toBe(true)
  expect(shouldScheduleBot(base, { kind: 'title_regex', config: { pattern: '^standup' } }).reason).toBe(
    'title_mismatch',
  )
  expect(shouldScheduleBot(base, { kind: 'skip_keywords', config: { keywords: ['lunch'] } }).ok).toBe(true)
  expect(
    shouldScheduleBot({ ...base, title: 'Lunch sync' }, { kind: 'skip_keywords', config: { keywords: ['lunch'] } })
      .reason,
  ).toBe('skip_keyword')
})

test('tick schedules only events that pass the policy', async () => {
  const calls = []
  const store = storeWith({ kind: 'external_only', config: {} })
  const scheduleBot = async (meetingUrl, evt) => {
    calls.push({ meetingUrl, id: evt.id })
    return { ok: true }
  }
  const report = await processConnectionTick({
    connection: await store.getConnection(CONNECTION),
    policy: await store.getPolicy(CONNECTION),
    eventsRaw: [
      event(),
      event({ id: 'evt-2', title: 'Internal', external: false }),
      event({ id: 'evt-3', title: 'No link', hangoutLink: '', external: true }),
    ],
    nowMs: NOW,
    scheduleBot,
  })
  expect(report.results).toEqual([
    { eventId: 'evt-1', scheduled: true, reason: 'scheduled', meetingUrl: 'https://meet.google.com/abc-defg-hij' },
    { eventId: 'evt-2', scheduled: false, reason: 'not_external' },
    { eventId: 'evt-3', scheduled: false, reason: 'no_meeting_url' },
  ])
  expect(calls).toEqual([{ meetingUrl: 'https://meet.google.com/abc-defg-hij', id: 'evt-1' }])
})

test('handleCalendarBot tick HTTP uses injectable scheduleBot and BOT_SCHEDULE_URL', async () => {
  const store = storeWith({ kind: 'all', config: {} })
  const httpBodies = []
  const injected = []
  const response = await handleCalendarBot(
    new Request('https://project.supabase.co/functions/v1/calendar-bot/api/calendar-bot/tick', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ connectionId: CONNECTION, events: [event({ id: 'evt-http' })] }),
    }),
    { BOT_SCHEDULE_URL: 'https://bot.example' },
    {
      store,
      now: () => Math.floor(NOW / 1000),
      scheduleBot: async (meetingUrl, evt) => {
        injected.push(evt.id)
        return { ok: true }
      },
      fetchImpl: async (url, init) => {
        httpBodies.push({ url, body: JSON.parse(init.body) })
        return Response.json({ ok: true })
      },
    },
  )
  const payload = await response.json()
  expect(payload.ok).toBe(true)
  expect(payload.ticks[0].results[0].scheduled).toBe(true)
  expect(injected).toEqual(['evt-http'])
  expect(httpBodies).toEqual([])
})

test('upcoming without a connection id or session is invalid', async () => {
  const response = await handleCalendarBot(
    new Request('https://project.supabase.co/functions/v1/calendar-bot/api/calendar-bot/upcoming'),
    {},
    { store: createMemoryCalendarBot() },
  )
  expect(response.status).toBe(400)
  const payload = await response.json()
  expect(payload.reason).toBe('invalid')
})

test('signed-in upcoming lists that user only and normalizes events', async () => {
  const other = '00000000-0000-4000-8000-000000000002'
  const store = createMemoryCalendarBot({
    users: { token: { id: 'user-1', email: 'you@annotated.click' } },
    connections: {
      [CONNECTION]: {
        connection_id: CONNECTION,
        user_id: 'user-1',
        account_email: 'you@annotated.click',
        refresh_token_stub: 'stub:desktop',
        enabled: true,
      },
      [other]: {
        connection_id: other,
        user_id: 'user-2',
        account_email: 'other@annotated.click',
        refresh_token_stub: 'stub:desktop',
        enabled: true,
      },
    },
  })
  const response = await handleCalendarBot(
    new Request('https://project.supabase.co/functions/v1/calendar-bot/api/calendar-bot/upcoming', {
      headers: { authorization: 'Bearer token' },
    }),
    {},
    {
      store,
      now: () => Math.floor(NOW / 1000),
      listUpcoming: async (connection) => {
        if (connection.connection_id !== CONNECTION) return { ok: true, source: 'google', events: [] }
        return {
          ok: true,
          source: 'google',
          events: [
            event(),
            event({ id: 'evt-old', start: '2026-12-01T18:00:00.000Z', end: '2026-12-01T19:00:00.000Z' }),
          ],
        }
      },
    },
  )
  expect(response.status).toBe(200)
  const payload = await response.json()
  expect(payload.ok).toBe(true)
  expect(payload.connections).toEqual([
    { connectionId: CONNECTION, accountEmail: 'you@annotated.click', source: 'google', ok: true },
  ])
  expect(payload.events).toHaveLength(1)
  expect(payload.events[0].id).toBe('evt-1')
  expect(payload.events[0].meetingUrl).toBe('https://meet.google.com/abc-defg-hij')
  expect(payload.events[0].connectionId).toBe(CONNECTION)
  expect(payload.events[0].start).toBe(NOW + 60_000)
})

test('events outside the two minute lead window are not scheduled', async () => {
  const calls = []
  const report = await processConnectionTick({
    connection: { connection_id: CONNECTION, account_email: 'you@annotated.click' },
    policy: { kind: 'all', config: {} },
    eventsRaw: [event({ start: '2026-12-03T18:00:00.000Z', end: '2026-12-03T19:00:00.000Z' })],
    nowMs: NOW,
    scheduleBot: async () => {
      calls.push('scheduled')
      return { ok: true }
    },
  })
  expect(report.results[0].reason).toBe('before_lead')
  expect(report.results[0].scheduled).toBe(false)
  expect(calls).toEqual([])
})

test('per-event preference overrides the connection policy', async () => {
  const calls = []
  const report = await processConnectionTick({
    connection: { connection_id: CONNECTION, account_email: 'you@annotated.click' },
    policy: { kind: 'external_only', config: {} },
    eventsRaw: [
      event({ id: 'join-me', external: false }),
      event({ id: 'desk', external: true }),
      event({ id: 'quiet', external: true }),
    ],
    nowMs: NOW,
    preferences: { 'join-me': 'bot', desk: 'desktop', quiet: 'skip' },
    scheduleBot: async (_url, evt) => {
      calls.push(evt.id)
      return { ok: true }
    },
  })
  expect(report.results.map((row) => [row.eventId, row.reason])).toEqual([
    ['join-me', 'scheduled'],
    ['desk', 'preference_desktop'],
    ['quiet', 'preference_skip'],
  ])
  expect(calls).toEqual(['join-me'])
})

test('a scheduled event is not sent to the bot twice', async () => {
  const calls = []
  const store = storeWith({ kind: 'all', config: {} })
  const connection = await store.getConnection(CONNECTION)
  const first = await processConnectionTick({
    connection,
    policy: await store.getPolicy(CONNECTION),
    eventsRaw: [event()],
    nowMs: NOW,
    scheduleBot: async () => {
      calls.push('once')
      return { ok: true }
    },
    recordDispatch: store.recordDispatch.bind(store),
  })
  const second = await processConnectionTick({
    connection,
    policy: await store.getPolicy(CONNECTION),
    eventsRaw: [event()],
    nowMs: NOW,
    dispatched: await store.dispatchedEventIds(CONNECTION),
    scheduleBot: async () => {
      calls.push('twice')
      return { ok: true }
    },
  })
  expect(first.results[0].scheduled).toBe(true)
  expect(second.results[0].reason).toBe('already_scheduled')
  expect(calls).toEqual(['once'])
})

test('listUpcomingGoogleEvents refreshes a real token and maps Calendar API items', async () => {
  const calls = []
  const start = new Date(NOW + 90_000).toISOString()
  const listed = await listUpcomingGoogleEvents(
    { refresh_token_stub: '1//real-refresh-token' },
    {
      nowMs: NOW,
      env: { CRUNCHCALL_GOOGLE_CLIENT_SECRET: 'desktop-secret' },
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), body: init && init.body ? String(init.body) : '', auth: init?.headers?.Authorization || '' })
        if (String(url).includes('oauth2.googleapis.com')) {
          expect(String(init.body)).toContain('grant_type=refresh_token')
          expect(String(init.body)).toContain('client_secret=desktop-secret')
          expect(String(init.body)).toContain('client_id=333278308187-')
          return Response.json({ access_token: 'ya29.test', expires_in: 3600 })
        }
        return Response.json({
          items: [
            {
              id: 'g-1',
              status: 'confirmed',
              summary: 'Customer demo',
              start: { dateTime: start },
              end: { dateTime: new Date(NOW + 90_000 + 3_600_000).toISOString() },
              hangoutLink: 'https://meet.google.com/abc-defg-hij',
              organizer: { email: 'you@annotated.click' },
              attendees: [
                { email: 'you@annotated.click', self: true },
                { email: 'guest@customer.com' },
              ],
            },
            { id: 'gone', status: 'cancelled', summary: 'Old' },
          ],
        })
      },
    },
  )
  expect(listed.ok).toBe(true)
  expect(listed.source).toBe('google')
  expect(listed.events).toHaveLength(1)
  expect(listed.events[0].id).toBe('g-1')
  expect(listed.events[0].hangoutLink).toContain('meet.google.com')
  expect(calls[1].auth).toBe('Bearer ya29.test')
  expect(String(calls[1].url)).toContain('/calendars/primary/events')
  const normalized = normalizeEvent(listed.events[0])
  expect(normalized.external).toBe(true)
  expect(normalized.meetingUrl).toBe('https://meet.google.com/abc-defg-hij')
})

test('a stub refresh token does not call Google', async () => {
  let called = false
  const listed = await listUpcomingGoogleEvents(
    { refresh_token_stub: 'stub:desktop' },
    {
      fetchImpl: async () => {
        called = true
        return Response.json({})
      },
    },
  )
  expect(listed).toEqual({ ok: true, events: [], source: 'stub' })
  expect(called).toBe(false)
})

test('a real refresh token without the desktop client secret is not exchanged', async () => {
  const listed = await listUpcomingGoogleEvents({ refresh_token_stub: '1//real' }, { env: {} })
  expect(listed).toEqual({ ok: false, reason: 'google_unconfigured' })
})

test('invalid_grant asks the user to connect Google again', async () => {
  const listed = await listUpcomingGoogleEvents(
    { refresh_token_stub: '1//revoked' },
    {
      env: { GOOGLE_CLIENT_SECRET: 'desktop-secret' },
      fetchImpl: async () => Response.json({ error: 'invalid_grant' }, { status: 400 }),
    },
  )
  expect(listed.reason).toBe('google_reauth')
})

test('conference entry points become a meeting url', () => {
  const mapped = mapGoogleEvent({
    id: 'zoom-1',
    summary: 'Zoom',
    start: { dateTime: new Date(NOW + 60_000).toISOString() },
    end: { dateTime: new Date(NOW + 60_000 + 1800_000).toISOString() },
    conferenceData: { entryPoints: [{ entryPointType: 'video', uri: 'https://zoom.us/j/123456789' }] },
  })
  expect(normalizeEvent(mapped).meetingUrl).toBe('https://zoom.us/j/123456789')
})

test('worker lists Google and schedules only inside the lead window', async () => {
  const bodies = []
  const store = storeWith({ kind: 'all', config: {} })
  await store._setConnection(CONNECTION, {
    ...(await store.getConnection(CONNECTION)),
    refresh_token_stub: '1//live',
  })
  const soon = new Date(NOW + 60_000).toISOString()
  const later = new Date(NOW + 3_600_000).toISOString()
  const scheduled = []
  const response = await runCalendarBotWorker(
    {
      BOT_SCHEDULE_URL: 'https://project.supabase.co/functions/v1/bot',
      SUPABASE_URL: 'https://project.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service-key',
      CRUNCHCALL_GOOGLE_CLIENT_SECRET: 'desktop-secret',
    },
    {
      store,
      now: () => Math.floor(NOW / 1000),
      fetchImpl: async (url, init) => {
        const target = String(url)
        if (target.includes('oauth2.googleapis.com')) return Response.json({ access_token: 'ya29.worker' })
        if (target.includes('calendar/v3')) {
          return Response.json({
            items: [
              {
                id: 'soon',
                summary: 'Customer demo',
                start: { dateTime: soon },
                end: { dateTime: new Date(NOW + 60_000 + 1800_000).toISOString() },
                hangoutLink: 'https://meet.google.com/abc-defg-hij',
              },
              {
                id: 'later',
                summary: 'Tomorrow standup',
                start: { dateTime: later },
                end: { dateTime: new Date(NOW + 3_600_000 + 1800_000).toISOString() },
                hangoutLink: 'https://meet.google.com/zzz-yyyy-xxx',
              },
            ],
          })
        }
        if (target.includes('/auth/v1/admin/users/')) {
          return Response.json({ id: 'user-1', email: 'you@annotated.click' })
        }
        if (target.includes('/auth/v1/admin/generate_link')) {
          return Response.json({ hashed_token: 'hash_demo' })
        }
        if (target.includes('/auth/v1/verify')) {
          return Response.json({ access_token: 'pro-access-token' })
        }
        bodies.push(JSON.parse(init.body))
        scheduled.push(init.headers)
        return Response.json({ ok: true, jobId: 'job-1', meetingId: 'cloud-1' })
      },
    },
  )
  const payload = await response.json()
  expect(payload.ok).toBe(true)
  expect(payload.ticks[0].results.map((row) => [row.eventId, row.reason])).toEqual([
    ['soon', 'scheduled'],
    ['later', 'before_lead'],
  ])
  expect(bodies).toEqual([
    expect.objectContaining({
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      meetingId: 'soon',
      joinAt: soon,
    }),
  ])
  expect(scheduled[0].Authorization).toBe('Bearer pro-access-token')
  expect(JSON.stringify(bodies[0])).not.toContain('pro-access-token')
  expect(JSON.stringify(bodies[0])).not.toContain('service-key')
  expect(await store.dispatchedEventIds(CONNECTION)).toEqual(['soon'])
})

test('connect stores a refresh token and preferences are honored on the next tick', async () => {
  const store = createMemoryCalendarBot({
    users: { 'user-token': { id: 'user-1', email: 'you@annotated.click' } },
  })
  const connect = await handleCalendarBot(
    new Request('https://project.supabase.co/functions/v1/calendar-bot/api/calendar-bot/connect', {
      method: 'POST',
      headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: '1//from-desktop', accountEmail: 'you@annotated.click' }),
    }),
    {},
    { store },
  )
  const connected = await connect.json()
  expect(connected.ok).toBe(true)
  const connectionId = connected.connection.connectionId
  expect(connected.connection.accountEmail).toBe('you@annotated.click')
  expect(JSON.stringify(connected)).not.toContain('1//from-desktop')

  const saved = await handleCalendarBot(
    new Request('https://project.supabase.co/functions/v1/calendar-bot/api/calendar-bot/preferences', {
      method: 'PUT',
      headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' },
      body: JSON.stringify({ eventId: 'evt-http', preference: 'skip' }),
    }),
    {},
    { store },
  )
  expect((await saved.json()).preference).toBe('skip')

  const calls = []
  const tick = await handleCalendarBot(
    new Request('https://project.supabase.co/functions/v1/calendar-bot/api/calendar-bot/tick', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ connectionId, events: [event({ id: 'evt-http' })] }),
    }),
    {},
    {
      store,
      now: () => Math.floor(NOW / 1000),
      scheduleBot: async () => {
        calls.push('scheduled')
        return { ok: true }
      },
    },
  )
  const payload = await tick.json()
  expect(payload.ticks[0].results[0].reason).toBe('preference_skip')
  expect(calls).toEqual([])

  const status = await handleCalendarBot(
    new Request('https://project.supabase.co/functions/v1/calendar-bot/api/calendar-bot/status', {
      headers: { authorization: 'Bearer user-token' },
    }),
    {},
    { store },
  )
  expect((await status.json()).connected).toBe(true)
})

test('a live worker requires the cron secret when it is configured', async () => {
  const store = storeWith(null)
  const denied = await runCalendarBotWorker({ CALENDAR_BOT_CRON_SECRET: 'cron-secret' }, { store })
  expect(denied.status).toBe(401)
  const allowed = await handleCalendarBot(
    new Request('https://project.supabase.co/functions/v1/calendar-bot/api/calendar-bot/worker', {
      method: 'POST',
      headers: { 'x-calendar-bot-cron': 'cron-secret', 'content-type': 'application/json' },
      body: '{}',
    }),
    { CALENDAR_BOT_CRON_SECRET: 'cron-secret' },
    { store },
  )
  expect((await allowed.json()).ok).toBe(true)
})
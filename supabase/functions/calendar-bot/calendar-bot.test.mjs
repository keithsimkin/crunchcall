import { expect, test } from 'bun:test'
import { extractMeetingUrl, normalizeEvent } from './events.mjs'
import { shouldScheduleBot } from './policies.mjs'
import { createMemoryCalendarBot } from './store.mjs'
import { calendarBotPath, handleCalendarBot, processConnectionTick } from './worker.mjs'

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
    start: '2026-12-03T18:00:00.000Z',
    end: '2026-12-03T19:00:00.000Z',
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
import { listUpcomingCalendarEvents, listUpcomingGoogleEvents } from './google.mjs'

const GOOGLE_ENV = { GOOGLE_CALENDAR_CLIENT_ID: 'g-id', GOOGLE_CALENDAR_CLIENT_SECRET: 'g-secret' }

function fakeGoogleFetch(calls) {
  return async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).includes('oauth2.googleapis.com/token')) {
      return Response.json({ access_token: 'ya29.test', expires_in: 3600 })
    }
    if (String(url).includes('googleapis.com/calendar')) {
      return Response.json({
        items: [
          {
            id: 'g-evt-1',
            summary: 'Customer demo',
            start: { dateTime: '2026-12-03T18:00:00Z' },
            end: { dateTime: '2026-12-03T19:00:00Z' },
            hangoutLink: 'https://meet.google.com/abc-defg-hij',
            organizer: { email: 'you@annotated.click' },
            attendees: [{ email: 'maya@customer.example', self: false }],
          },
        ],
      })
    }
    throw new Error(`unexpected fetch: ${url}`)
  }
}

test('google refresh exchange lists upcoming events', async () => {
  const calls = []
  const result = await listUpcomingGoogleEvents(
    { refresh_token_stub: 'real-refresh-token', provider: 'google' },
    { env: GOOGLE_ENV, fetchImpl: fakeGoogleFetch(calls), nowMs: NOW },
  )
  expect(result.ok).toBe(true)
  expect(result.source).toBe('google')
  expect(result.events).toHaveLength(1)
  expect(result.events[0].summary).toBe('Customer demo')
  expect(calls[0].url).toContain('oauth2.googleapis.com/token')
  expect(String(calls[0].init.body)).toContain('refresh_token=real-refresh-token')
})

test('stub refresh token keeps empty demo behavior', async () => {
  const result = await listUpcomingGoogleEvents({ refresh_token_stub: 'stub:desktop' }, { env: GOOGLE_ENV })
  expect(result).toEqual({ ok: true, events: [], source: 'stub' })
})

test('missing google client env is a typed failure, not empty success', async () => {
  const result = await listUpcomingGoogleEvents({ refresh_token_stub: 'real-token' }, { env: {} })
  expect(result.ok).toBe(false)
  expect(result.reason).toBe('google_not_configured')
})

test('outlook provider dispatches to Microsoft Graph calendarview', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).includes('login.microsoftonline.com')) {
      return Response.json({ access_token: 'ms-test', expires_in: 3600 })
    }
    return Response.json({
      value: [
        {
          id: 'ms-1',
          subject: 'Zoom review',
          start: { dateTime: '2026-12-03T18:00:00.0000000' },
          end: { dateTime: '2026-12-03T19:00:00.0000000' },
          onlineMeeting: { joinUrl: 'https://teams.microsoft.com/l/meetup-join/abc' },
          organizer: { emailAddress: { address: 'you@annotated.click' } },
          attendees: [{ emailAddress: { address: 'jon@customer.example' } }],
        },
      ],
    })
  }
  const result = await listUpcomingCalendarEvents(
    { refresh_token_stub: 'ms-refresh', provider: 'outlook' },
    { env: { MICROSOFT_CLIENT_ID: 'ms-id', MICROSOFT_CLIENT_SECRET: 'ms-secret' }, fetchImpl, nowMs: NOW },
  )
  expect(result.ok).toBe(true)
  expect(result.source).toBe('outlook')
  expect(result.events[0].summary).toBe('Zoom review')
  expect(calls.some((c) => c.url.includes('graph.microsoft.com/v1.0/me/calendarview'))).toBe(true)
})

import { expect, test } from 'bun:test'
import { calendarBotRoot, readAutoJoinStatus, registerAutoJoin, saveBotPreference } from './calendar-auto-join.cjs'

const env = { VITE_SUPABASE_URL: 'https://project.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon' }

test('calendar bot root uses the explicit function url when set', () => {
  expect(calendarBotRoot({ CRUNCHCALL_CALENDAR_BOT_URL: 'https://edge.example/calendar-bot/' }, '')).toBe(
    'https://edge.example/calendar-bot',
  )
  expect(calendarBotRoot(env, env.VITE_SUPABASE_URL)).toBe('https://project.supabase.co/functions/v1/calendar-bot')
})

test('registerAutoJoin posts the refresh token and does not return it', async () => {
  const calls = []
  const result = await registerAutoJoin({
    env,
    supabaseUrl: env.VITE_SUPABASE_URL,
    anonKey: 'anon',
    accessToken: 'user-token',
    refreshToken: '1//desktop-refresh',
    accountEmail: 'you@annotated.click',
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(init.body), authorization: init.headers.Authorization })
      return Response.json({
        ok: true,
        connection: { connectionId: 'conn-1', accountEmail: 'you@annotated.click', provider: 'google', enabled: true },
      })
    },
  })
  expect(result).toEqual({ ok: true, connectionId: 'conn-1', accountEmail: 'you@annotated.click' })
  expect(calls[0].url).toBe('https://project.supabase.co/functions/v1/calendar-bot/api/calendar-bot/connect')
  expect(calls[0].authorization).toBe('Bearer user-token')
  expect(calls[0].body.refreshToken).toBe('1//desktop-refresh')
  expect(JSON.stringify(result)).not.toContain('desktop-refresh')
})

test('status and preference calls talk to the signed-in user routes', async () => {
  const seen = []
  const fetchImpl = async (url, init) => {
    seen.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(init.body) : null })
    if (String(url).endsWith('/status')) {
      return Response.json({
        ok: true,
        connected: true,
        connections: [{ connectionId: 'conn-1', accountEmail: 'you@annotated.click' }],
      })
    }
    return Response.json({ ok: true, eventId: 'evt-1', preference: 'desktop' })
  }
  const status = await readAutoJoinStatus({
    env,
    supabaseUrl: env.VITE_SUPABASE_URL,
    anonKey: 'anon',
    accessToken: 'user-token',
    fetchImpl,
  })
  const saved = await saveBotPreference({
    env,
    supabaseUrl: env.VITE_SUPABASE_URL,
    anonKey: 'anon',
    accessToken: 'user-token',
    eventId: 'evt-1',
    preference: 'desktop',
    fetchImpl,
  })
  expect(status).toEqual({ ok: true, connected: true, accountEmail: 'you@annotated.click', connectionId: 'conn-1' })
  expect(saved).toEqual({ ok: true, eventId: 'evt-1', preference: 'desktop' })
  expect(seen.map((call) => call.method)).toEqual(['GET', 'PUT'])
  expect(seen[1].body).toEqual({ eventId: 'evt-1', preference: 'desktop' })
})

test('auto-join stays quiet when the desktop session is missing', async () => {
  const status = await readAutoJoinStatus({ env, supabaseUrl: env.VITE_SUPABASE_URL, anonKey: 'anon', accessToken: '' })
  expect(status.connected).toBe(false)
  const saved = await registerAutoJoin({
    env,
    supabaseUrl: env.VITE_SUPABASE_URL,
    anonKey: 'anon',
    accessToken: '',
    refreshToken: '1//x',
    accountEmail: 'you@annotated.click',
  })
  expect(saved.ok).toBe(false)
})

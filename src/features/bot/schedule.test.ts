import { expect, test } from 'bun:test'
import { meetingLinkPlatform, scheduleMeetingBot } from './schedule'

test('meetingLinkPlatform accepts Meet, Zoom, and Teams https links', () => {
  expect(meetingLinkPlatform('https://meet.google.com/abc-defg-hij')).toBe('meet')
  expect(meetingLinkPlatform('https://us02web.zoom.us/j/123456789?pwd=abc')).toBe('zoom')
  expect(meetingLinkPlatform('https://teams.microsoft.com/l/meetup-join/19%3ameeting')).toBe('teams')
  expect(meetingLinkPlatform('https://teams.live.com/meet/123')).toBe('teams')
  expect(meetingLinkPlatform('http://zoom.us/j/1')).toBe('')
  expect(meetingLinkPlatform('https://example.com/meet')).toBe('')
})

test('scheduleMeetingBot posts the link with the account token', async () => {
  const original = globalThis.fetch
  let seen: { url: string; authorization: string; body: string } | null = null
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    seen = {
      url: String(url),
      authorization: new Headers(init?.headers).get('authorization') || '',
      body: String(init?.body || ''),
    }
    return Response.json({
      ok: true,
      jobId: 'job_1',
      recallBotId: 'bot_1',
      meetingId: 'meet_1',
      status: 'scheduled',
    })
  }) as typeof fetch
  try {
    const result = await scheduleMeetingBot('pro-token', ' https://zoom.us/j/555 ')
    expect(result).toEqual({
      ok: true,
      jobId: 'job_1',
      recallBotId: 'bot_1',
      meetingId: 'meet_1',
      status: 'scheduled',
    })
    expect(seen?.url).toBe('https://annotated.click/api/bot/schedule')
    expect(seen?.authorization).toBe('Bearer pro-token')
    expect(JSON.parse(seen?.body || '{}')).toEqual({ meetingUrl: 'https://zoom.us/j/555' })
  } finally {
    globalThis.fetch = original
  }
})

test('scheduleMeetingBot explains a missing Pro subscription', async () => {
  const original = globalThis.fetch
  globalThis.fetch = (async () => Response.json({ ok: false, reason: 'entitlement' }, { status: 403 })) as typeof fetch
  try {
    const result = await scheduleMeetingBot('token', 'https://meet.google.com/abc-defg-hij')
    expect(result).toEqual({
      ok: false,
      message: 'A Pro subscription is required to send a meeting bot.',
    })
  } finally {
    globalThis.fetch = original
  }
})

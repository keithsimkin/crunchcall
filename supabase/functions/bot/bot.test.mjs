import crypto from 'node:crypto'
import { expect, test } from 'bun:test'
import {
  createRecallClient,
  meetingPlatform,
  meetingStatusForBotCode,
  normalizeRecallTranscript,
  parseRecallStatusWebhook,
  shouldPullTranscript,
} from './recall.mjs'
import { createMemoryBotJobs, handleBot } from './worker.mjs'

const NOW = 1_780_000_000
const WEBHOOK_SECRET = `whsec_${Buffer.from('recall-webhook-secret').toString('base64')}`
const PRO_TOKEN = 'pro-token'

function env(overrides = {}) {
  return {
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
    RECALL_API_KEY: 'recall_test_key',
    RECALL_API_BASE: 'https://api.recall.ai/api/v1',
    RECALL_WEBHOOK_SECRET: WEBHOOK_SECRET,
    ...overrides,
  }
}

function proStore(extraUsers = {}) {
  return createMemoryBotJobs([], {
    users: {
      [PRO_TOKEN]: { id: 'user_1', email: 'buyer@example.com', bot: true },
      ...extraUsers,
    },
  })
}

function signWebhook(body) {
  const id = 'msg_bot'
  const raw = Buffer.from('recall-webhook-secret')
  const mac = crypto.createHmac('sha256', raw).update(`${id}.${NOW}.${body}`).digest('base64')
  return { 'svix-id': id, 'svix-timestamp': String(NOW), 'svix-signature': `v1,${mac}` }
}

function statusWebhook(botId, code = 'bot.in_call_recording', event = code) {
  return JSON.stringify({
    event,
    data: {
      data: { code, sub_code: null, updated_at: '2026-12-03T12:00:00Z' },
      bot: { id: botId, metadata: {} },
    },
  })
}

function scheduleRequest(body, token = PRO_TOKEN) {
  return new Request('https://annotated.click/api/bot/schedule', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  })
}

test('meeting platform and status mapping', () => {
  expect(meetingPlatform('https://meet.google.com/abc-defg-hij')).toBe('meet')
  expect(meetingPlatform('https://us02web.zoom.us/j/123')).toBe('zoom')
  expect(meetingPlatform('https://teams.live.com/meet/abc')).toBe('teams')
  expect(meetingPlatform('https://example.com/call')).toBe('')
  expect(meetingPlatform('http://zoom.us/j/1')).toBe('')
  expect(meetingStatusForBotCode('joining_call')).toBe('live')
  expect(meetingStatusForBotCode('bot.in_call_recording')).toBe('live')
  expect(meetingStatusForBotCode('done')).toBe('processing')
  expect(meetingStatusForBotCode('fatal')).toBe('failed')
  expect(shouldPullTranscript('done', 'bot.done')).toBe(true)
  expect(shouldPullTranscript('in_call_recording', 'bot.in_call_recording')).toBe(false)
  expect(shouldPullTranscript('call_ended', 'bot.call_ended')).toBe(false)
})

test('normalizeRecallTranscript accepts speaker words and participant timestamps', () => {
  const rows = normalizeRecallTranscript([
    {
      speaker: 'Ada',
      words: [
        { text: 'Hello', start_timestamp: 0.2, end_timestamp: 0.8 },
        { text: 'team', start_timestamp: 0.9, end_timestamp: 1.2 },
      ],
    },
    {
      participant: { name: 'Grace' },
      words: [{ text: 'Thanks', start_timestamp: { relative: 2.5 }, end_timestamp: { relative: 3 } }],
    },
  ])
  expect(rows).toEqual([
    {
      speaker: 'Ada',
      text: 'Hello team',
      startedAt: 200,
      endedAt: 1200,
      seq: 0,
      clientId: 'recall-0000',
    },
    {
      speaker: 'Grace',
      text: 'Thanks',
      startedAt: 2500,
      endedAt: 3000,
      seq: 1,
      clientId: 'recall-0001',
    },
  ])
})

test('schedule and webhook happy path with mocked Recall and store', async () => {
  const store = proStore()
  let recallRequest
  const recall = {
    async scheduleBot({ meetingUrl, metadata }) {
      recallRequest = { meetingUrl, metadata }
      return { botId: 'recall_bot_abc123', raw: { id: 'recall_bot_abc123' } }
    },
  }

  const scheduled = await handleBot(
    scheduleRequest({
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      meetingId: 'meet_1',
      workspaceId: 'ws_1',
    }),
    env(),
    { store, recall, now: () => NOW },
  )
  const payload = await scheduled.json()
  expect(payload).toEqual({
    ok: true,
    jobId: 'job_1',
    recallBotId: 'recall_bot_abc123',
    meetingId: 'meet_1',
    workspaceId: 'ws_1',
    status: 'scheduled',
  })
  expect(recallRequest.meetingUrl).toBe('https://meet.google.com/abc-defg-hij')
  expect(recallRequest.metadata).toEqual({ meetingId: 'meet_1', workspaceId: 'ws_1', userId: 'user_1' })
  expect(store.meeting('meet_1').status).toBe('draft')

  const hookBody = statusWebhook('recall_bot_abc123')
  const hooked = await handleBot(
    new Request('https://annotated.click/api/bot/webhook', {
      method: 'POST',
      headers: signWebhook(hookBody),
      body: hookBody,
    }),
    env(),
    { store, now: () => NOW },
  )
  expect(hooked.status).toBe(200)
  expect(await hooked.text()).toBe('ok')
  expect(store.get('recall_bot_abc123').statusCode).toBe('bot.in_call_recording')
  expect(store.meeting('meet_1').status).toBe('live')
})

test('schedule returns 503 when RECALL_API_KEY is missing', async () => {
  const response = await handleBot(
    scheduleRequest({ meetingUrl: 'https://zoom.us/j/123456789' }),
    env({ RECALL_API_KEY: '' }),
    { store: proStore() },
  )
  expect(response.status).toBe(503)
  expect(await response.json()).toMatchObject({ ok: false, reason: 'unconfigured' })
})

test('schedule requires a signed-in Pro account', async () => {
  const store = proStore({
    'unlock-token': { id: 'user_2', email: 'unlock@example.com', bot: false },
    'expired-token': { id: 'user_3', email: 'old@example.com', bot: true, periodEnd: NOW - 10 },
  })
  const missing = await handleBot(
    scheduleRequest({ meetingUrl: 'https://zoom.us/j/123456789' }, ''),
    env(),
    { store, now: () => NOW },
  )
  expect(missing.status).toBe(401)
  expect(await missing.json()).toMatchObject({ ok: false, reason: 'auth' })

  const unlock = await handleBot(
    scheduleRequest({ meetingUrl: 'https://zoom.us/j/123456789' }, 'unlock-token'),
    env(),
    { store, now: () => NOW },
  )
  expect(unlock.status).toBe(403)
  expect(await unlock.json()).toMatchObject({ ok: false, reason: 'entitlement' })

  const expired = await handleBot(
    scheduleRequest({ meetingUrl: 'https://zoom.us/j/123456789' }, 'expired-token'),
    env(),
    { store, now: () => NOW },
  )
  expect(expired.status).toBe(403)
})

test('schedule rejects links that are not Meet, Zoom, or Teams', async () => {
  const response = await handleBot(
    scheduleRequest({ meetingUrl: 'https://example.com/meet' }),
    env(),
    { store: proStore(), now: () => NOW },
  )
  expect(response.status).toBe(400)
  expect(await response.json()).toMatchObject({ ok: false, reason: 'meeting_url' })
})

test('schedule posts meeting metadata to Recall and maps pool exhaustion', async () => {
  const store = proStore()
  let body
  const fetchImpl = async (url, init) => {
    body = JSON.parse(init.body)
    return Response.json({ detail: 'pool' }, { status: 507 })
  }
  const response = await handleBot(
    scheduleRequest({ meetingUrl: 'https://teams.microsoft.com/l/meetup-join/19:meeting' }),
    env(),
    { store, fetchImpl, now: () => NOW },
  )
  expect(response.status).toBe(503)
  expect(await response.json()).toMatchObject({ ok: false, reason: 'pool_exhausted' })
  expect(body.meeting_url).toBe('https://teams.microsoft.com/l/meetup-join/19:meeting')
  expect(body.bot_name).toBe('Annotated')
  expect(body.metadata.userId).toBe('user_1')
  expect(body.recording_config.transcript.provider.recallai_streaming.language_code).toBe('en')
  expect(store.meeting(body.metadata.meetingId).status).toBe('failed')
})

test('joining, fatal, and legacy status webhooks update the meeting', async () => {
  const store = proStore()
  const recall = {
    async scheduleBot() {
      return { botId: 'recall_bot_life', raw: { id: 'recall_bot_life' } }
    },
  }
  await handleBot(
    scheduleRequest({ meetingUrl: 'https://zoom.us/j/999', meetingId: 'meet_life', workspaceId: 'ws_1' }),
    env(),
    { store, recall, now: () => NOW },
  )

  const joining = JSON.stringify({
    event: 'bot.status_change',
    data: {
      bot_id: 'recall_bot_life',
      status: { code: 'joining_call', sub_code: null, created_at: '2026-12-03T12:00:00Z' },
    },
  })
  const joined = await handleBot(
    new Request('https://annotated.click/api/bot/webhook', {
      method: 'POST',
      headers: signWebhook(joining),
      body: joining,
    }),
    env(),
    { store, now: () => NOW },
  )
  expect(joined.status).toBe(200)
  expect(store.get('recall_bot_life').statusCode).toBe('joining_call')
  expect(store.meeting('meet_life').status).toBe('live')

  const fatalBody = statusWebhook('recall_bot_life', 'fatal', 'bot.fatal')
  const fatal = await handleBot(
    new Request('https://annotated.click/api/bot/webhook', {
      method: 'POST',
      headers: signWebhook(fatalBody),
      body: fatalBody,
    }),
    env(),
    { store, now: () => NOW },
  )
  expect(fatal.status).toBe(200)
  expect(store.meeting('meet_life').status).toBe('failed')
  expect(parseRecallStatusWebhook(joining)).toMatchObject({ ok: true, botId: 'recall_bot_life', code: 'joining_call' })
})

test('done webhook pulls a mocked transcript into utterances and marks the meeting ready', async () => {
  const store = proStore()
  const fetchImpl = async (url, init) => {
    const href = String(url)
    if (href.endsWith('/bot/') && init && init.method === 'POST') {
      return Response.json({ id: 'recall_bot_done' }, { status: 201 })
    }
    if (href.endsWith('/transcript/')) {
      return Response.json([
        {
          speaker: 'Ada',
          words: [
            { text: 'Hello', start_timestamp: 0.2, end_timestamp: 0.8 },
            { text: 'team', start_timestamp: 0.9, end_timestamp: 1.2 },
          ],
        },
      ])
    }
    throw new Error(`unexpected fetch: ${href}`)
  }
  const scheduled = await handleBot(
    scheduleRequest({ meetingUrl: 'https://meet.google.com/abc-defg-hij', meetingId: 'meet_done', workspaceId: 'ws_1' }),
    env(),
    { store, fetchImpl, now: () => NOW },
  )
  expect(scheduled.status).toBe(200)

  const hookBody = statusWebhook('recall_bot_done', 'done', 'bot.done')
  const hooked = await handleBot(
    new Request('https://annotated.click/api/bot/webhook', {
      method: 'POST',
      headers: signWebhook(hookBody),
      body: hookBody,
    }),
    env(),
    { store, fetchImpl, now: () => NOW },
  )
  expect(hooked.status).toBe(200)
  const meeting = store.meeting('meet_done')
  expect(meeting.status).toBe('ready')
  expect(meeting.ended).toBe(true)
  expect(meeting.utterances.map((line) => line.text)).toEqual(['Hello team'])
  expect(meeting.preview).toBe('Hello team')
})

test('done webhook requests async transcription when Recall has no transcript yet', async () => {
  const store = proStore()
  const calls = []
  const fetchImpl = async (url, init) => {
    const href = String(url)
    calls.push(`${init && init.method ? init.method : 'GET'} ${href}`)
    if (href.endsWith('/bot/') && init && init.method === 'POST') {
      return Response.json({ id: 'recall_bot_wait' }, { status: 201 })
    }
    if (href.endsWith('/transcript/')) return Response.json({ detail: 'missing' }, { status: 404 })
    if (href.endsWith('/bot/recall_bot_wait/')) {
      return Response.json({ id: 'recall_bot_wait', recordings: [{ id: 'rec_1', media_shortcuts: {} }] })
    }
    if (href.endsWith('/recording/rec_1/create_transcript/') && init && init.method === 'POST') {
      return Response.json({ id: 'tr_1' }, { status: 201 })
    }
    throw new Error(`unexpected fetch: ${href}`)
  }
  await handleBot(
    scheduleRequest({ meetingUrl: 'https://zoom.us/j/42', meetingId: 'meet_wait', workspaceId: 'ws_1' }),
    env(),
    { store, fetchImpl, now: () => NOW },
  )
  const hookBody = statusWebhook('recall_bot_wait', 'done', 'bot.done')
  const hooked = await handleBot(
    new Request('https://annotated.click/api/bot/webhook', {
      method: 'POST',
      headers: signWebhook(hookBody),
      body: hookBody,
    }),
    env(),
    { store, fetchImpl, now: () => NOW },
  )
  expect(hooked.status).toBe(200)
  expect(store.meeting('meet_wait').status).toBe('processing')
  expect(calls.some((line) => line.includes('/recording/rec_1/create_transcript/'))).toBe(true)
})

test('transcript.done webhook stores a downloadable transcript', async () => {
  const store = createMemoryBotJobs([
    { recallBotId: 'recall_bot_file', meetingId: 'meet_file', workspaceId: 'ws_1', statusCode: 'processing' },
  ])
  const fetchImpl = async (url) => {
    const href = String(url)
    if (href.endsWith('/transcript/')) return Response.json({ detail: 'missing' }, { status: 404 })
    if (href.endsWith('/bot/recall_bot_file/')) {
      return Response.json({
        id: 'recall_bot_file',
        recordings: [
          {
            id: 'rec_9',
            media_shortcuts: {
              transcript: { status: { code: 'done' }, data: { download_url: 'https://files.recall.ai/tr.json' } },
            },
          },
        ],
      })
    }
    if (href === 'https://files.recall.ai/tr.json') {
      return Response.json([{ speaker: 'Lin', text: 'Shipped the bot.' }])
    }
    throw new Error(`unexpected fetch: ${href}`)
  }
  const hookBody = statusWebhook('recall_bot_file', 'done', 'transcript.done')
  const hooked = await handleBot(
    new Request('https://annotated.click/api/bot/webhook', {
      method: 'POST',
      headers: signWebhook(hookBody),
      body: hookBody,
    }),
    env(),
    { store, fetchImpl, now: () => NOW },
  )
  expect(hooked.status).toBe(200)
  expect(store.meeting('meet_file').status).toBe('ready')
  expect(store.meeting('meet_file').utterances[0].text).toBe('Shipped the bot.')
})

test('webhook rejects a bad signature and ignores an unknown bot', async () => {
  const store = proStore()
  const bad = await handleBot(
    new Request('https://annotated.click/api/bot/webhook', {
      method: 'POST',
      headers: { 'svix-id': 'msg_bot', 'svix-timestamp': String(NOW), 'svix-signature': 'v1,nope' },
      body: statusWebhook('missing'),
    }),
    env(),
    { store, now: () => NOW },
  )
  expect(bad.status).toBe(400)

  const unknownBody = statusWebhook('missing-bot', 'joining_call', 'bot.joining_call')
  const unknown = await handleBot(
    new Request('https://annotated.click/api/bot/webhook', {
      method: 'POST',
      headers: signWebhook(unknownBody),
      body: unknownBody,
    }),
    env(),
    { store, now: () => NOW },
  )
  expect(unknown.status).toBe(200)
  expect(await unknown.text()).toBe('ok')
})

test('createRecallClient does not send the API token to a non-Recall download host', async () => {
  let downloadAuth = 'unset'
  const client = createRecallClient({
    apiKey: 'recall_test_key',
    baseUrl: 'https://api.recall.ai/api/v1',
    fetchImpl: async (url, init) => {
      const href = String(url)
      if (href.endsWith('/transcript/')) return Response.json({}, { status: 404 })
      if (href.endsWith('/bot/bot_dl/')) {
        return Response.json({
          recordings: [
            {
              id: 'rec',
              media_shortcuts: {
                transcript: { status: { code: 'done' }, data: { download_url: 'https://cdn.example/tr.json' } },
              },
            },
          ],
        })
      }
      downloadAuth = new Headers(init && init.headers).get('authorization') || ''
      return Response.json([{ speaker: 'Ada', text: 'Hi' }])
    },
  })
  const transcript = await client.fetchTranscript('bot_dl')
  expect(downloadAuth).toBe('')
  expect(transcript.utterances[0].text).toBe('Hi')
})

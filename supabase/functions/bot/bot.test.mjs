import crypto from 'node:crypto'
import { expect, test } from 'bun:test'
import { createMemoryBotJobs, handleBot } from './worker.mjs'

const NOW = 1_780_000_000
const WEBHOOK_SECRET = `whsec_${Buffer.from('recall-webhook-secret').toString('base64')}`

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

function signWebhook(body) {
  const id = 'msg_bot'
  const raw = Buffer.from('recall-webhook-secret')
  const mac = crypto.createHmac('sha256', raw).update(`${id}.${NOW}.${body}`).digest('base64')
  return { 'svix-id': id, 'svix-timestamp': String(NOW), 'svix-signature': `v1,${mac}` }
}

function statusWebhook(botId, code = 'bot.in_call_recording') {
  return JSON.stringify({
    event: code,
    data: {
      data: { code, sub_code: null, updated_at: '2026-12-03T12:00:00Z' },
      bot: { id: botId, metadata: {} },
    },
  })
}

test('schedule and webhook happy path with mocked Recall and store', async () => {
  const store = createMemoryBotJobs()
  let recallRequest
  const fetchImpl = async (url, init) => {
    if (String(url).includes('recall.ai')) {
      recallRequest = { url, body: JSON.parse(init.body) }
      return Response.json({ id: 'recall_bot_abc123' }, { status: 201 })
    }
    throw new Error(`unexpected fetch: ${url}`)
  }
  const recall = {
    async scheduleBot({ meetingUrl, metadata }) {
      recallRequest = { meetingUrl, metadata }
      return { botId: 'recall_bot_abc123', raw: { id: 'recall_bot_abc123' } }
    },
  }

  const scheduled = await handleBot(
    new Request('https://annotated.click/api/bot/schedule', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        meetingUrl: 'https://meet.google.com/abc-defg-hij',
        meetingId: 'meet_1',
        workspaceId: 'ws_1',
      }),
    }),
    env(),
    { store, fetchImpl, recall, now: () => NOW },
  )
  const payload = await scheduled.json()
  expect(payload).toEqual({
    ok: true,
    jobId: 'job_1',
    recallBotId: 'recall_bot_abc123',
    status: 'scheduled',
  })
  expect(recallRequest.meetingUrl).toBe('https://meet.google.com/abc-defg-hij')
  expect(recallRequest.metadata).toEqual({ meetingId: 'meet_1', workspaceId: 'ws_1' })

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
})

test('schedule returns 503 when RECALL_API_KEY is missing', async () => {
  const response = await handleBot(
    new Request('https://annotated.click/api/bot/schedule', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ meetingUrl: 'https://zoom.us/j/123456789' }),
    }),
    env({ RECALL_API_KEY: '' }),
    { store: createMemoryBotJobs() },
  )
  expect(response.status).toBe(503)
  expect(await response.json()).toMatchObject({ ok: false, reason: 'unconfigured' })
})
test('bot.done webhook ingests transcript into a ready meeting', async () => {
  const store = createMemoryBotJobs()
  const recall = {
    async scheduleBot() {
      return { botId: 'recall_bot_done', raw: { id: 'recall_bot_done' } }
    },
    async getTranscript() {
      return {
        transcript: {
          segments: [
            { speaker_name: 'Maya', start_time: 0, end_time: 4, text: 'We will send the revised deck Friday.' },
            { speaker_name: 'Jon', start_time: 5, end_time: 9, text: 'I will own the pricing follow-up tomorrow.' },
          ],
        },
      }
    },
  }
  const scheduled = await handleBot(
    new Request('https://annotated.click/api/bot/schedule', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ meetingUrl: 'https://meet.google.com/abc-defg-hij', title: 'Customer demo', workspaceId: 'ws_1' }),
    }),
    env(),
    { store, recall, now: () => NOW },
  )
  expect(scheduled.status).toBe(200)

  const hookBody = statusWebhook('recall_bot_done', 'bot.done')
  const hooked = await handleBot(
    new Request('https://annotated.click/api/bot/webhook', {
      method: 'POST',
      headers: signWebhook(hookBody),
      body: hookBody,
    }),
    env(),
    { store, recall, now: () => NOW },
  )
  expect(hooked.status).toBe(200)
  const imported = store.getImportedMeeting('recall_bot_done')
  expect(imported).not.toBeNull()
  expect(imported.title).toBe('Customer demo')
  expect(imported.utterances).toHaveLength(2)
  expect(imported.utterances[0].speaker).toBe('Maya')
  expect(imported.notes.summary).toContain('revised deck')
  expect(imported.actionItems.length).toBeGreaterThan(0)
})

test('manual ingest endpoint returns the meeting id', async () => {
  const store = createMemoryBotJobs()
  const recall = {
    async scheduleBot() {
      return { botId: 'recall_bot_manual', raw: { id: 'recall_bot_manual' } }
    },
    async getTranscript() {
      return { utterances: [{ speaker: 'Sam', text: 'Next step: send the summary today.', start_time: 1 }] }
    },
  }
  await handleBot(
    new Request('https://annotated.click/api/bot/schedule', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ meetingUrl: 'https://zoom.us/j/123456789', workspaceId: 'ws_1' }),
    }),
    env(),
    { store, recall, now: () => NOW },
  )
  const ingested = await handleBot(
    new Request('https://annotated.click/api/bot/ingest', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ botId: 'recall_bot_manual' }),
    }),
    env(),
    { store, recall, now: () => NOW },
  )
  expect(ingested.status).toBe(200)
  const payload = await ingested.json()
  expect(payload.ok).toBe(true)
  expect(payload.utteranceCount).toBe(1)
})

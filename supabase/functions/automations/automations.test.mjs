import { expect, test } from 'bun:test'
import { sendSummary as webhookSend } from './connectors/webhook.mjs'
import { matchesConditions, ruleMatchesMeeting } from './rules.mjs'
import { createMemoryAutomations, handleAutomations } from './worker.mjs'

const baseRule = {
  version: 1,
  trigger: { type: 'meeting_ready' },
  conditions: {
    match: 'all',
    clauses: [{ field: 'title', op: 'contains', value: 'Q4' }],
  },
  actions: [{ connector: 'webhook' }],
}

const meeting = {
  id: 'mtg_1',
  title: 'Q4 planning sync',
  summary: 'We locked scope.',
  actionItems: [{ id: 'a1', text: 'Send deck' }],
  tags: ['sales'],
}

test('ruleMatchesMeeting honors title contains conditions', () => {
  expect(ruleMatchesMeeting({ enabled: true, rule: baseRule }, meeting)).toBe(true)
  expect(
    ruleMatchesMeeting({ enabled: true, rule: baseRule }, { ...meeting, title: 'Daily standup' }),
  ).toBe(false)
})

test('matchesConditions supports any mode and action item flag', () => {
  const conditions = {
    match: 'any',
    clauses: [
      { field: 'has_action_items', op: 'eq', value: true },
      { field: 'tag', op: 'contains', value: 'legal' },
    ],
  }
  expect(matchesConditions(meeting, conditions)).toBe(true)
  expect(matchesConditions({ ...meeting, actionItems: [] }, conditions)).toBe(false)
})

test('webhook connector POSTs JSON when url configured', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: init.body })
    return new Response('ok', { status: 200 })
  }
  const result = await webhookSend(
    meeting,
  { id: 'int_1', provider: 'webhook', config: { webhookUrl: 'https://hooks.example/post' }, credentialsEncrypted: null },
    {},
    { fetchImpl },
  )
  expect(result.status).toBe('ok')
  expect(calls).toHaveLength(1)
  expect(calls[0].url).toBe('https://hooks.example/post')
  const payload = JSON.parse(calls[0].body)
  expect(payload.event).toBe('meeting.summary')
  expect(payload.meeting.id).toBe('mtg_1')
})

test('webhook skips without url', async () => {
  const result = await webhookSend(meeting, { id: 'int_1', provider: 'webhook', config: {}, credentialsEncrypted: null })
  expect(result.status).toBe('skipped')
})

test('POST /api/automations/run executes matched webhook rule', async () => {
  const store = createMemoryAutomations({
    rules: [
      {
        id: 'rule_1',
        userId: 'user_1',
        name: 'Push summary',
        enabled: true,
        rule: {
          version: 1,
          trigger: { type: 'meeting_ready' },
          actions: [{ connector: 'webhook' }],
        },
      },
    ],
  })
  store.seedIntegration({
    userId: 'user_1',
    provider: 'webhook',
    config: { webhookUrl: 'https://hooks.example/run' },
    credentialsEncrypted: null,
  })
  const calls = []
  const response = await handleAutomations(
    new Request('https://example.supabase.co/functions/v1/automations/api/automations/run', {
      method: 'POST',
      headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' },
      body: JSON.stringify({
        meetingId: 'mtg_1',
        meeting: { id: 'mtg_1', title: 'Demo', summary: 'Notes' },
      }),
    }),
    {},
    {
      store,
      fetchImpl: async (url, init) => {
        if (url === 'https://hooks.example/run') {
          calls.push(init.body)
          return new Response('ok', { status: 200 })
        }
        return Response.json({})
      },
    },
  )
  const body = await response.json()
  expect(body.ok).toBe(true)
  expect(body.executions).toHaveLength(1)
  expect(body.executions[0].status).toBe('ok')
  expect(calls).toHaveLength(1)
})
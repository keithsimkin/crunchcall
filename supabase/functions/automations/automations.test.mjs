import { expect, test } from 'bun:test'
import { sendSummary as ashbySend } from './connectors/ashby.mjs'
import { sendSummary as folkSend } from './connectors/folk.mjs'
import { sendSummary as hubspotSend } from './connectors/hubspot.mjs'
import { sendSummary as intercomSend } from './connectors/intercom.mjs'
import { sendSummary as linearSend } from './connectors/linear.mjs'
import { sendSummary as notionSend } from './connectors/notion.mjs'
import { sendSummary as plainSend } from './connectors/plain.mjs'
import { sendSummary as posthogSend } from './connectors/posthog.mjs'
import { sendSummary as slackSend } from './connectors/slack.mjs'
import { sendSummary as webhookSend } from './connectors/webhook.mjs'
import { encryptSecret, openCredentials } from './secrets.mjs'
import { assertWebhookDestination, inspectWebhookUrl } from './ssrf.mjs'
import { matchesConditions, ruleMatchesMeeting } from './rules.mjs'
import { createMemoryAutomations, handleAutomations } from './worker.mjs'

const publicDns = async () => ['1.1.1.1']
const tokenEnv = { AUTOMATIONS_TOKEN_KEY: 'test-token-key' }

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
      resolveHost: publicDns,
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
  expect(body.event).toBe('meeting.ready')
  expect(calls).toHaveLength(1)
  expect(store.runs()).toHaveLength(1)
  expect(store.runs()[0].status).toBe('ok')
  expect(store.runs()[0].detail.event).toBe('meeting.ready')
})

test('action_item.created does not run a meeting.ready rule and still audits the skip', async () => {
  const store = createMemoryAutomations({
    rules: [
      {
        id: 'rule_ready',
        userId: 'user_1',
        name: 'Ready only',
        enabled: true,
        rule: baseRule,
      },
    ],
  })
  const response = await handleAutomations(
    new Request('https://example.supabase.co/functions/v1/automations/api/automations/run', {
      method: 'POST',
      headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' },
      body: JSON.stringify({
        meetingId: 'mtg_1',
        event: 'action_item.created',
        meeting: meeting,
        actionItem: { id: 'a2', text: 'File the notes' },
      }),
    }),
    {},
    { store, resolveHost: publicDns },
  )
  const body = await response.json()
  expect(body.event).toBe('action_item.created')
  expect(body.executions[0].status).toBe('skipped')
  expect(body.executions[0].reason).toBe('trigger')
  expect(store.runs()[0].status).toBe('skipped')
})

test('ruleMatchesMeeting distinguishes action item triggers', () => {
  const created = { ...baseRule, trigger: { type: 'action_item.created' }, conditions: undefined }
  expect(ruleMatchesMeeting({ enabled: true, rule: created }, meeting, 'action_item.created')).toBe(true)
  expect(ruleMatchesMeeting({ enabled: true, rule: created }, meeting, 'meeting.ready')).toBe(false)
  expect(ruleMatchesMeeting({ enabled: true, rule: baseRule }, meeting, 'action_item.created')).toBe(false)
})

const slackIntegration = {
  id: 'int_slack',
  provider: 'slack',
  config: { channel: 'meetings' },
  credentialsEncrypted: 'xoxb-test',
}

test('slack posts the summary and actions when a token is present', async () => {
  const calls = []
  const result = await slackSend(meeting, slackIntegration, { channel: '#meetings' }, {
    accessToken: 'xoxb-test',
    fetchImpl: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body), authorization: init.headers.authorization })
      return Response.json({ ok: true })
    },
  })
  expect(result.status).toBe('ok')
  expect(calls[0].url).toBe('https://slack.com/api/chat.postMessage')
  expect(calls[0].authorization).toBe('Bearer xoxb-test')
  expect(calls[0].body.channel).toBe('meetings')
  expect(calls[0].body.text).toContain('We locked scope.')
  expect(calls[0].body.text).toContain('Send deck')
})

test('notion creates a database page with the summary and actions', async () => {
  const calls = []
  const result = await notionSend(
    meeting,
    { id: 'int_notion', provider: 'notion', config: {}, credentialsEncrypted: 'ntn_test' },
    { databaseId: 'a'.repeat(32) },
    {
      accessToken: 'ntn_test',
      fetchImpl: async (url, init) => {
        calls.push({ url, body: JSON.parse(init.body), version: init.headers['notion-version'] })
        return Response.json({ id: 'page_1', object: 'page' })
      },
    },
  )
  expect(result.status).toBe('ok')
  expect(calls[0].url).toBe('https://api.notion.com/v1/pages')
  expect(calls[0].version).toBe('2022-06-28')
  expect(calls[0].body.parent.database_id).toBe('a'.repeat(32))
  expect(JSON.stringify(calls[0].body.children)).toContain('We locked scope.')
  expect(JSON.stringify(calls[0].body.children)).toContain('Send deck')
})

test('linear creates an issue per action item', async () => {
  const calls = []
  const result = await linearSend(
    meeting,
    { id: 'int_linear', provider: 'linear', config: { teamId: 'team_1' }, credentialsEncrypted: 'lin_test' },
    {},
    {
      accessToken: 'lin_test',
      fetchImpl: async (url, init) => {
        calls.push({ url, body: JSON.parse(init.body) })
        return Response.json({ data: { issueCreate: { success: true, issue: { id: 'iss_1' } } } })
      },
    },
  )
  expect(result).toEqual({ provider: 'linear', status: 'ok', message: 'issues_1' })
  expect(calls[0].url).toBe('https://api.linear.app/graphql')
  expect(calls[0].body.variables.input.teamId).toBe('team_1')
  expect(calls[0].body.variables.input.title).toBe('Send deck')
  expect(calls[0].body.variables.input.description).toContain('We locked scope.')
})

test('hubspot logs a note and links a contact by email', async () => {
  const calls = []
  const result = await hubspotSend(
    { ...meeting, emails: ['ada@example.com'] },
    { id: 'int_hub', provider: 'hubspot', config: {}, credentialsEncrypted: 'pat-test' },
    {},
    {
      accessToken: 'pat-test',
      fetchImpl: async (url, init) => {
        calls.push({ url, body: JSON.parse(init.body) })
        if (String(url).includes('/search')) return Response.json({ results: [{ id: 'contact_9' }] })
        return Response.json({ id: 'note_1' })
      },
    },
  )
  expect(result).toEqual({ provider: 'hubspot', status: 'ok', message: 'note_linked' })
  expect(calls[0].url).toContain('/contacts/search')
  expect(calls[0].body.filterGroups[0].filters[0].value).toBe('ada@example.com')
  expect(calls[1].body.properties.hs_note_body).toContain('Send deck')
  expect(calls[1].body.associations[0].to.id).toBe('contact_9')
})

test('folk writes a note on the person matched by email', async () => {
  const calls = []
  const result = await folkSend(
    { ...meeting, emails: ['ada@example.com'] },
    { id: 'int_folk', provider: 'folk', config: {}, credentialsEncrypted: 'folk-key' },
    {},
    {
      accessToken: 'folk-key',
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), method: init.method, body: init.body })
        if (String(url).includes('/v1/people')) {
          return Response.json({ data: { items: [{ id: 'per_55175e81-9a52-4ac3-930e-82792c23499b' }] } })
        }
        return Response.json({ data: { id: 'nte_1' } })
      },
    },
  )
  expect(result).toEqual({ provider: 'folk', status: 'ok', message: 'note' })
  expect(calls[0].method).toBe('GET')
  expect(calls[0].body).toBeUndefined()
  expect(calls[0].url).toContain('filter[emails][eq]=ada%40example.com')
  expect(JSON.parse(calls[1].body).entity.id).toBe('per_55175e81-9a52-4ac3-930e-82792c23499b')
  expect(JSON.parse(calls[1].body).content).toContain('Send deck')
})

test('folk skips when no person matches', async () => {
  const result = await folkSend(
    { ...meeting, emails: ['ada@example.com'] },
    { id: 'int_folk', provider: 'folk', config: {}, credentialsEncrypted: 'folk-key' },
    {},
    {
      accessToken: 'folk-key',
      fetchImpl: async () => Response.json({ data: { items: [] } }),
    },
  )
  expect(result).toEqual({ provider: 'folk', status: 'skipped', message: 'no_person' })
})

test('intercom notes an open conversation for the contact', async () => {
  const calls = []
  const result = await intercomSend(
    { ...meeting, emails: ['ada@example.com'] },
    { id: 'int_ic', provider: 'intercom', config: { region: 'eu' }, credentialsEncrypted: 'ic-token' },
    {},
    {
      accessToken: 'ic-token',
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null })
        if (String(url).endsWith('/contacts/search')) return Response.json({ data: [{ id: 'contact_1' }] })
        if (String(url).endsWith('/me')) return Response.json({ id: 'admin_9' })
        if (String(url).endsWith('/conversations/search')) {
          return Response.json({ conversations: [{ id: 'conv_1', state: 'open' }] })
        }
        return Response.json({ id: 'part_1' })
      },
    },
  )
  expect(result).toEqual({ provider: 'intercom', status: 'ok', message: 'conversation_note' })
  expect(calls[0].url).toBe('https://api.eu.intercom.io/contacts/search')
  expect(calls[3].url).toBe('https://api.eu.intercom.io/conversations/conv_1/reply')
  expect(calls[3].body.message_type).toBe('note')
  expect(calls[3].body.admin_id).toBe('admin_9')
  expect(calls[3].body.body).toContain('We locked scope.')
})

test('plain upserts the customer and creates a thread', async () => {
  const calls = []
  const result = await plainSend(
    { ...meeting, emails: ['ada@example.com'] },
    { id: 'int_plain', provider: 'plain', config: {}, credentialsEncrypted: 'plain-key' },
    {},
    {
      accessToken: 'plain-key',
      fetchImpl: async (url, init) => {
        const body = JSON.parse(init.body)
        calls.push({ url, query: body.query, input: body.variables.input })
        if (body.query.includes('upsertCustomer')) {
          return Response.json({ data: { upsertCustomer: { customer: { id: 'c_1' }, error: null } } })
        }
        return Response.json({ data: { createThread: { thread: { id: 'th_1' }, error: null } } })
      },
    },
  )
  expect(result).toEqual({ provider: 'plain', status: 'ok', message: 'thread' })
  expect(calls[0].url).toBe('https://core-api.uk.plain.com/graphql/v1')
  expect(calls[0].input.identifier.emailAddress).toBe('ada@example.com')
  expect(calls[1].input.customerIdentifier.customerId).toBe('c_1')
  expect(calls[1].input.title).toBe('Q4 planning sync')
  expect(calls[1].input.components[0].componentText.text).toContain('Send deck')
})

test('posthog captures meeting_ready and rejects a private host', async () => {
  const calls = []
  const result = await posthogSend(
    { ...meeting, emails: ['ada@example.com'] },
    { id: 'int_ph', provider: 'posthog', config: { host: 'https://eu.posthog.com' }, credentialsEncrypted: 'phc_test' },
    {},
    {
      accessToken: 'phc_test',
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), body: JSON.parse(init.body) })
        return new Response(null, { status: 200 })
      },
    },
  )
  expect(result).toEqual({ provider: 'posthog', status: 'ok', message: 'captured' })
  expect(calls[0].url).toBe('https://eu.i.posthog.com/i/v0/e/')
  expect(calls[0].body.event).toBe('meeting_ready')
  expect(calls[0].body.api_key).toBe('phc_test')
  expect(calls[0].body.distinct_id).toBe('ada@example.com')
  expect(calls[0].body.properties.summary).toBe('We locked scope.')
  expect(calls[0].body.properties.meeting_id).toBe('mtg_1')
  const blocked = await posthogSend(
    meeting,
    { id: 'int_ph', provider: 'posthog', config: { host: 'https://127.0.0.1' }, credentialsEncrypted: 'phc_test' },
    {},
    { accessToken: 'phc_test', fetchImpl: async () => new Response('no', { status: 200 }) },
  )
  expect(blocked).toEqual({ provider: 'posthog', status: 'failed', message: 'ssrf' })
})

test('ashby notes a matched candidate and skips when nobody matches', async () => {
  const calls = []
  const result = await ashbySend(
    { ...meeting, emails: ['ada@example.com'] },
    { id: 'int_ash', provider: 'ashby', config: {}, credentialsEncrypted: 'ashby-key' },
    {},
    {
      accessToken: 'ashby-key',
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), authorization: init.headers.authorization, body: JSON.parse(init.body) })
        if (String(url).endsWith('/candidate.search')) {
          return Response.json({
            success: true,
            results: [{ id: 'cand_1', applicationIds: ['app_1'] }],
          })
        }
        return Response.json({ success: true, results: { id: 'note_1' } })
      },
    },
  )
  expect(result).toEqual({ provider: 'ashby', status: 'ok', message: 'application_note' })
  expect(calls[0].authorization).toBe(`Basic ${btoa('ashby-key:')}`)
  expect(calls[0].body).toEqual({ email: 'ada@example.com', limit: 1 })
  expect(calls[1].body.candidateId).toBe('cand_1')
  expect(calls[1].body.note).toContain('Send deck')
  const missed = await ashbySend(
    { ...meeting, emails: ['ada@example.com'] },
    { id: 'int_ash', provider: 'ashby', config: {}, credentialsEncrypted: 'ashby-key' },
    {},
    {
      accessToken: 'ashby-key',
      fetchImpl: async () => Response.json({ success: true, results: [] }),
    },
  )
  expect(missed).toEqual({ provider: 'ashby', status: 'skipped', message: 'no_match' })
})

test('webhook blocks private, loopback, and metadata targets', async () => {
  const blocked = [
    'http://hooks.example/post',
    'https://127.0.0.1/latest',
    'https://10.1.2.3/hook',
    'https://192.168.1.20/hook',
    'https://172.16.4.4/hook',
    'https://169.254.169.254/latest/meta-data',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://[::1]/hook',
    'https://hooks.example:8443/post',
    'https://user:pass@hooks.example/post',
  ]
  for (const url of blocked) {
    expect(inspectWebhookUrl(url).ok).toBe(false)
  }
  expect(inspectWebhookUrl('https://[2606:4700:4700::1111]/hook').ok).toBe(true)
  const calls = []
  const result = await webhookSend(
    meeting,
    { id: 'int_1', provider: 'webhook', config: { webhookUrl: 'https://169.254.169.254/latest' }, credentialsEncrypted: null },
    {},
    {
      fetchImpl: async (url) => {
        calls.push(url)
        return new Response('ok', { status: 200 })
      },
    },
  )
  expect(result).toEqual({ provider: 'webhook', status: 'failed', message: 'ssrf' })
  expect(calls).toHaveLength(0)
  const resolved = await assertWebhookDestination('https://hooks.example/post', async () => ['10.0.0.8'])
  expect(resolved).toEqual({ ok: false, reason: 'ssrf' })
  const open = await assertWebhookDestination('https://hooks.example/post', publicDns)
  expect(open.ok).toBe(true)
})

test('stored tokens are encrypted and slack delivery uses the decrypted token', async () => {
  const store = createMemoryAutomations()
  const saved = await handleAutomations(
    new Request('https://example.supabase.co/functions/v1/automations/api/integrations', {
      method: 'POST',
      headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'slack', token: 'xoxb-real', config: { channel: 'notes' } }),
    }),
    tokenEnv,
    { store },
  )
  const savedBody = await saved.json()
  expect(savedBody.ok).toBe(true)
  expect(savedBody.integration.hasCredentials).toBe(true)
  expect(JSON.stringify(savedBody)).not.toContain('xoxb-real')
  const stored = (await store.listIntegrations('user_1'))[0]
  expect(stored.credentialsEncrypted.startsWith('enc:v1:')).toBe(true)
  expect(stored.credentialsEncrypted).not.toContain('xoxb-real')
  await handleAutomations(
    new Request('https://example.supabase.co/functions/v1/automations/api/rules', {
      method: 'POST',
      headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Slack notes',
        rule: {
          version: 1,
          trigger: { type: 'meeting.ready' },
          actions: [{ connector: 'slack', integrationId: stored.id }],
        },
      }),
    }),
    tokenEnv,
    { store },
  )
  const calls = []
  const ran = await handleAutomations(
    new Request('https://example.supabase.co/functions/v1/automations/api/automations/run', {
      method: 'POST',
      headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' },
      body: JSON.stringify({ meetingId: 'mtg_1', meeting }),
    }),
    tokenEnv,
    {
      store,
      resolveHost: publicDns,
      fetchImpl: async (url, init) => {
        calls.push({ url, authorization: init.headers.authorization, body: init.body })
        return Response.json({ ok: true })
      },
    },
  )
  const ranBody = await ran.json()
  expect(ranBody.executions[0].status).toBe('ok')
  expect(calls[0].url).toBe('https://slack.com/api/chat.postMessage')
  expect(calls[0].authorization).toBe('Bearer xoxb-real')
  expect(calls[0].body).toContain('Send deck')
})

test('oauth start returns a consent URL and the callback stores an encrypted token', async () => {
  const store = createMemoryAutomations()
  const env = {
    ...tokenEnv,
    AUTOMATIONS_PUBLIC_URL: 'https://annotated.click',
    SLACK_CLIENT_ID: 'slack-id',
    SLACK_CLIENT_SECRET: 'slack-secret',
  }
  const start = await handleAutomations(
    new Request('https://example.supabase.co/functions/v1/automations/api/integrations/slack/oauth/start', {
      headers: { authorization: 'Bearer user-token' },
    }),
    env,
    { store },
  )
  const started = await start.json()
  expect(started.ok).toBe(true)
  const authorize = new URL(started.url)
  expect(authorize.origin).toBe('https://slack.com')
  expect(authorize.searchParams.get('redirect_uri')).toBe('https://annotated.click/api/integrations/slack/oauth/callback')
  const state = authorize.searchParams.get('state')
  const callback = await handleAutomations(
    new Request(
      `https://example.supabase.co/functions/v1/automations/api/integrations/slack/oauth/callback?code=abc&state=${encodeURIComponent(state)}`,
    ),
    env,
    {
      store,
      fetchImpl: async (url) => {
        expect(String(url)).toBe('https://slack.com/api/oauth.v2.access')
        return Response.json({ ok: true, access_token: 'xoxb-oauth', scope: 'chat:write' })
      },
    },
  )
  expect(callback.headers.get('content-type')).toContain('text/html')
  const row = (await store.listIntegrations('user_1'))[0]
  expect(row.credentialsEncrypted.startsWith('enc:v1:')).toBe(true)
  const plain = await openCredentials(row.credentialsEncrypted, env)
  expect(plain).toContain('xoxb-oauth')
})

test('oauth start explains when the app credentials are missing', async () => {
  const store = createMemoryAutomations()
  const response = await handleAutomations(
    new Request('https://example.supabase.co/functions/v1/automations/api/integrations/notion/oauth/start', {
      headers: { authorization: 'Bearer user-token' },
    }),
    tokenEnv,
    { store },
  )
  expect(response.status).toBe(501)
  const body = await response.json()
  expect(body.reason).toBe('oauth_not_configured')
})

test('encryptSecret round-trips and does not echo the plaintext', async () => {
  const sealed = await encryptSecret('xoxb-secret', tokenEnv.AUTOMATIONS_TOKEN_KEY)
  expect(sealed.startsWith('enc:v1:')).toBe(true)
  expect(sealed).not.toContain('xoxb-secret')
  expect(await openCredentials(sealed, tokenEnv)).toBe('xoxb-secret')
  expect(await openCredentials(sealed, { AUTOMATIONS_TOKEN_KEY: 'other' })).toBe('')
})
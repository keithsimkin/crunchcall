import { expect, test } from 'bun:test'
import { sendSummary as asanaSend } from './connectors/asana.mjs'
import { sendSummary as attioSend } from './connectors/attio.mjs'
import { sendSummary as gmailSend } from './connectors/gmail.mjs'
import { sendSummary as ashbySend } from './connectors/ashby.mjs'
import { sendSummary as folkSend } from './connectors/folk.mjs'
import { sendSummary as hubspotSend } from './connectors/hubspot.mjs'
import { sendSummary as intercomSend } from './connectors/intercom.mjs'
import { sendSummary as linearSend } from './connectors/linear.mjs'
import { sendSummary as mondaySend } from './connectors/monday.mjs'
import { sendSummary as notionSend } from './connectors/notion.mjs'
import { sendSummary as outlookSend } from './connectors/outlook.mjs'
import { sendSummary as salesforceSend } from './connectors/salesforce.mjs'
import { sendSummary as plainSend } from './connectors/plain.mjs'
import { sendSummary as posthogSend } from './connectors/posthog.mjs'
import { sendSummary as slackSend } from './connectors/slack.mjs'
import { sendSummary as makeSend } from './connectors/make.mjs'
import { sendSummary as webhookSend } from './connectors/webhook.mjs'
import { sendSummary as zapierSend } from './connectors/zapier.mjs'
import { signatureHeader } from './sign.mjs'
import { sendSummary as zohoSend } from './connectors/zoho.mjs'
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

const crmMeeting = { ...meeting, emails: ['ada@example.com'] }

function recordedFetch(calls, handler) {
  return async (url, init) => {
    const headers = init && init.headers ? init.headers : {}
    calls.push({
      url: String(url),
      method: init && init.method ? init.method : 'GET',
      body: init && init.body ? JSON.parse(init.body) : null,
      authorization: headers.authorization || headers.Authorization || '',
    })
    return handler(String(url), calls[calls.length - 1])
  }
}

test('salesforce writes a note and a task on the contact matched by email', async () => {
  const calls = []
  const result = await salesforceSend(
    crmMeeting,
    { id: 'int_sf', provider: 'salesforce', config: { instanceUrl: 'https://acme.my.salesforce.com' }, credentialsEncrypted: 'sf-token' },
    {},
    {
      accessToken: 'sf-token',
      fetchImpl: recordedFetch(calls, (url) => {
        if (url.includes('/query')) return Response.json({ records: [{ Id: '003CONTACT' }] })
        return Response.json({ id: url.includes('/Task') ? '00T' : '002', success: true })
      }),
    },
  )
  expect(result).toEqual({ provider: 'salesforce', status: 'ok', message: 'note_task' })
  expect(calls[0].url).toContain('/services/data/v61.0/query')
  expect(calls[0].url).toContain('Contact')
  expect(calls[0].authorization).toBe('Bearer sf-token')
  expect(calls[1].body.ParentId).toBe('003CONTACT')
  expect(calls[1].body.Body).toContain('Send deck')
  expect(calls[2].body.WhoId).toBe('003CONTACT')
  expect(calls[2].body.Status).toBe('Completed')
})

test('salesforce skips a missing match and rejects a non-Salesforce instance', async () => {
  const skipped = await salesforceSend(meeting, null, {}, {})
  expect(skipped).toEqual({ provider: 'salesforce', status: 'skipped', message: 'no_credentials' })
  const calls = []
  const unmatched = await salesforceSend(
    crmMeeting,
    { id: 'int_sf', provider: 'salesforce', config: { instanceUrl: 'https://acme.my.salesforce.com' }, credentialsEncrypted: 'sf-token' },
    {},
    {
      accessToken: 'sf-token',
      fetchImpl: recordedFetch(calls, () => Response.json({ records: [] })),
    },
  )
  expect(unmatched).toEqual({ provider: 'salesforce', status: 'skipped', message: 'no_match' })
  expect(calls).toHaveLength(2)
  const blocked = []
  const privateHost = await salesforceSend(
    crmMeeting,
    { id: 'int_sf', provider: 'salesforce', config: { instanceUrl: 'https://169.254.169.254' }, credentialsEncrypted: 'sf-token' },
    {},
    {
      accessToken: 'sf-token',
      fetchImpl: recordedFetch(blocked, () => Response.json({})),
    },
  )
  expect(privateHost).toEqual({ provider: 'salesforce', status: 'failed', message: 'ssrf' })
  expect(blocked).toHaveLength(0)
  const foreign = await salesforceSend(
    crmMeeting,
    { id: 'int_sf', provider: 'salesforce', config: { instanceUrl: 'https://evil.example' }, credentialsEncrypted: 'sf-token' },
    {},
    { accessToken: 'sf-token', fetchImpl: async () => Response.json({}) },
  )
  expect(foreign).toEqual({ provider: 'salesforce', status: 'failed', message: 'invalid_url' })
})

test('attio creates a person when the email is new and then writes a note', async () => {
  const calls = []
  const result = await attioSend(
    crmMeeting,
    { id: 'int_attio', provider: 'attio', config: {}, credentialsEncrypted: 'attio-token' },
    {},
    {
      accessToken: 'attio-token',
      fetchImpl: recordedFetch(calls, (url) => {
        if (url.endsWith('/query')) return Response.json({ data: [] })
        if (url.endsWith('/records')) return Response.json({ data: { id: { record_id: 'person_1' } } })
        return Response.json({ data: { id: { note_id: 'note_1' } } })
      }),
    },
  )
  expect(result).toEqual({ provider: 'attio', status: 'ok', message: 'record_note' })
  expect(calls[0].body.filter.email_addresses.email_address.$eq).toBe('ada@example.com')
  expect(calls[1].body.data.values.email_addresses[0].email_address).toBe('ada@example.com')
  expect(calls[2].body.data.parent_record_id).toBe('person_1')
  expect(calls[2].body.data.content).toContain('We locked scope.')
  expect(calls[2].body.data.format).toBe('plaintext')
})

test('gmail saves a draft and outlook saves a draft', async () => {
  const gmailCalls = []
  const gmail = await gmailSend(
    crmMeeting,
    { id: 'int_gmail', provider: 'gmail', config: {}, credentialsEncrypted: 'gmail-token' },
    {},
    {
      accessToken: 'gmail-token',
      fetchImpl: recordedFetch(gmailCalls, () => Response.json({ id: 'draft_1', message: { id: 'msg_1' } })),
    },
  )
  expect(gmail).toEqual({ provider: 'gmail', status: 'ok', message: 'draft' })
  expect(gmailCalls[0].url).toBe('https://gmail.googleapis.com/gmail/v1/users/me/drafts')
  expect(gmailCalls[0].authorization).toBe('Bearer gmail-token')
  expect(gmailCalls[0].body.message.raw).toBeTruthy()
  const outlookCalls = []
  const outlook = await outlookSend(
    crmMeeting,
    { id: 'int_outlook', provider: 'outlook', config: { to: 'ada@example.com' }, credentialsEncrypted: 'outlook-token' },
    {},
    {
      accessToken: 'outlook-token',
      fetchImpl: recordedFetch(outlookCalls, () => Response.json({ id: 'msg_9' })),
    },
  )
  expect(outlook).toEqual({ provider: 'outlook', status: 'ok', message: 'draft' })
  expect(outlookCalls[0].url).toBe('https://graph.microsoft.com/v1.0/me/messages')
  expect(outlookCalls[0].body.toRecipients[0].emailAddress.address).toBe('ada@example.com')
  expect(outlookCalls[0].body.body.content).toContain('Send deck')
})

test('asana creates a task per action item and monday creates a board item', async () => {
  const asanaCalls = []
  const asana = await asanaSend(
    meeting,
    { id: 'int_asana', provider: 'asana', config: { projectId: 'https://app.asana.com/0/1234567890/list' }, credentialsEncrypted: 'asana-token' },
    {},
    {
      accessToken: 'asana-token',
      fetchImpl: recordedFetch(asanaCalls, () => Response.json({ data: { gid: 'task_1' } })),
    },
  )
  expect(asana).toEqual({ provider: 'asana', status: 'ok', message: 'tasks_1' })
  expect(asanaCalls[0].url).toBe('https://app.asana.com/api/1.0/tasks')
  expect(asanaCalls[0].body.data.projects).toEqual(['1234567890'])
  expect(asanaCalls[0].body.data.name).toBe('Send deck')
  const mondayCalls = []
  const monday = await mondaySend(
    meeting,
    { id: 'int_monday', provider: 'monday', config: { boardId: '42', groupId: 'topics' }, credentialsEncrypted: 'monday-token' },
    {},
    {
      accessToken: 'monday-token',
      credentialPlain: 'monday-token',
      fetchImpl: recordedFetch(mondayCalls, () => Response.json({ data: { create_item: { id: 'item_1' } } })),
    },
  )
  expect(monday).toEqual({ provider: 'monday', status: 'ok', message: 'items_1' })
  expect(mondayCalls[0].url).toBe('https://api.monday.com/v2')
  expect(mondayCalls[0].authorization).toBe('monday-token')
  expect(mondayCalls[0].body.variables).toEqual({ boardId: '42', itemName: 'Send deck', groupId: 'topics' })
})

test('a pasted monday token is sent without Bearer and an OAuth token uses Bearer', async () => {
  const store = createMemoryAutomations()
  const saved = await handleAutomations(
    new Request('https://example.supabase.co/functions/v1/automations/api/integrations/monday/token', {
      method: 'POST',
      headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'monday-personal', config: { boardId: '42' } }),
    }),
    tokenEnv,
    { store },
  )
  expect(saved.status).toBe(200)
  const row = (await store.listIntegrations('user_1'))[0]
  const plain = await openCredentials(row.credentialsEncrypted, tokenEnv)
  expect(JSON.parse(plain).authorization).toBe('raw')
  const pasted = []
  const pastedResult = await mondaySend(meeting, row, {}, {
    accessToken: 'monday-personal',
    credentialPlain: plain,
    fetchImpl: recordedFetch(pasted, () => Response.json({ data: { create_item: { id: 'item_1' } } })),
  })
  expect(pastedResult.status).toBe('ok')
  expect(pasted[0].authorization).toBe('monday-personal')
  const oauth = []
  const oauthResult = await mondaySend(
    meeting,
    { ...row, credentialsEncrypted: 'oauth' },
    {},
    {
      accessToken: 'oauth-monday',
      credentialPlain: JSON.stringify({ access_token: 'oauth-monday', authorization: 'bearer' }),
      fetchImpl: recordedFetch(oauth, () => Response.json({ data: { create_item: { id: 'item_2' } } })),
    },
  )
  expect(oauthResult.status).toBe('ok')
  expect(oauth[0].authorization).toBe('Bearer oauth-monday')
})

test('zoho adds a note on the contact found by email', async () => {
  const calls = []
  const result = await zohoSend(
    crmMeeting,
    { id: 'int_zoho', provider: 'zoho', config: {}, credentialsEncrypted: 'zoho-token' },
    {},
    {
      accessToken: 'zoho-token',
      fetchImpl: recordedFetch(calls, (url) => {
        if (url.includes('/search')) return Response.json({ data: [{ id: 'contact_1' }] })
        return Response.json({ data: [{ status: 'success', code: 'SUCCESS', details: { id: 'note_1' } }] })
      }),
    },
  )
  expect(result).toEqual({ provider: 'zoho', status: 'ok', message: 'note' })
  expect(calls[0].url).toBe('https://www.zohoapis.com/crm/v8/Contacts/search?email=ada%40example.com')
  expect(calls[0].authorization).toBe('Zoho-oauthtoken zoho-token')
  expect(calls[1].body.data[0].Note_Content).toContain('Send deck')
})

test('gmail oauth start returns a consent URL and salesforce callback stores the instance', async () => {
  const store = createMemoryAutomations()
  const env = {
    ...tokenEnv,
    AUTOMATIONS_PUBLIC_URL: 'https://annotated.click',
    GMAIL_CLIENT_ID: 'gmail-id',
    GMAIL_CLIENT_SECRET: 'gmail-secret',
    SALESFORCE_CLIENT_ID: 'sf-id',
    SALESFORCE_CLIENT_SECRET: 'sf-secret',
  }
  const start = await handleAutomations(
    new Request('https://example.supabase.co/functions/v1/automations/api/integrations/gmail/oauth/start', {
      headers: { authorization: 'Bearer user-token' },
    }),
    env,
    { store },
  )
  const started = await start.json()
  expect(started.ok).toBe(true)
  const authorize = new URL(started.url)
  expect(authorize.origin).toBe('https://accounts.google.com')
  expect(authorize.searchParams.get('scope')).toContain('gmail.compose')
  expect(authorize.searchParams.get('redirect_uri')).toBe('https://annotated.click/api/integrations/gmail/oauth/callback')
  const salesforceStart = await handleAutomations(
    new Request('https://example.supabase.co/functions/v1/automations/api/integrations/salesforce/oauth/start', {
      headers: { authorization: 'Bearer user-token' },
    }),
    env,
    { store },
  )
  const salesforceUrl = new URL((await salesforceStart.json()).url)
  const state = salesforceUrl.searchParams.get('state')
  const callback = await handleAutomations(
    new Request(
      `https://example.supabase.co/functions/v1/automations/api/integrations/salesforce/oauth/callback?code=abc&state=${encodeURIComponent(state)}`,
    ),
    env,
    {
      store,
      fetchImpl: async (url) => {
        expect(String(url)).toBe('https://login.salesforce.com/services/oauth2/token')
        return Response.json({
          access_token: 'sf-oauth',
          refresh_token: 'sf-refresh',
          instance_url: 'https://acme.my.salesforce.com',
        })
      },
    },
  )
  expect(callback.status).toBe(200)
  const row = (await store.listIntegrations('user_1')).find((item) => item.provider === 'salesforce')
  const plain = JSON.parse(await openCredentials(row.credentialsEncrypted, env))
  expect(plain.access_token).toBe('sf-oauth')
  expect(plain.instance_url).toBe('https://acme.my.salesforce.com')
  const rejected = await handleAutomations(
    new Request('https://example.supabase.co/functions/v1/automations/api/integrations/salesforce/token', {
      method: 'POST',
      headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'sf-pasted', config: { instanceUrl: 'https://169.254.169.254' } }),
    }),
    env,
    { store },
  )
  expect(rejected.status).toBe(400)
  const body = await rejected.json()
  expect(body.reason).toBe('ssrf')
})

test('encryptSecret round-trips and does not echo the plaintext', async () => {
  const sealed = await encryptSecret('xoxb-secret', tokenEnv.AUTOMATIONS_TOKEN_KEY)
  expect(sealed.startsWith('enc:v1:')).toBe(true)
  expect(sealed).not.toContain('xoxb-secret')
  expect(await openCredentials(sealed, tokenEnv)).toBe('xoxb-secret')
  expect(await openCredentials(sealed, { AUTOMATIONS_TOKEN_KEY: 'other' })).toBe('')
})

test('webhook signs the raw body when a signing secret is set', async () => {
  const calls = []
  const result = await webhookSend(
    meeting,
    {
      id: 'int_1',
      provider: 'webhook',
      config: { webhookUrl: 'https://hooks.example/post', signingSecret: 'topsecret' },
      credentialsEncrypted: null,
    },
    {},
    {
      fetchImpl: async (url, init) => {
        calls.push(init)
        return new Response('ok', { status: 200 })
      },
      now: 1730000000000,
    },
  )
  expect(result.status).toBe('ok')
  expect(JSON.parse(calls[0].body).event).toBe('meeting.summary')
  expect(calls[0].headers['x-annotated-signature']).toBe(
    `t=1730000000,v1=${(await signatureHeader('topsecret', calls[0].body, 1730000000000)).split('v1=')[1]}`,
  )
})

test('zapier and make post meeting.ready', async () => {
  const calls = []
  const fetchImpl = async (_url, init) => {
    calls.push(init.headers['x-annotated-source'])
    return new Response('ok', { status: 200 })
  }
  const integration = {
    id: 'int_z',
    provider: 'zapier',
    config: { webhookUrl: 'https://hooks.zapier.com/hooks/catch/1/abc' },
    credentialsEncrypted: null,
  }
  expect((await zapierSend(meeting, integration, {}, { fetchImpl })).status).toBe('ok')
  expect(
    (
      await makeSend(
        meeting,
        { ...integration, provider: 'make', config: { webhookUrl: 'https://hook.eu1.make.com/abc' } },
        {},
        { fetchImpl },
      )
    ).status,
  ).toBe('ok')
  expect(calls).toEqual(['zapier', 'make'])
})

test('REST hook subscribe stores a signed target and hides the secret on list', async () => {
  const store = createMemoryAutomations()
  const subscribed = await handleAutomations(
    new Request('https://annotated.click/api/hooks/subscribe', {
      method: 'POST',
      headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' },
      body: JSON.stringify({ hookUrl: 'https://hooks.zapier.com/hooks/catch/1/abc', event: 'meeting.ready' }),
    }),
    {},
    { store },
  )
  expect(subscribed.status).toBe(201)
  const subscription = await subscribed.json()
  expect(subscription.signingSecret.startsWith('whsec_')).toBe(true)

  const listed = await handleAutomations(
    new Request('https://annotated.click/api/integrations', { headers: { authorization: 'Bearer user-token' } }),
    {},
    { store },
  )
  const integrations = await listed.json()
  expect(integrations.integrations[0].config.webhookUrl).toBe('https://hooks.zapier.com/hooks/catch/1/abc')
  expect(integrations.integrations[0].config.signingSecret).toBeUndefined()

  const calls = []
  const ran = await handleAutomations(
    new Request('https://example.supabase.co/functions/v1/automations/api/automations/run', {
      method: 'POST',
      headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' },
      body: JSON.stringify({ meetingId: 'mtg_1', meeting }),
    }),
    {},
    {
      store,
      fetchImpl: async (url, init) => {
        calls.push({ url, headers: init.headers, body: init.body })
        return new Response('ok', { status: 200 })
      },
    },
  )
  expect((await ran.json()).ok).toBe(true)
  expect(calls[0].url).toBe('https://hooks.zapier.com/hooks/catch/1/abc')
  expect(calls[0].headers['x-annotated-source']).toBe('zapier')
  expect(JSON.parse(calls[0].body).event).toBe('meeting.ready')
  expect(calls[0].headers['x-annotated-signature']).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/)

  const sample = await handleAutomations(new Request('https://annotated.click/api/hooks/sample?zapier=1'), {}, { store })
  const samples = await sample.json()
  expect(samples[0].event).toBe('meeting.ready')
  expect(samples[0].meeting.title).toBe('Q4 planning sync')

  const removed = await handleAutomations(
    new Request(`https://annotated.click/api/hooks/subscribe/${subscription.id}`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer user-token' },
    }),
    {},
    { store },
  )
  expect((await removed.json()).ok).toBe(true)
  expect(await store.listIntegrations('user_1')).toHaveLength(0)
})

test('subscribe rejects a non-https hook target', async () => {
  const store = createMemoryAutomations()
  const response = await handleAutomations(
    new Request('https://annotated.click/api/hooks/subscribe', {
      method: 'POST',
      headers: { authorization: 'Bearer user-token', 'content-type': 'application/json' },
      body: JSON.stringify({ targetUrl: 'http://hooks.zapier.com/hooks/catch/1/abc' }),
    }),
    {},
    { store },
  )
  expect(response.status).toBe(400)
  expect((await response.json()).reason).toBe('invalid_url')
})
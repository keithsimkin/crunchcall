import { expect, test } from 'bun:test'
import { createMemoryMeetings } from '../meetings/worker.mjs'
import { codeChallengeS256 } from './session.mjs'
import { handleMcpHosted, mcpHostedPath } from './worker.mjs'

test('mcpHostedPath', () => {
  expect(mcpHostedPath('https://annotated.click/mcp-hosted/message')).toBe('/mcp-hosted/message')
})

test('tools/list returns hosted tools', async () => {
  const response = await handleMcpHosted(
    new Request('https://annotated.click/mcp-hosted/message', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    }),
    {},
  )
  const body = await response.json()
  expect(body.result.tools.map((tool) => tool.name)).toEqual(['list_meetings', 'search_meetings', 'read_meeting'])
})

test('read_meeting returns demo transcript', async () => {
  const response = await handleMcpHosted(
    new Request('https://annotated.click/mcp-hosted/message', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'read_meeting', arguments: { meetingId: 'hosted-demo-1' } },
      }),
    }),
    {},
  )
  const body = await response.json()
  expect(body.result.content[0].text).toContain('pricing sync')
})

const secretEnv = { MCP_HOSTED_SIGNING_SECRET: 'test-secret' }

test('signed session reads cloud meetings instead of the demo', async () => {
  const store = createMemoryMeetings({ userId: 'user_1', workspaceId: 'ws_1' })
  const meetingId = await store.upsertByClient('ws_1', 'import:fathom:1', {
    title: 'Imported pricing',
    source: 'import',
    status: 'ready',
    people: ['Maya'],
    topics: [],
    preview: 'annual billing stays',
  })
  await store.replaceChildren(meetingId, {
    notes: { summary: 'annual billing stays' },
    utterances: [{ speaker: 'Maya', text: 'annual billing stays', at: '00:00:12' }],
    actionItems: [],
  })
  const minted = await handleMcpHosted(
    new Request('https://annotated.click/mcp-hosted/session', {
      method: 'POST',
      headers: { authorization: 'Bearer sync-token' },
    }),
    secretEnv,
    { meetings: store },
  )
  const session = await minted.json()
  expect(session.token.startsWith('amcp.')).toBe(true)

  const response = await handleMcpHosted(
    new Request('https://annotated.click/mcp-hosted/message', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'read_meeting', arguments: { meetingId } },
      }),
    }),
    secretEnv,
    { meetings: store },
  )
  const body = await response.json()
  expect(body.result.content[0].text).toContain('Imported pricing')
  expect(body.result.content[0].text).toContain('"source": "import"')
  expect(body.result.content[0].text).not.toContain('Hosted MCP demo')
})

test('configured hosted server refuses anonymous tool calls', async () => {
  const response = await handleMcpHosted(
    new Request('https://annotated.click/mcp-hosted/message', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'list_meetings', arguments: {} },
      }),
    }),
    { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'svc' },
  )
  const body = await response.json()
  expect(body.result.isError).toBe(true)
  expect(body.result.content[0].text).toContain('Sign in')
})

test('oauth authorization code becomes a cloud token', async () => {
  const store = createMemoryMeetings({ userId: 'user_1', workspaceId: 'ws_1' })
  const verifier = 'verifier-value-which-is-long-enough'
  const authorize = await handleMcpHosted(
    new Request('https://annotated.click/mcp-hosted/oauth/authorize', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        client_id: 'claude',
        redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
        state: 'xyz',
        code_challenge: codeChallengeS256(verifier),
        code_challenge_method: 'S256',
        access_token: 'sync-token',
      }),
    }),
    secretEnv,
    { meetings: store },
  )
  expect(authorize.status).toBe(200)
  const granted = await authorize.json()
  expect(granted.code.startsWith('amc.')).toBe(true)

  const tokenResponse = await handleMcpHosted(
    new Request('https://annotated.click/mcp-hosted/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code: granted.code,
        redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
        client_id: 'claude',
        code_verifier: verifier,
      }),
    }),
    secretEnv,
    { meetings: store },
  )
  const token = await tokenResponse.json()
  expect(token.token_type).toBe('Bearer')
  expect(token.access_token.startsWith('amcp.')).toBe(true)
})
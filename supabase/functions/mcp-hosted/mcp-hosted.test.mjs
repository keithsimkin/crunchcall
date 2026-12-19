import { expect, test } from 'bun:test'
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
test('account mode reads real meetings with a bearer token', async () => {
  const env = { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service' }
  const meetingId = '11111111-1111-4111-8111-111111111111'
  const workspaceId = '22222222-2222-4222-8222-222222222222'
  const fetchImpl = async (url) => {
    const u = String(url)
    if (u.includes('/auth/v1/user')) return Response.json({ id: 'user-1', email: 'you@example.com' })
    if (u.includes('workspace_members')) return Response.json([{ workspace_id: workspaceId }])
    if (u.includes('/rest/v1/meetings')) {
      return Response.json([
        {
          id: meetingId,
          title: 'Real customer demo',
          status: 'ready',
          people: ['Maya'],
          topics: ['demo'],
          preview: 'Real summary',
          source: 'Cloud bot',
          started_at: '2026-12-18T10:00:00Z',
        },
      ])
    }
    if (u.includes('/rest/v1/notes')) {
      return Response.json([{ summary: 'Real summary', takeaways: ['Ship it'], markdown: '# Real' }])
    }
    if (u.includes('/rest/v1/utterances')) {
      return Response.json([{ speaker: 'Maya', you: false, at_label: '10:00 AM', text: 'Real transcript line' }])
    }
    if (u.includes('/rest/v1/action_items')) {
      return Response.json([{ text: 'Send deck', owner: 'Maya', due: 'Friday' }])
    }
    throw new Error(`unexpected fetch: ${url}`)
  }
  const list = await handleMcpHosted(
    new Request('https://annotated.click/mcp-hosted/message', {
      method: 'POST',
      headers: { Authorization: 'Bearer user-token', 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_meetings', arguments: {} } }),
    }),
    env,
    { fetchImpl },
  )
  const listBody = await list.json()
  expect(listBody.result.content[0].text).toContain('Real customer demo')

  const read = await handleMcpHosted(
    new Request('https://annotated.click/mcp-hosted/message', {
      method: 'POST',
      headers: { Authorization: 'Bearer user-token', 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'read_meeting', arguments: { meetingId } } }),
    }),
    env,
    { fetchImpl },
  )
  const readBody = await read.json()
  expect(readBody.result.content[0].text).toContain('Real transcript line')
  expect(readBody.result.content[0].text).toContain('Send deck')
})

test('account mode without a token explains auth instead of serving demo data', async () => {
  const env = { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service' }
  const response = await handleMcpHosted(
    new Request('https://annotated.click/mcp-hosted/message', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'list_meetings', arguments: {} } }),
    }),
    env,
    { fetchImpl: async () => { throw new Error('should not fetch without a token') } },
  )
  const body = await response.json()
  expect(body.result.isError).toBe(true)
  expect(body.result.content[0].text).toContain('Authorization: Bearer')
})

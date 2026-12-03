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
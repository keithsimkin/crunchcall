import { createSupabaseMeetings } from '../meetings/worker.mjs'
import { loadCloudMeetings } from './cloud.mjs'
import { demoMeetings, findMeeting, searchMeetings } from './demo.mjs'
import { handleOAuthRequest, verifySession } from './session.mjs'

const PROTOCOL_VERSION = '2025-06-18'
const SERVER_INFO = { name: 'annotated-hosted-mcp', version: '0.2.0' }

const TOOLS = [
  {
    name: 'list_meetings',
    description: 'List cloud meetings for the signed-in annotated account, including imports (source=import).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_meetings',
    description: 'Search the signed-in account’s cloud meetings by title, people, topics, or transcript text.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'number' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_meeting',
    description: 'Read summary and transcript for one cloud meeting the signed-in account can access.',
    inputSchema: {
      type: 'object',
      properties: {
        meetingId: { type: 'string' },
      },
      required: ['meetingId'],
      additionalProperties: false,
    },
  },
]

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      ...extra,
    },
  })
}

export function mcpHostedPath(url) {
  const path = new URL(url).pathname.replace(/\/+$/, '') || '/'
  const match = path.match(/\/functions\/v1\/mcp-hosted(\/.*)?$/)
  if (match) return match[1] || '/mcp-hosted'
  return path
}

function textResult(text, isError = false) {
  return { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) }
}

function notImplemented(toolName) {
  return textResult(
    `${toolName} is not implemented on the hosted stub yet. Set MCP_HOSTED_DEMO_MEETINGS for demo JSON, or use local \`bun run mcp\` for on-PC notes.`,
    true,
  )
}

function allowDemo(env) {
  if (env && env.MCP_HOSTED_ALLOW_DEMO === '1') return true
  if (env && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) return false
  return true
}

function meetingStore(env, overrides) {
  if (overrides && overrides.meetings) return overrides.meetings
  if (env && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    return createSupabaseMeetings({
      url: env.SUPABASE_URL,
      serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
      fetchImpl: overrides && overrides.fetch,
    })
  }
  return null
}

function bearer(request) {
  const header = request.headers.get('authorization') || ''
  const match = /^Bearer\s+(\S+)/i.exec(header)
  return match ? match[1] : ''
}

function issuerFor(request, env) {
  if (env && env.MCP_HOSTED_PUBLIC_URL) return String(env.MCP_HOSTED_PUBLIC_URL).replace(/\/$/, '')
  const url = new URL(request.url)
  if (url.hostname.endsWith('supabase.co')) return 'https://annotated.click/mcp-hosted'
  return `${url.origin}/mcp-hosted`
}

function runTool(name, args, meetings) {
  const limit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? args.limit : 20

  if (name === 'list_meetings') {
    const query = typeof args.query === 'string' ? args.query.trim() : ''
    const rows = query ? searchMeetings(meetings, query, limit) : meetings.slice(0, limit)
    return textResult(JSON.stringify({ meetings: rows.map(listRow) }, null, 2))
  }

  if (name === 'search_meetings') {
    const query = typeof args.query === 'string' ? args.query.trim() : ''
    if (!query) return textResult('query is required', true)
    const rows = searchMeetings(meetings, query, limit)
    return textResult(JSON.stringify({ meetings: rows.map(listRow), query }, null, 2))
  }

  if (name === 'read_meeting') {
    const meetingId = typeof args.meetingId === 'string' ? args.meetingId.trim() : ''
    if (!meetingId) return textResult('meetingId is required', true)
    const meeting = findMeeting(meetings, meetingId)
    if (!meeting) return textResult(`No meeting matched ${meetingId}`, true)
    return textResult(JSON.stringify(meeting, null, 2))
  }

  return notImplemented(name)
}

function listRow(meeting) {
  return {
    id: meeting.id,
    title: meeting.title,
    status: meeting.status,
    people: meeting.people,
    topics: meeting.topics,
    source: meeting.source,
  }
}

async function meetingsForCall(request, env, overrides) {
  if (env && env.MCP_HOSTED_STUB === 'not-implemented') return { stub: true }
  const token = bearer(request)
  if (token && token.startsWith('amcp.')) {
    const session = verifySession(env, token)
    if (!session) return { error: 'That hosted MCP token is not valid. Create a new one from annotated.click/account.' }
    const store = meetingStore(env, overrides)
    if (!store) return { error: 'Cloud meetings are not configured on this server.' }
    return { meetings: await loadCloudMeetings(store, session.sub) }
  }
  if (token) {
    const store = meetingStore(env, overrides)
    if (!store) return { error: 'That credential is not a hosted MCP token.' }
    const user = await store.userFromToken(token)
    if (!user) return { error: 'That account token was not accepted.' }
    return { meetings: await loadCloudMeetings(store, user.id) }
  }
  if (!allowDemo(env)) {
    return {
      error:
        'Sign in before reading cloud meetings. POST /mcp-hosted/session with your annotated access token, or complete OAuth at /mcp-hosted/oauth/authorize. Local notes stay on `bun run mcp`.',
    }
  }
  return { meetings: demoMeetings(env) }
}

async function handleJsonRpc(request, env, message, overrides) {
  if (!message || typeof message !== 'object') {
    return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }
  }

  const { method, id, params } = message

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    }
  }

  if (method === 'notifications/initialized' || method === 'initialized') {
    return null
  }

  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } }
  }

  if (method === 'tools/call') {
    const toolName = params && params.name
    const args = params && params.arguments && typeof params.arguments === 'object' ? params.arguments : {}
    if (env && env.MCP_HOSTED_STUB === 'not-implemented') {
      return { jsonrpc: '2.0', id, result: notImplemented(toolName) }
    }
    const loaded = await meetingsForCall(request, env, overrides)
    if (loaded.error) return { jsonrpc: '2.0', id, result: textResult(loaded.error, true) }
    return { jsonrpc: '2.0', id, result: runTool(toolName, args, loaded.meetings || []) }
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} }
  }

  return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } }
}

function sseFrame(event, data) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

export async function handleMcpHosted(request, env, overrides = {}) {
  if (request.method === 'OPTIONS') return json({ ok: true }, 204)

  const path = mcpHostedPath(request.url)
  const oauth = await handleOAuthRequest(request, env || {}, path, {
    issuer: issuerFor(request, env || {}),
    resolveUser: async (token) => {
      const store = meetingStore(env || {}, overrides)
      if (!store) return null
      return store.userFromToken(token)
    },
  })
  if (oauth) return oauth

  if (path === '/mcp-hosted' && request.method === 'GET') {
    const authed = Boolean(env && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY)
    return json({
      ok: true,
      transport: 'http+json-rpc',
      sse: '/mcp-hosted/sse',
      message: 'POST /mcp-hosted/message with JSON-RPC body',
      oauth: '/mcp-hosted/oauth/authorize',
      session: 'POST /mcp-hosted/session',
      auth: authed ? 'signed-session' : 'demo',
      tools: TOOLS.map((tool) => tool.name),
    })
  }

  if (path === '/mcp-hosted/sse' && request.method === 'GET') {
    const stream = new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder()
        controller.enqueue(encoder.encode(sseFrame('endpoint', { post: '/mcp-hosted/message' })))
        controller.enqueue(
          encoder.encode(
            sseFrame('server', {
              name: SERVER_INFO.name,
              version: SERVER_INFO.version,
              protocolVersion: PROTOCOL_VERSION,
            }),
          ),
        )
        controller.close()
      },
    })
    return new Response(stream, {
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      },
    })
  }

  if (path === '/mcp-hosted/message' && request.method === 'POST') {
    let message
    try {
      message = await request.json()
    } catch {
      return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400)
    }
    const response = await handleJsonRpc(request, env, message, overrides)
    if (!response) return new Response(null, { status: 204 })
    return json(response)
  }

  return json({ ok: false, reason: 'not_found' }, 404)
}

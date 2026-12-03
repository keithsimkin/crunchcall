import { demoMeetings, findMeeting, searchMeetings } from './demo.mjs'

const PROTOCOL_VERSION = '2025-06-18'
const SERVER_INFO = { name: 'annotated-hosted-mcp', version: '0.1.0-stub' }

const TOOLS = [
  {
    name: 'list_meetings',
    description: 'List hosted meetings (demo data until OAuth and account storage land).',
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
    description: 'Search hosted meetings by title, people, topics, or transcript text.',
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
    description: 'Read summary and transcript for one hosted meeting.',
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

function runTool(env, name, args) {
  if (env.MCP_HOSTED_STUB === 'not-implemented') {
    return notImplemented(name)
  }

  const meetings = demoMeetings(env)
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

function handleJsonRpc(env, message) {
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
    const result = runTool(env, toolName, args)
    return { jsonrpc: '2.0', id, result }
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} }
  }

  return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } }
}

function sseFrame(event, data) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

export async function handleMcpHosted(request, env) {
  const path = mcpHostedPath(request.url)

  if (path === '/mcp-hosted' && request.method === 'GET') {
    return json({
      ok: true,
      transport: 'http+json-rpc',
      sse: '/mcp-hosted/sse',
      message: 'POST /mcp-hosted/message with JSON-RPC body',
      oauth: 'todo',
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
    const response = handleJsonRpc(env, message)
    if (!response) return new Response(null, { status: 204 })
    return json(response)
  }

  return json({ ok: false, reason: 'not_found' }, 404)
}
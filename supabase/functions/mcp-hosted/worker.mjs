import { demoMeetings, findMeeting, searchMeetings } from './demo.mjs'

const PROTOCOL_VERSION = '2025-06-18'
const SERVER_INFO = { name: 'annotated-hosted-mcp', version: '0.2.0' }

const TOOLS = [
  {
    name: 'list_meetings',
    description: 'List meetings in the signed-in annotated account (demo data until Supabase env + session token are set).',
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
    description: 'Search hosted meetings by title, people, topics, summary, action items, or transcript text.',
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
    description: 'Read summary, next steps, and transcript for one hosted meeting.',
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
      'content-type': 'application/json',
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

function bearer(request) {
  const header = request.headers.get('authorization') || ''
  const match = /^Bearer\s+(\S+)/i.exec(header)
  return match ? match[1] : ''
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

// --- Real account data (Supabase) -------------------------------------------

function configured(env) {
  return Boolean(env && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY)
}

function serviceHeaders(env, userToken) {
  const headers = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${userToken || env.SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  return headers
}

async function rest(env, fetchImpl, path, userToken) {
  const root = String(env.SUPABASE_URL).replace(/\/$/, '')
  const response = await fetchImpl(`${root}/rest/v1/${path}`, {
    headers: serviceHeaders(env, userToken),
  })
  if (!response.ok) throw new Error('supabase_unavailable')
  return response.json().catch(() => null)
}

async function userFromToken(env, fetchImpl, token) {
  if (!token) return null
  const root = String(env.SUPABASE_URL).replace(/\/$/, '')
  const response = await fetchImpl(`${root}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${token}` },
  })
  if (!response.ok) return null
  const user = await response.json().catch(() => null)
  if (!user || typeof user.id !== 'string') return null
  return { id: user.id, email: typeof user.email === 'string' ? user.email : '' }
}

async function workspaceIdsFor(env, fetchImpl, userId, userToken) {
  const rows = await rest(env, fetchImpl, `workspace_members?user_id=eq.${encodeURIComponent(userId)}&select=workspace_id`, userToken)
  return (Array.isArray(rows) ? rows : []).map((row) => row.workspace_id).filter((id) => typeof id === 'string')
}

async function listAccountMeetings(env, fetchImpl, workspaceIds, userToken) {
  if (!workspaceIds.length) return []
  const filter = workspaceIds.map((id) => encodeURIComponent(id)).join(',')
  const rows = await rest(
    env,
    fetchImpl,
    `meetings?workspace_id=in.(${filter})&select=id,title,status,people,topics,preview,source,started_at,created_at,updated_at&order=updated_at.desc&limit=200`,
    userToken,
  )
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    people: Array.isArray(row.people) ? row.people : [],
    topics: Array.isArray(row.topics) ? row.topics : [],
    source: row.source || '',
    summary: row.preview || '',
    startedAt: row.started_at || row.created_at || row.updated_at || null,
  }))
}

async function meetingIdsMatchingText(env, fetchImpl, query, userToken) {
  const terms = String(query || '').trim().split(/\s+/).filter(Boolean).slice(0, 4)
  const ids = new Set()
  for (const term of terms) {
    const pattern = encodeURIComponent(`%${term}%`)
    const rows = await rest(env, fetchImpl, `utterances?text=ilike.${pattern}&select=meeting_id&limit=50`, userToken).catch(() => null)
    for (const row of Array.isArray(rows) ? rows : []) {
      if (row && typeof row.meeting_id === 'string') ids.add(row.meeting_id)
    }
  }
  return ids
}

async function readAccountMeeting(env, fetchImpl, meeting, userToken) {
  const id = encodeURIComponent(meeting.id)
  const [notesRows, utteranceRows, actionRows] = await Promise.all([
    rest(env, fetchImpl, `notes?meeting_id=eq.${id}&select=summary,takeaways,markdown`, userToken),
    rest(env, fetchImpl, `utterances?meeting_id=eq.${id}&select=speaker,you,at_label,text&order=seq.asc`, userToken),
    rest(env, fetchImpl, `action_items?meeting_id=eq.${id}&select=text,owner,due&order=position.asc`, userToken),
  ])
  const notes = Array.isArray(notesRows) && notesRows[0] ? notesRows[0] : null
  return {
    id: meeting.id,
    title: meeting.title,
    status: meeting.status,
    people: meeting.people,
    topics: meeting.topics,
    source: meeting.source,
    summary: notes?.summary || meeting.summary || '',
    takeaways: notes && Array.isArray(notes.takeaways) ? notes.takeaways : [],
    markdown: notes?.markdown || '',
    actions: (Array.isArray(actionRows) ? actionRows : []).map((row) => ({
      text: row.text,
      owner: row.owner || null,
      due: row.due || null,
    })),
    transcript: (Array.isArray(utteranceRows) ? utteranceRows : []).map((row) => ({
      at: row.at_label || '',
      speaker: row.speaker || 'Speaker',
      you: row.you === true,
      text: row.text,
    })),
  }
}

async function runAccountTool(env, fetchImpl, token, name, args) {
  const user = await userFromToken(env, fetchImpl, token)
  if (!user) {
    return textResult(
      'Hosted MCP needs your annotated session: send Authorization: Bearer <access token> from a signed-in annotated account. Local notes are available anytime via the desktop MCP server.',
      true,
    )
  }
  const limit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.max(1, Math.min(100, args.limit)) : 20
  const workspaceIds = await workspaceIdsFor(env, fetchImpl, user.id, token)
  const meetings = await listAccountMeetings(env, fetchImpl, workspaceIds, token)

  if (name === 'list_meetings') {
    const query = typeof args.query === 'string' ? args.query.trim() : ''
    const rows = query ? searchMeetings(meetings, query, limit) : meetings.slice(0, limit)
    return textResult(JSON.stringify({ meetings: rows.map(listRow) }, null, 2))
  }

  if (name === 'search_meetings') {
    const query = typeof args.query === 'string' ? args.query.trim() : ''
    if (!query) return textResult('query is required', true)
    const localHits = searchMeetings(meetings, query, limit)
    const seen = new Set(localHits.map((row) => row.id))
    const textIds = await meetingIdsMatchingText(env, fetchImpl, query, token)
    const extra = meetings.filter((row) => textIds.has(row.id) && !seen.has(row.id))
    const rows = [...localHits, ...extra].slice(0, limit)
    return textResult(JSON.stringify({ meetings: rows.map(listRow), query }, null, 2))
  }

  if (name === 'read_meeting') {
    const meetingId = typeof args.meetingId === 'string' ? args.meetingId.trim() : ''
    if (!meetingId) return textResult('meetingId is required', true)
    const meeting = findMeeting(meetings, meetingId)
    if (!meeting) return textResult(`No meeting matched ${meetingId}`, true)
    const full = await readAccountMeeting(env, fetchImpl, meeting, token)
    return textResult(JSON.stringify(full, null, 2))
  }

  return notImplemented(name)
}

// --- Demo fallback (no Supabase env configured) ------------------------------

function runDemoTool(env, name, args) {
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

async function runTool(env, fetchImpl, token, name, args) {
  if (configured(env)) return runAccountTool(env, fetchImpl, token, name, args)
  return runDemoTool(env, name, args)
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

async function handleJsonRpc(env, fetchImpl, token, message) {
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
    const result = await runTool(env, fetchImpl, token, toolName, args)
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

export async function handleMcpHosted(request, env, overrides = {}) {
  const path = mcpHostedPath(request.url)
  const fetchImpl = overrides.fetchImpl || fetch
  const token = bearer(request)

  if (path === '/mcp-hosted' && request.method === 'GET') {
    return json({
      ok: true,
      transport: 'http+json-rpc',
      sse: '/mcp-hosted/sse',
      message: 'POST /mcp-hosted/message with JSON-RPC body',
      auth: 'Authorization: Bearer <annotated session access token>',
      oauth: 'todo',
      data: configured(env) ? 'account' : 'demo',
      tools: TOOLS.map((tool) => tool.name),
    })
  }

  if (path === '/mcp-hosted/sse' && request.method === 'GET') {
    const stream = new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder()
        controller.enqueue(
          encoder.encode(sseFrame('endpoint', { post: '/mcp-hosted/message' })),
        )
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
    const response = await handleJsonRpc(env, fetchImpl, token, message)
    if (!response) return new Response(null, { status: 204 })
    return json(response)
  }

  return json({ ok: false, reason: 'not_found' }, 404)
}

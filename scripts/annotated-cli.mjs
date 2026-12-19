#!/usr/bin/env bun

const DEFAULT_BASE = 'https://annotated.click'

export function usage() {
  return [
    'annotated meetings list [--json]',
    'annotated ask "<question>"',
    '',
    'Auth: ANNOTATED_TOKEN (Supabase user access token)',
    'Optional: ANNOTATED_API_BASE (default https://annotated.click), ANNOTATED_WORKSPACE_ID',
  ].join('\n')
}

async function requestJson(fetchImpl, url, token, init = {}) {
  const response = await fetchImpl(url, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      ...(init.headers || {}),
    },
  })
  const body = await response.json().catch(() => ({ ok: false, reason: `http_${response.status}` }))
  if (!response.ok && body.ok !== false) return { ok: false, reason: `http_${response.status}` }
  return body
}

export async function run(argv, env, fetchImpl = fetch, io = {}) {
  const log = io.log || ((line) => console.log(line))
  const error = io.error || ((line) => console.error(line))
  const token = String(env.ANNOTATED_TOKEN || env.ANNOTATED_API_TOKEN || '').trim()
  const base = String(env.ANNOTATED_API_BASE || DEFAULT_BASE).replace(/\/$/, '')
  const [command, sub, ...rest] = argv

  if (!command || command === 'help' || command === '--help' || command === '-h') {
    log(usage())
    return command ? 0 : 1
  }
  if (!token) {
    error('Set ANNOTATED_TOKEN to a Supabase user access token.')
    return 1
  }

  if (command === 'meetings' && sub === 'list') {
    const workspace = String(env.ANNOTATED_WORKSPACE_ID || '').trim()
    const query = workspace ? `?workspaceId=${encodeURIComponent(workspace)}` : ''
    const body = await requestJson(fetchImpl, `${base}/api/meetings${query}`, token)
    if (!body.ok) {
      error(body.reason || 'meetings_failed')
      return 1
    }
    const meetings = Array.isArray(body.meetings) ? body.meetings : []
    if (rest.includes('--json')) {
      log(JSON.stringify(meetings, null, 2))
      return 0
    }
    if (!meetings.length) {
      log('No meetings.')
      return 0
    }
    for (const meeting of meetings) {
      log(`${meeting.title || 'Untitled'}\t${meeting.status || ''}\t${meeting.id}`)
    }
    return 0
  }

  if (command === 'ask') {
    const question = [sub, ...rest].filter((part) => typeof part === 'string' && part.trim()).join(' ').trim()
    if (!question) {
      error('Usage: annotated ask "<question>"')
      return 1
    }
    const workspace = String(env.ANNOTATED_WORKSPACE_ID || '').trim()
    const body = await requestJson(fetchImpl, `${base}/api/meetings/ask`, token, {
      method: 'POST',
      body: JSON.stringify({ question, ...(workspace ? { workspaceId: workspace } : {}) }),
    })
    if (!body.ok) {
      error(body.reason || 'ask_failed')
      return 1
    }
    log(body.text || '')
    return 0
  }

  error(usage())
  return 1
}

if (import.meta.main) {
  const code = await run(process.argv.slice(2), process.env)
  process.exit(code)
}

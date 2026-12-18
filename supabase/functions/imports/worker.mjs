import crypto from 'node:crypto'
import { parseImportBundle } from '../../../imports/bundle.mjs'
import { isImportProvider } from '../../../imports/normalize.mjs'
import { createSupabaseMeetings } from '../meetings/worker.mjs'
import { applyImport } from './apply.mjs'
import { createMemoryBatches, createSupabaseBatches } from './store.mjs'

const MAX_BODY = 8 * 1024 * 1024

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    },
  })
}

export function importsPath(url) {
  const path = new URL(url).pathname.replace(/\/+$/, '') || '/'
  const match = path.match(/\/functions\/v1\/imports(\/.*)?$/)
  if (match) return match[1] || '/'
  return path
}

function canStore(env) {
  return Boolean(env && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY)
}

export function createDeps(env, overrides = {}) {
  const batches =
    overrides.batches ||
    (canStore(env)
      ? createSupabaseBatches({
          url: env.SUPABASE_URL,
          serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
          fetchImpl: overrides.fetch,
        })
      : createMemoryBatches())
  const meetings =
    overrides.meetings ||
    (canStore(env)
      ? createSupabaseMeetings({
          url: env.SUPABASE_URL,
          serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
          fetchImpl: overrides.fetch,
        })
      : null)
  return { batches, meetings }
}

function bearer(request) {
  const header = request.headers.get('authorization') || ''
  const match = /^Bearer\s+(\S+)/i.exec(header)
  return match ? match[1] : ''
}

function providerFromPath(path) {
  const match = path.match(/^\/api\/imports\/([^/]+)$/)
  if (!match) return ''
  return decodeURIComponent(match[1]).toLowerCase()
}

function isZip(bytes) {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b
}

/**
 * @param {Buffer} buffer
 * @param {string} contentType
 */
function readMultipart(buffer, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType)
  if (!match) return null
  const boundary = Buffer.from(`--${match[1] || match[2]}`)
  /** @type {{ name: string, filename: string, type: string, body: Buffer }[]} */
  const parts = []
  let start = buffer.indexOf(boundary)
  if (start < 0) return null
  start += boundary.length
  while (start < buffer.length) {
    if (buffer[start] === 45 && buffer[start + 1] === 45) break
    if (buffer[start] === 13 && buffer[start + 1] === 10) start += 2
    const next = buffer.indexOf(boundary, start)
    if (next < 0) break
    let chunk = buffer.subarray(start, next)
    if (chunk.length >= 2 && chunk[chunk.length - 2] === 13 && chunk[chunk.length - 1] === 10) {
      chunk = chunk.subarray(0, chunk.length - 2)
    }
    const headerEnd = chunk.indexOf('\r\n\r\n')
    if (headerEnd >= 0) {
      const header = chunk.subarray(0, headerEnd).toString('utf8')
      const body = chunk.subarray(headerEnd + 4)
      const nameMatch = /name="([^"]+)"/i.exec(header)
      const fileMatch = /filename="([^"]*)"/i.exec(header)
      const typeMatch = /content-type:\s*([^\r\n]+)/i.exec(header)
      parts.push({
        name: nameMatch ? nameMatch[1] : '',
        filename: fileMatch ? fileMatch[1] : '',
        type: typeMatch ? typeMatch[1].trim() : '',
        body,
      })
    }
    start = next + boundary.length
  }
  return parts
}

async function readBody(request) {
  const declared = Number(request.headers.get('content-length') || 0)
  if (Number.isFinite(declared) && declared > MAX_BODY) return { error: 'too_large' }
  const buf = Buffer.from(await request.arrayBuffer())
  if (buf.length > MAX_BODY) return { error: 'too_large' }
  const type = (request.headers.get('content-type') || '').toLowerCase()
  if (type.includes('multipart/form-data')) {
    const parts = readMultipart(buf, type)
    const file = parts && (parts.find((part) => part.filename) || parts.find((part) => part.name === 'file' || part.name === 'json' || part.name === 'payload'))
    if (!file) return { error: 'invalid_payload' }
    return { raw: file.body, payload: file.body, filename: file.filename }
  }
  if (type.includes('application/json') || type.includes('+json')) {
    const text = buf.toString('utf8')
    try {
      return { payload: JSON.parse(text), raw: text }
    } catch {
      return { error: 'invalid_json' }
    }
  }
  if (type.includes('zip') || isZip(buf)) return { payload: buf, raw: buf }
  const text = buf.toString('utf8')
  return { payload: text, raw: text }
}

async function resolveAccount(request, deps) {
  const token = bearer(request)
  if (!token) return { user: null }
  if (!deps.meetings) return { user: null, unverified: true }
  const user = await deps.meetings.userFromToken(token)
  if (!user) return { user: null, invalid: true }
  if (typeof deps.meetings.ensureProfile === 'function') await deps.meetings.ensureProfile(user.id)
  const workspaceId = await deps.meetings.ensurePersonalWorkspace(user.id, user.email)
  return { user, workspaceId }
}

function publicBatch(row) {
  return {
    id: row.id,
    provider: row.provider,
    externalId: row.external_id,
    title: row.title || (row.normalized && row.normalized.title) || '',
    status: row.status,
    meetingId: row.meeting_id || null,
    utteranceCount: row.utterance_count ?? (row.normalized && row.normalized.utterances ? row.normalized.utterances.length : 0),
    receivedAt: row.received_at || null,
    source: row.meeting_id ? 'import' : null,
  }
}

export async function handleImports(request, env, overrides = {}) {
  const path = importsPath(request.url)
  if (path === '/api/imports' && request.method === 'GET') {
    return json({
      ok: true,
      providers: ['fathom', 'fireflies', 'granola', 'readai'],
      formats: ['json', 'zip', 'markdown'],
      path: 'POST /api/imports/:provider',
      batches: 'GET /api/imports/batches',
      source: 'import',
    })
  }

  if (path === '/api/imports/batches') {
    if (request.method !== 'GET') return json({ ok: false, reason: 'method' }, 405)
    const deps = createDeps(env, overrides)
    const account = await resolveAccount(request, deps)
    if (!account.user) return json({ ok: false, reason: account.invalid ? 'auth' : 'auth' }, 401)
    try {
      const rows = await deps.batches.listBatches(account.user.id)
      return json({ ok: true, batches: rows.map(publicBatch) })
    } catch {
      return json({ ok: false, reason: 'unavailable' }, 503)
    }
  }

  const provider = providerFromPath(path)
  if (!provider) return json({ ok: false, reason: 'not_found' }, 404)
  if (request.method !== 'POST') return json({ ok: false, reason: 'method' }, 405)
  if (!isImportProvider(provider)) return json({ ok: false, reason: 'unknown_provider' }, 400)

  const body = await readBody(request)
  if (body.error === 'too_large') return json({ ok: false, reason: 'too_large' }, 413)
  if (body.error === 'invalid_json') return json({ ok: false, reason: 'invalid_json' }, 400)
  if (body.error) return json({ ok: false, reason: 'invalid_payload' }, 400)

  let parsed
  try {
    parsed = parseImportBundle(provider, body.payload)
  } catch (error) {
    const reason = error instanceof Error && error.message === 'unknown_provider' ? 'unknown_provider' : 'invalid_payload'
    return json({ ok: false, reason }, 400)
  }

  const deps = createDeps(env, overrides)
  const account = await resolveAccount(request, deps)
  if (account.invalid) return json({ ok: false, reason: 'auth' }, 401)

  const rawSha256 = crypto.createHash('sha256').update(body.raw).digest('hex')
  /** @type {object[]} */
  const meetings = []

  for (const normalized of parsed.meetings) {
    let meetingId = null
    let status = 'staged'
    if (account.user && deps.meetings) {
      try {
        const applied = await applyImport(deps.meetings, {
          userId: account.user.id,
          workspaceId: account.workspaceId,
          normalized,
        })
        meetingId = applied.meetingId
        status = 'applied'
      } catch {
        status = 'failed'
      }
    }
    try {
      const batch = await deps.batches.stageBatch({
        provider,
        externalId: normalized.externalId,
        normalized,
        rawSha256,
        status,
        meetingId,
        userId: account.user ? account.user.id : null,
        workspaceId: account.workspaceId || null,
        title: normalized.title,
      })
      meetings.push({
        batchId: batch && batch.id,
        externalId: normalized.externalId,
        title: normalized.title,
        utteranceCount: normalized.utterances.length,
        status: batch && batch.status ? batch.status : status,
        meetingId,
        source: meetingId ? 'import' : null,
        normalized,
      })
    } catch {
      meetings.push({
        externalId: normalized.externalId,
        title: normalized.title,
        utteranceCount: normalized.utterances.length,
        status: 'failed',
        meetingId: null,
        source: null,
        normalized,
      })
    }
  }

  const first = meetings[0]
  const applied = meetings.filter((row) => row.meetingId).length
  if (account.user && applied === 0 && meetings.every((row) => row.status === 'failed')) {
    return json({ ok: false, reason: 'unavailable' }, 503)
  }

  return json({
    ok: true,
    provider,
    count: meetings.length,
    batchId: first && first.batchId,
    externalId: first && first.externalId,
    title: first && first.title,
    utteranceCount: first && first.utteranceCount,
    staged: first && first.status ? first.status : 'staged',
    normalized: meetings.length === 1 ? first.normalized : undefined,
    meetings: meetings.map(({ normalized: _normalized, ...row }) => row),
    applied,
    source: applied > 0 ? 'import' : null,
    warnings: parsed.warnings,
  })
}

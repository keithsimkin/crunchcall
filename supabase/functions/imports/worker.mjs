import crypto from 'node:crypto'
import { parseProviderExport } from '../../../imports/providers/index.mjs'
import { isImportProvider } from '../../../imports/normalize.mjs'
import { createMemoryBatches, createSupabaseBatches } from './store.mjs'

const MAX_BODY = 2 * 1024 * 1024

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
  if (overrides.batches) return { batches: overrides.batches }
  if (canStore(env)) {
    return {
      batches: createSupabaseBatches({
        url: env.SUPABASE_URL,
        serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
        fetchImpl: overrides.fetch,
      }),
    }
  }
  return { batches: createMemoryBatches() }
}

function providerFromPath(path) {
  const match = path.match(/^\/api\/imports\/([^/]+)$/)
  if (!match) return ''
  return decodeURIComponent(match[1]).toLowerCase()
}

async function readBody(request) {
  const declared = Number(request.headers.get('content-length') || 0)
  if (Number.isFinite(declared) && declared > MAX_BODY) return { error: 'too_large' }
  const text = await request.text()
  if (text.length > MAX_BODY) return { error: 'too_large' }
  const type = request.headers.get('content-type') || ''
  if (type.includes('application/json')) {
    try {
      return { payload: JSON.parse(text), raw: text }
    } catch {
      return { error: 'invalid_json' }
    }
  }
  return { payload: text, raw: text }
}

export async function handleImports(request, env, overrides = {}) {
  const path = importsPath(request.url)
  if (path === '/api/imports' && request.method === 'GET') {
    return json({
      ok: true,
      providers: ['fathom', 'fireflies', 'granola', 'readai'],
      path: 'POST /api/imports/:provider',
    })
  }

  const provider = providerFromPath(path)
  if (!provider) return json({ ok: false, reason: 'not_found' }, 404)

  if (request.method !== 'POST') return json({ ok: false, reason: 'method' }, 405)

  if (!isImportProvider(provider)) return json({ ok: false, reason: 'unknown_provider' }, 400)

  const body = await readBody(request)
  if (body.error === 'too_large') return json({ ok: false, reason: 'too_large' }, 413)
  if (body.error === 'invalid_json') return json({ ok: false, reason: 'invalid_json' }, 400)

  let normalized
  try {
    normalized = parseProviderExport(provider, body.payload)
  } catch (error) {
    const reason = error instanceof Error && error.message === 'unknown_provider' ? 'unknown_provider' : 'invalid_payload'
    return json({ ok: false, reason, detail: error instanceof Error ? error.message : 'parse_error' }, 400)
  }

  const rawSha256 = crypto.createHash('sha256').update(body.raw || '').digest('hex')
  const deps = createDeps(env, overrides)

  let batch
  try {
    batch = await deps.batches.stageBatch({
      provider,
      externalId: normalized.externalId,
      normalized,
      rawSha256,
    })
  } catch {
    return json({ ok: false, reason: 'unavailable' }, 503)
  }

  return json({
    ok: true,
    provider,
    batchId: batch && batch.id,
    externalId: normalized.externalId,
    title: normalized.title,
    utteranceCount: normalized.utterances.length,
    staged: batch && batch.status ? batch.status : 'staged',
    normalized,
  })
}
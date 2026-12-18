import crypto from 'node:crypto'

function serviceHeaders(serviceKey, extra = {}) {
  return {
    apikey: serviceKey,
    authorization: `Bearer ${serviceKey}`,
    'content-type': 'application/json',
    ...extra,
  }
}

const BATCH_COLUMNS =
  'id,provider,external_id,received_at,status,normalized,raw_sha256,user_id,workspace_id,meeting_id,owner_key,title,utterance_count,detail'

function batchRow(id, record) {
  const normalized = record.normalized
  return {
    id,
    provider: record.provider,
    external_id: record.externalId,
    received_at: new Date().toISOString(),
    status: record.status || 'staged',
    normalized,
    raw_sha256: record.rawSha256,
    user_id: record.userId || null,
    workspace_id: record.workspaceId || null,
    meeting_id: record.meetingId || null,
    owner_key: record.userId || 'anon',
    title: record.title || (normalized && normalized.title) || '',
    utterance_count: normalized && Array.isArray(normalized.utterances) ? normalized.utterances.length : 0,
    detail: record.detail || null,
  }
}

export function createMemoryBatches() {
  /** @type {Map<string, object>} */
  const rows = new Map()
  return {
    async stageBatch(record) {
      const owner = record.userId || 'anon'
      const key = `${owner}:${record.provider}:${record.externalId}`
      const existing = rows.get(key)
      const row = batchRow(existing && existing.id ? existing.id : crypto.randomUUID(), record)
      rows.set(key, row)
      return row
    },
    async getBatch(provider, externalId, userId) {
      const owner = userId || 'anon'
      return rows.get(`${owner}:${provider}:${externalId}`) || null
    },
    async listBatches(userId) {
      const owner = userId || 'anon'
      return [...rows.values()]
        .filter((row) => row.owner_key === owner)
        .sort((a, b) => String(b.received_at).localeCompare(String(a.received_at)))
    },
  }
}

export function createSupabaseBatches({ url, serviceKey, fetchImpl }) {
  const root = String(url || '').replace(/\/$/, '')
  const fetchFn = fetchImpl || fetch

  async function rest(path, init) {
    const response = await fetchFn(`${root}/rest/v1/${path}`, {
      method: init && init.method ? init.method : 'GET',
      body: init && init.body,
      headers: serviceHeaders(serviceKey, init && init.headers),
    })
    const payload = await response.json().catch(() => null)
    if (!response.ok) {
      const error = new Error('supabase')
      error.reason = 'unavailable'
      throw error
    }
    return payload
  }

  return {
    async stageBatch(record) {
      const row = batchRow(undefined, record)
      delete row.id
      delete row.received_at
      const rows = await rest('import_batches?on_conflict=owner_key,provider,external_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify(row),
      })
      return Array.isArray(rows) ? rows[0] : rows
    },
    async getBatch(provider, externalId, userId) {
      const owner = encodeURIComponent(userId || 'anon')
      const rows = await rest(
        `import_batches?owner_key=eq.${owner}&provider=eq.${encodeURIComponent(provider)}&external_id=eq.${encodeURIComponent(externalId)}&select=${BATCH_COLUMNS}`,
      )
      return Array.isArray(rows) ? rows[0] || null : null
    },
    async listBatches(userId) {
      const owner = encodeURIComponent(userId || 'anon')
      const rows = await rest(
        `import_batches?owner_key=eq.${owner}&select=${BATCH_COLUMNS}&order=received_at.desc&limit=50`,
      )
      return Array.isArray(rows) ? rows : []
    },
  }
}

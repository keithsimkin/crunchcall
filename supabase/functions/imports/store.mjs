import crypto from 'node:crypto'

function serviceHeaders(serviceKey, extra = {}) {
  const headers = {
    apikey: serviceKey,
    authorization: `Bearer ${serviceKey}`,
    'content-type': 'application/json',
    ...extra,
  }
  return headers
}

export function createMemoryBatches() {
  /** @type {Map<string, object>} */
  const rows = new Map()
  return {
    async stageBatch(record) {
      const id = crypto.randomUUID()
      const key = `${record.provider}:${record.externalId}`
      const row = {
        id,
        provider: record.provider,
        external_id: record.externalId,
        received_at: new Date().toISOString(),
        status: 'staged',
        normalized: record.normalized,
        raw_sha256: record.rawSha256,
      }
      rows.set(key, row)
      return row
    },
    async getBatch(provider, externalId) {
      return rows.get(`${provider}:${externalId}`) || null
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
      const rows = await rest('import_batches?on_conflict=provider,external_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify({
          provider: record.provider,
          external_id: record.externalId,
          status: 'staged',
          normalized: record.normalized,
          raw_sha256: record.rawSha256,
        }),
      })
      return Array.isArray(rows) ? rows[0] : rows
    },
    async getBatch(provider, externalId) {
      const rows = await rest(
        `import_batches?provider=eq.${encodeURIComponent(provider)}&external_id=eq.${encodeURIComponent(externalId)}&select=id,provider,external_id,received_at,status,normalized,raw_sha256`,
      )
      return Array.isArray(rows) ? rows[0] || null : null
    },
  }
}
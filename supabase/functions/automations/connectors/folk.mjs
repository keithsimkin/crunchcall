import { postJson } from './http.mjs'
import { firstEmail, integrationConfig, summaryText } from '../payload.mjs'

function personId(payload) {
  const data = payload && payload.data
  const items = Array.isArray(data && data.items)
    ? data.items
    : Array.isArray(data)
      ? data
      : Array.isArray(payload && payload.items)
        ? payload.items
        : []
  const row = items[0]
  return row && row.id ? String(row.id) : ''
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, accessToken?: string, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const stored = integration && integration.credentialsEncrypted
  if (!stored || !String(stored).trim()) {
    log(JSON.stringify({ connector: 'folk', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'folk', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'folk', status: 'failed', message: 'bad_credentials' }
  const email = firstEmail(meeting, options, integrationConfig(integration))
  if (!email) return { provider: 'folk', status: 'skipped', message: 'no_email' }
  const listed = await postJson(
    `https://api.folk.app/v1/people?limit=1&filter[emails][eq]=${encodeURIComponent(email)}`,
    { method: 'GET', fetchImpl: deps.fetchImpl, token },
  )
  const id = listed.ok ? personId(listed.payload) : ''
  if (!listed.ok) {
    log(JSON.stringify({ connector: 'folk', status: 'failed', httpStatus: listed.status }))
    return { provider: 'folk', status: 'failed', message: listed.message || 'folk' }
  }
  if (!id) return { provider: 'folk', status: 'skipped', message: 'no_person' }
  const created = await postJson('https://api.folk.app/v1/notes', {
    fetchImpl: deps.fetchImpl,
    token,
    body: {
      entity: { id },
      visibility: 'public',
      content: summaryText(meeting),
    },
  })
  const noteId = created.payload && created.payload.data && created.payload.data.id
  if (!created.ok || !noteId) {
    log(JSON.stringify({ connector: 'folk', status: 'failed', httpStatus: created.status }))
    return { provider: 'folk', status: 'failed', message: created.message || 'folk' }
  }
  return { provider: 'folk', status: 'ok', message: 'note' }
}

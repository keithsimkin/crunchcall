import { postJson } from './http.mjs'
import { firstEmail, integrationConfig, summaryText } from '../payload.mjs'

function basicAuth(token) {
  return `Basic ${btoa(`${token}:`)}`
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, accessToken?: string, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const stored = integration && integration.credentialsEncrypted
  if (!stored || !String(stored).trim()) {
    log(JSON.stringify({ connector: 'ashby', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'ashby', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'ashby', status: 'failed', message: 'bad_credentials' }
  const email = firstEmail(meeting, options, integrationConfig(integration))
  if (!email) return { provider: 'ashby', status: 'skipped', message: 'no_email' }
  const headers = { authorization: basicAuth(token) }
  const found = await postJson('https://api.ashbyhq.com/candidate.search', {
    fetchImpl: deps.fetchImpl,
    headers,
    body: { email, limit: 1 },
  })
  const rows = found.ok && found.payload && Array.isArray(found.payload.results) ? found.payload.results : []
  if (!found.ok || (found.payload && found.payload.success === false)) {
    log(JSON.stringify({ connector: 'ashby', status: 'failed', httpStatus: found.status }))
    return { provider: 'ashby', status: 'failed', message: found.message || 'ashby' }
  }
  const candidate = rows[0]
  if (!candidate || !candidate.id) return { provider: 'ashby', status: 'skipped', message: 'no_match' }
  const noted = await postJson('https://api.ashbyhq.com/candidate.createNote', {
    fetchImpl: deps.fetchImpl,
    headers,
    body: {
      candidateId: String(candidate.id),
      note: summaryText(meeting),
      sendNotifications: false,
    },
  })
  const noteId = noted.payload && noted.payload.results && noted.payload.results.id
  if (!noted.ok || noted.payload?.success === false || !noteId) {
    log(JSON.stringify({ connector: 'ashby', status: 'failed', httpStatus: noted.status }))
    return { provider: 'ashby', status: 'failed', message: noted.message || 'ashby' }
  }
  const applications = Array.isArray(candidate.applicationIds) ? candidate.applicationIds : []
  return { provider: 'ashby', status: 'ok', message: applications.length ? 'application_note' : 'note' }
}

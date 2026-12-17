import { postJson } from './http.mjs'
import { firstEmail, htmlEscape, integrationConfig, summaryText } from '../payload.mjs'

async function contactId(email, token, fetchImpl) {
  if (!email) return ''
  const result = await postJson('https://api.hubapi.com/crm/v3/objects/contacts/search', {
    fetchImpl,
    token,
    body: {
      filterGroups: [{ filters: [{ propertyName: 'email', operator: 'EQ', value: email }] }],
      limit: 1,
    },
  })
  const row = result.ok && result.payload && Array.isArray(result.payload.results) ? result.payload.results[0] : null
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
    log(JSON.stringify({ connector: 'hubspot', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'hubspot', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'hubspot', status: 'failed', message: 'bad_credentials' }
  const email = firstEmail(meeting, options, integrationConfig(integration))
  const linked = await contactId(email, token, deps.fetchImpl)
  const note = {
    properties: {
      hs_timestamp: new Date().toISOString(),
      hs_note_body: htmlEscape(summaryText(meeting)),
    },
  }
  if (linked) {
    note.associations = [
      {
        to: { id: linked },
        types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }],
      },
    ]
  }
  const result = await postJson('https://api.hubapi.com/crm/v3/objects/notes', {
    fetchImpl: deps.fetchImpl,
    token,
    body: note,
  })
  if (!result.ok || !result.payload || !result.payload.id) {
    log(JSON.stringify({ connector: 'hubspot', status: 'failed', httpStatus: result.status }))
    return { provider: 'hubspot', status: 'failed', message: result.message || 'hubspot' }
  }
  return { provider: 'hubspot', status: 'ok', message: linked ? 'note_linked' : 'note' }
}

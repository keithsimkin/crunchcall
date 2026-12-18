import { getJson, postJson } from './http.mjs'
import { firstEmail, integrationConfig, meetingSubject, summaryText, textSetting } from '../payload.mjs'
import { parseCredentialRecord } from '../secrets.mjs'
import { ZOHO_API_HOSTS, assertAllowedUrl } from '../provider-urls.mjs'

function apiDomain(options, integration, credentialPlain) {
  const config = integrationConfig(integration)
  const record = parseCredentialRecord(credentialPlain)
  const fromToken = typeof record.api_domain === 'string' ? record.api_domain : ''
  return textSetting(options, config, 'apiDomain') || fromToken.trim() || 'https://www.zohoapis.com'
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, accessToken?: string, credentialPlain?: string, resolveHost?: (host: string) => Promise<string[]>, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const stored = integration && integration.credentialsEncrypted
  if (!stored || !String(stored).trim()) {
    log(JSON.stringify({ connector: 'zoho', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'zoho', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'zoho', status: 'failed', message: 'bad_credentials' }
  const email = firstEmail(meeting, options, integrationConfig(integration))
  if (!email) return { provider: 'zoho', status: 'skipped', message: 'no_email' }
  const allowed = await assertAllowedUrl(apiDomain(options, integration, deps.credentialPlain), ZOHO_API_HOSTS, deps.resolveHost)
  if (!allowed.ok) {
    log(JSON.stringify({ connector: 'zoho', status: 'failed', reason: allowed.reason }))
    return { provider: 'zoho', status: 'failed', message: allowed.reason }
  }
  const headers = { authorization: `Zoho-oauthtoken ${token}` }
  const search = await getJson(`${allowed.url}/crm/v8/Contacts/search?email=${encodeURIComponent(email)}`, {
    fetchImpl: deps.fetchImpl,
    headers,
  })
  if (!search.ok) {
    log(JSON.stringify({ connector: 'zoho', status: 'failed', httpStatus: search.status }))
    return { provider: 'zoho', status: 'failed', message: search.message || 'zoho' }
  }
  const row = search.payload && Array.isArray(search.payload.data) ? search.payload.data[0] : null
  if (!row || !row.id) return { provider: 'zoho', status: 'skipped', message: 'no_match' }
  const note = await postJson(`${allowed.url}/crm/v8/Contacts/${encodeURIComponent(String(row.id))}/Notes`, {
    fetchImpl: deps.fetchImpl,
    headers,
    body: {
      data: [{ Note_Title: meetingSubject(meeting).slice(0, 120), Note_Content: summaryText(meeting) }],
    },
  })
  const created = note.payload && Array.isArray(note.payload.data) ? note.payload.data[0] : null
  const ok = note.ok && created && (created.status === 'success' || created.code === 'SUCCESS')
  if (!ok) {
    log(JSON.stringify({ connector: 'zoho', status: 'failed', httpStatus: note.status }))
    return { provider: 'zoho', status: 'failed', message: note.message || 'zoho' }
  }
  return { provider: 'zoho', status: 'ok', message: 'note' }
}

import { postJson } from './http.mjs'
import { firstEmail, integrationConfig, summaryText } from '../payload.mjs'

const HEADERS = { 'Intercom-Version': '2.11' }

function intercomBase(config) {
  if (config.region === 'eu') return 'https://api.eu.intercom.io'
  if (config.region === 'au') return 'https://api.au.intercom.io'
  return 'https://api.intercom.io'
}

function contactId(payload) {
  const rows = payload && Array.isArray(payload.data) ? payload.data : []
  const row = rows[0]
  return row && row.id ? String(row.id) : ''
}

function conversationId(payload) {
  const rows = payload && Array.isArray(payload.conversations)
    ? payload.conversations
    : payload && Array.isArray(payload.data)
      ? payload.data
      : []
  const open = rows.find((row) => row && row.state === 'open') || rows[0]
  return open && open.id ? String(open.id) : ''
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, accessToken?: string, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const stored = integration && integration.credentialsEncrypted
  if (!stored || !String(stored).trim()) {
    log(JSON.stringify({ connector: 'intercom', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'intercom', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'intercom', status: 'failed', message: 'bad_credentials' }
  const config = integrationConfig(integration)
  const email = firstEmail(meeting, options, config)
  if (!email) return { provider: 'intercom', status: 'skipped', message: 'no_email' }
  const base = intercomBase(config)
  const found = await postJson(`${base}/contacts/search`, {
    fetchImpl: deps.fetchImpl,
    token,
    headers: HEADERS,
    body: { query: { field: 'email', operator: '=', value: email } },
  })
  const id = found.ok ? contactId(found.payload) : ''
  if (!found.ok) {
    log(JSON.stringify({ connector: 'intercom', status: 'failed', httpStatus: found.status }))
    return { provider: 'intercom', status: 'failed', message: found.message || 'intercom' }
  }
  if (!id) return { provider: 'intercom', status: 'skipped', message: 'no_contact' }
  let adminId = String((options && options.adminId) || config.adminId || '').trim()
  if (!adminId) {
    const me = await postJson(`${base}/me`, { method: 'GET', fetchImpl: deps.fetchImpl, token, headers: HEADERS })
    if (me.ok && me.payload && me.payload.id) adminId = String(me.payload.id)
  }
  const body = summaryText(meeting)
  const conversations = await postJson(`${base}/conversations/search`, {
    fetchImpl: deps.fetchImpl,
    token,
    headers: HEADERS,
    body: { query: { field: 'contact_ids', operator: '=', value: id } },
  })
  const thread = conversations.ok ? conversationId(conversations.payload) : ''
  if (thread && adminId) {
    const noted = await postJson(`${base}/conversations/${encodeURIComponent(thread)}/reply`, {
      fetchImpl: deps.fetchImpl,
      token,
      headers: HEADERS,
      body: { message_type: 'note', type: 'admin', admin_id: adminId, body },
    })
    if (noted.ok) return { provider: 'intercom', status: 'ok', message: 'conversation_note' }
  }
  const note = await postJson(`${base}/contacts/${encodeURIComponent(id)}/notes`, {
    fetchImpl: deps.fetchImpl,
    token,
    headers: HEADERS,
    body: adminId ? { body, admin_id: adminId } : { body },
  })
  if (!note.ok) {
    log(JSON.stringify({ connector: 'intercom', status: 'failed', httpStatus: note.status }))
    return { provider: 'intercom', status: 'failed', message: note.message || 'intercom' }
  }
  return { provider: 'intercom', status: 'ok', message: 'contact_note' }
}

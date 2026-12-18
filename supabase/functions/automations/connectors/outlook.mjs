import { postJson } from './http.mjs'
import { integrationConfig, meetingSubject, recipientList, summaryText } from '../payload.mjs'

function message(meeting, to) {
  return {
    subject: meetingSubject(meeting),
    body: { contentType: 'Text', content: summaryText(meeting) },
    toRecipients: to.map((address) => ({ emailAddress: { address } })),
  }
}

function wantsSend(options, integration) {
  const config = integrationConfig(integration)
  return options.send === true || config.send === true
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, accessToken?: string, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const stored = integration && integration.credentialsEncrypted
  if (!stored || !String(stored).trim()) {
    log(JSON.stringify({ connector: 'outlook', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'outlook', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'outlook', status: 'failed', message: 'bad_credentials' }
  const to = recipientList(meeting, options, integrationConfig(integration))
  if (!to.length) return { provider: 'outlook', status: 'skipped', message: 'no_recipient' }
  const send = wantsSend(options, integration)
  const result = await postJson(
    send ? 'https://graph.microsoft.com/v1.0/me/sendMail' : 'https://graph.microsoft.com/v1.0/me/messages',
    {
      fetchImpl: deps.fetchImpl,
      token,
      body: send ? { message: message(meeting, to), saveToSentItems: true } : message(meeting, to),
    },
  )
  if (!result.ok) {
    log(JSON.stringify({ connector: 'outlook', status: 'failed', httpStatus: result.status }))
    return { provider: 'outlook', status: 'failed', message: result.message || 'outlook' }
  }
  if (!send && (!result.payload || !result.payload.id)) {
    return { provider: 'outlook', status: 'failed', message: 'outlook' }
  }
  return { provider: 'outlook', status: 'ok', message: send ? 'sent' : 'draft' }
}

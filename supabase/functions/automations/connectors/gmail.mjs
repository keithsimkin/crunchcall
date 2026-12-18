import { postJson } from './http.mjs'
import { integrationConfig, meetingSubject, recipientList, summaryText } from '../payload.mjs'

function headerValue(value) {
  const clean = String(value || '').replace(/[\r\n]+/g, ' ').trim()
  if (/^[\u0020-\u007e]*$/.test(clean)) return clean
  const bytes = new TextEncoder().encode(clean)
  let bin = ''
  for (const byte of bytes) bin += String.fromCharCode(byte)
  return `=?UTF-8?B?${btoa(bin)}?=`
}

function rawMessage(to, subject, body) {
  const text = [`To: ${to.join(', ')}`, `Subject: ${headerValue(subject)}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', body].join('\r\n')
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (const byte of bytes) bin += String.fromCharCode(byte)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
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
    log(JSON.stringify({ connector: 'gmail', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'gmail', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'gmail', status: 'failed', message: 'bad_credentials' }
  const to = recipientList(meeting, options, integrationConfig(integration))
  if (!to.length) return { provider: 'gmail', status: 'skipped', message: 'no_recipient' }
  const send = wantsSend(options, integration)
  const raw = rawMessage(to, meetingSubject(meeting), summaryText(meeting))
  const result = await postJson(
    send ? 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send' : 'https://gmail.googleapis.com/gmail/v1/users/me/drafts',
    {
      fetchImpl: deps.fetchImpl,
      token,
      body: send ? { raw } : { message: { raw } },
    },
  )
  const id = result.payload && (result.payload.id || (result.payload.message && result.payload.message.id))
  if (!result.ok || !id) {
    log(JSON.stringify({ connector: 'gmail', status: 'failed', httpStatus: result.status }))
    return { provider: 'gmail', status: 'failed', message: result.message || 'gmail' }
  }
  return { provider: 'gmail', status: 'ok', message: send ? 'sent' : 'draft' }
}

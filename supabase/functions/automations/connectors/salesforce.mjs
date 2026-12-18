import { getJson, postJson } from './http.mjs'
import { firstEmail, integrationConfig, meetingSubject, summaryText, textSetting } from '../payload.mjs'
import { parseCredentialRecord } from '../secrets.mjs'
import { SALESFORCE_HOSTS, assertAllowedUrl } from '../provider-urls.mjs'

function soqlLiteral(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

function instanceUrl(options, integration, credentialPlain) {
  const config = integrationConfig(integration)
  const record = parseCredentialRecord(credentialPlain)
  const fromToken = typeof record.instance_url === 'string' ? record.instance_url : ''
  return textSetting(options, config, 'instanceUrl') || fromToken.trim()
}

async function findRecord(instance, email, token, fetchImpl) {
  for (const objectName of ['Contact', 'Lead']) {
    const query = `SELECT Id FROM ${objectName} WHERE Email = '${soqlLiteral(email)}' LIMIT 1`
    const result = await getJson(`${instance}/services/data/v61.0/query?q=${encodeURIComponent(query)}`, {
      fetchImpl,
      token,
    })
    if (!result.ok) return { error: result.message || 'salesforce' }
    const row = result.payload && Array.isArray(result.payload.records) ? result.payload.records[0] : null
    if (row && row.Id) return { id: String(row.Id), objectName }
  }
  return { id: '' }
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, accessToken?: string, credentialPlain?: string, resolveHost?: (host: string) => Promise<string[]>, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const stored = integration && integration.credentialsEncrypted
  if (!stored || !String(stored).trim()) {
    log(JSON.stringify({ connector: 'salesforce', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'salesforce', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'salesforce', status: 'failed', message: 'bad_credentials' }
  const email = firstEmail(meeting, options, integrationConfig(integration))
  if (!email) return { provider: 'salesforce', status: 'skipped', message: 'no_email' }
  const rawInstance = instanceUrl(options, integration, deps.credentialPlain)
  if (!rawInstance) return { provider: 'salesforce', status: 'failed', message: 'no_instance' }
  const allowed = await assertAllowedUrl(rawInstance, SALESFORCE_HOSTS, deps.resolveHost)
  if (!allowed.ok) {
    log(JSON.stringify({ connector: 'salesforce', status: 'failed', reason: allowed.reason }))
    return { provider: 'salesforce', status: 'failed', message: allowed.reason }
  }
  const found = await findRecord(allowed.url, email, token, deps.fetchImpl)
  if (found.error) {
    log(JSON.stringify({ connector: 'salesforce', status: 'failed', reason: found.error }))
    return { provider: 'salesforce', status: 'failed', message: found.error }
  }
  if (!found.id) return { provider: 'salesforce', status: 'skipped', message: 'no_match' }
  const subject = meetingSubject(meeting)
  const body = summaryText(meeting)
  const note = await postJson(`${allowed.url}/services/data/v61.0/sobjects/Note`, {
    fetchImpl: deps.fetchImpl,
    token,
    body: { Title: subject.slice(0, 80), Body: body, ParentId: found.id },
  })
  const task = await postJson(`${allowed.url}/services/data/v61.0/sobjects/Task`, {
    fetchImpl: deps.fetchImpl,
    token,
    body: {
      Subject: subject.slice(0, 255),
      Description: body,
      WhoId: found.id,
      Status: 'Completed',
      Priority: 'Normal',
    },
  })
  const noteOk = Boolean(note.ok && note.payload && note.payload.id)
  const taskOk = Boolean(task.ok && task.payload && task.payload.id)
  if (!noteOk && !taskOk) {
    log(JSON.stringify({ connector: 'salesforce', status: 'failed', httpStatus: note.status || task.status }))
    return { provider: 'salesforce', status: 'failed', message: note.message || task.message || 'salesforce' }
  }
  const message = noteOk && taskOk ? 'note_task' : noteOk ? 'note' : 'task'
  return { provider: 'salesforce', status: 'ok', message }
}

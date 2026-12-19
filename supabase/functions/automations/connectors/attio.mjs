import { postJson } from './http.mjs'
import { firstEmail, integrationConfig, meetingSubject, summaryText } from '../payload.mjs'

function recordId(payload) {
  const data = payload && payload.data
  const row = Array.isArray(data) ? data[0] : data
  const id = row && row.id
  if (!id) return ''
  if (typeof id === 'string') return id
  if (typeof id.record_id === 'string') return id.record_id
  return ''
}

function personName(email) {
  const local = email.split('@')[0].replace(/[._+-]+/g, ' ').trim().slice(0, 80) || 'Meeting'
  const parts = local.split(' ').filter(Boolean)
  const first = parts[0] || 'Meeting'
  const last = parts.slice(1).join(' ') || '-'
  return { first_name: first, last_name: last, full_name: local }
}

async function findOrCreate(email, token, fetchImpl) {
  const query = await postJson('https://api.attio.com/v2/objects/people/records/query', {
    fetchImpl,
    token,
    body: {
      filter: { email_addresses: { email_address: { $eq: email } } },
      limit: 1,
    },
  })
  if (!query.ok) return { error: query.message || 'attio' }
  const existing = recordId(query.payload)
  if (existing) return { id: existing, created: false }
  const created = await postJson('https://api.attio.com/v2/objects/people/records', {
    fetchImpl,
    token,
    body: {
      data: {
        values: {
          email_addresses: [{ email_address: email }],
          name: [personName(email)],
        },
      },
    },
  })
  const id = recordId(created.payload)
  if (!created.ok || !id) return { error: created.message || 'attio' }
  return { id, created: true }
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, accessToken?: string, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const stored = integration && integration.credentialsEncrypted
  if (!stored || !String(stored).trim()) {
    log(JSON.stringify({ connector: 'attio', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'attio', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'attio', status: 'failed', message: 'bad_credentials' }
  const email = firstEmail(meeting, options, integrationConfig(integration))
  if (!email) return { provider: 'attio', status: 'skipped', message: 'no_email' }
  const person = await findOrCreate(email, token, deps.fetchImpl)
  if (person.error || !person.id) {
    log(JSON.stringify({ connector: 'attio', status: 'failed', reason: person.error || 'attio' }))
    return { provider: 'attio', status: 'failed', message: person.error || 'attio' }
  }
  const note = await postJson('https://api.attio.com/v2/notes', {
    fetchImpl: deps.fetchImpl,
    token,
    body: {
      data: {
        parent_object: 'people',
        parent_record_id: person.id,
        title: meetingSubject(meeting),
        format: 'plaintext',
        content: summaryText(meeting),
      },
    },
  })
  const noteId = note.payload && note.payload.data && note.payload.data.id
  if (!note.ok || !noteId) {
    log(JSON.stringify({ connector: 'attio', status: 'failed', httpStatus: note.status }))
    return { provider: 'attio', status: 'failed', message: note.message || 'attio' }
  }
  return { provider: 'attio', status: 'ok', message: person.created ? 'record_note' : 'note' }
}

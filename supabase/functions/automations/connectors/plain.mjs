import { postJson } from './http.mjs'
import { firstEmail, integrationConfig, summaryText } from '../payload.mjs'

const ENDPOINT = 'https://core-api.uk.plain.com/graphql/v1'

const UPSERT = `mutation UpsertCustomer($input: UpsertCustomerInput!) {
  upsertCustomer(input: $input) {
    customer { id }
    error { message code }
  }
}`

const THREAD = `mutation CreateThread($input: CreateThreadInput!) {
  createThread(input: $input) {
    thread { id }
    error { message code }
  }
}`

function displayName(email) {
  const local = String(email || '').split('@')[0] || 'Customer'
  const name = local.replace(/[._+-]+/g, ' ').trim().slice(0, 80)
  return name || 'Customer'
}

function gqlError(result, key) {
  const errors = result.payload && Array.isArray(result.payload.errors) ? result.payload.errors : []
  if (errors.length) return 'plain'
  const node = result.payload && result.payload.data && result.payload.data[key]
  if (!node) return 'plain'
  if (node.error) return 'plain'
  return ''
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, accessToken?: string, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const stored = integration && integration.credentialsEncrypted
  if (!stored || !String(stored).trim()) {
    log(JSON.stringify({ connector: 'plain', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'plain', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'plain', status: 'failed', message: 'bad_credentials' }
  const email = firstEmail(meeting, options, integrationConfig(integration))
  if (!email) return { provider: 'plain', status: 'skipped', message: 'no_email' }
  const upserted = await postJson(ENDPOINT, {
    fetchImpl: deps.fetchImpl,
    token,
    body: {
      query: UPSERT,
      variables: {
        input: {
          identifier: { emailAddress: email },
          onCreate: {
            fullName: displayName(email),
            email: { email, isVerified: false },
          },
          onUpdate: {},
        },
      },
    },
  })
  const customer = upserted.payload && upserted.payload.data && upserted.payload.data.upsertCustomer
  const customerId = customer && customer.customer && customer.customer.id ? String(customer.customer.id) : ''
  if (!upserted.ok || gqlError(upserted, 'upsertCustomer') || !customerId) {
    log(JSON.stringify({ connector: 'plain', status: 'failed', httpStatus: upserted.status }))
    return { provider: 'plain', status: 'failed', message: 'plain' }
  }
  const title = String(meeting.title || 'Meeting').replace(/[\r\n]+/g, ' ').trim().slice(0, 200) || 'Meeting'
  const created = await postJson(ENDPOINT, {
    fetchImpl: deps.fetchImpl,
    token,
    body: {
      query: THREAD,
      variables: {
        input: {
          title,
          customerIdentifier: { customerId },
          components: [{ componentText: { text: summaryText(meeting) } }],
        },
      },
    },
  })
  const thread = created.payload && created.payload.data && created.payload.data.createThread
  const threadId = thread && thread.thread && thread.thread.id ? String(thread.thread.id) : ''
  if (!created.ok || gqlError(created, 'createThread') || !threadId) {
    log(JSON.stringify({ connector: 'plain', status: 'failed', httpStatus: created.status }))
    return { provider: 'plain', status: 'failed', message: 'plain' }
  }
  return { provider: 'plain', status: 'ok', message: 'thread' }
}

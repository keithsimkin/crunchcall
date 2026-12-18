import { postJson } from './http.mjs'
import { firstEmail, integrationConfig } from '../payload.mjs'
import { assertWebhookDestination } from '../ssrf.mjs'

const CLOUD_HOSTS = {
  'us.i.posthog.com': 'https://us.i.posthog.com',
  'us.posthog.com': 'https://us.i.posthog.com',
  'app.posthog.com': 'https://us.i.posthog.com',
  'eu.i.posthog.com': 'https://eu.i.posthog.com',
  'eu.posthog.com': 'https://eu.i.posthog.com',
}

async function captureOrigin(options, integration, resolveHost) {
  const config = integrationConfig(integration)
  const raw = (options && (options.host || options.url)) || config.host || 'https://us.i.posthog.com'
  const inspected = await assertWebhookDestination(raw, resolveHost)
  if (!inspected.ok) return inspected
  const origin = CLOUD_HOSTS[inspected.hostname] || new URL(inspected.url).origin
  return { ok: true, origin }
}

function distinctId(meeting, options, integration) {
  const config = integrationConfig(integration)
  const explicit = (options && options.distinctId) || config.distinctId
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim().slice(0, 200)
  const email = firstEmail(meeting, options, config)
  if (email) return email
  return `meeting:${String(meeting.id || 'unknown').slice(0, 120)}`
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, accessToken?: string, resolveHost?: (host: string) => Promise<string[]>, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const stored = integration && integration.credentialsEncrypted
  if (!stored || !String(stored).trim()) {
    log(JSON.stringify({ connector: 'posthog', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'posthog', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'posthog', status: 'failed', message: 'bad_credentials' }
  const origin = await captureOrigin(options, integration, deps.resolveHost)
  if (!origin.ok) return { provider: 'posthog', status: 'failed', message: origin.reason || 'invalid_url' }
  const id = distinctId(meeting, options, integration)
  const identified = id.includes('@')
  const result = await postJson(`${origin.origin}/i/v0/e/`, {
    fetchImpl: deps.fetchImpl,
    body: {
      api_key: token,
      event: 'meeting_ready',
      distinct_id: id,
      properties: {
        meeting_id: String(meeting.id || '').slice(0, 128),
        title: String(meeting.title || '').slice(0, 300),
        summary: String(meeting.summary || '').slice(0, 2000),
        takeaway_count: Array.isArray(meeting.takeaways) ? meeting.takeaways.length : 0,
        action_item_count: Array.isArray(meeting.actionItems) ? meeting.actionItems.length : 0,
        $process_person_profile: identified,
      },
    },
  })
  if (!result.ok) {
    log(JSON.stringify({ connector: 'posthog', status: 'failed', httpStatus: result.status }))
    return { provider: 'posthog', status: 'failed', message: result.message || 'posthog' }
  }
  return { provider: 'posthog', status: 'ok', message: 'captured' }
}

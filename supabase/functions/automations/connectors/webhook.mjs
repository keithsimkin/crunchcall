import { webhookPayload } from '../payload.mjs'
import { assertWebhookDestination } from '../ssrf.mjs'

function configuredUrl(integration, options, deps) {
  const fromOptions = options && typeof options.url === 'string' ? options.url.trim() : ''
  if (fromOptions) return fromOptions
  const config = integration && integration.config && typeof integration.config === 'object' ? integration.config : {}
  const fromConfig = typeof config.webhookUrl === 'string' ? config.webhookUrl.trim() : ''
  if (fromConfig) return fromConfig
  const plain = typeof deps.credentialPlain === 'string' ? deps.credentialPlain.trim() : ''
  if (plain.startsWith('https://') || plain.startsWith('http://')) return plain
  if (plain.startsWith('{')) {
    try {
      const value = JSON.parse(plain)
      const url = value && (value.webhookUrl || value.url || value.access_token)
      if (typeof url === 'string' && /^https:\/\//i.test(url.trim())) return url.trim()
    } catch {
      return ''
    }
  }
  return ''
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, credentialPlain?: string, resolveHost?: (host: string) => Promise<string[]>, event?: string, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const fetchImpl = deps.fetchImpl || fetch
  const url = configuredUrl(integration, options, deps)
  if (!url) {
    log(JSON.stringify({ connector: 'webhook', status: 'skipped', reason: 'no_url' }))
    return { provider: 'webhook', status: 'skipped', message: 'no_url' }
  }
  const verdict = await assertWebhookDestination(url, deps.resolveHost)
  if (!verdict.ok) {
    log(JSON.stringify({ connector: 'webhook', status: 'failed', reason: verdict.reason }))
    return { provider: 'webhook', status: 'failed', message: verdict.reason }
  }
  const payload = webhookPayload(meeting, deps.event)
  try {
    const response = await fetchImpl(verdict.url, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload),
    })
    if (response.status >= 300 && response.status < 400) {
      return { provider: 'webhook', status: 'failed', message: 'redirect' }
    }
    if (!response.ok) {
      log(JSON.stringify({ connector: 'webhook', status: 'failed', httpStatus: response.status }))
      return { provider: 'webhook', status: 'failed', message: `http_${response.status}` }
    }
    return { provider: 'webhook', status: 'ok' }
  } catch (err) {
    log(JSON.stringify({ connector: 'webhook', status: 'failed', error: String(err && err.message ? err.message : err) }))
    return { provider: 'webhook', status: 'failed', message: 'network' }
  }
}

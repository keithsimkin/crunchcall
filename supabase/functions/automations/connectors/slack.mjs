import { postJson } from './http.mjs'
import { htmlEscape, integrationConfig, summaryText } from '../payload.mjs'

function channelName(options, integration) {
  const config = integrationConfig(integration)
  const raw = (options && options.channel) || config.channel || ''
  return String(raw).trim().replace(/^#/, '').slice(0, 80)
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, accessToken?: string, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const stored = integration && integration.credentialsEncrypted
  if (!stored || !String(stored).trim()) {
    log(JSON.stringify({ connector: 'slack', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'slack', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'slack', status: 'failed', message: 'bad_credentials' }
  const channel = channelName(options, integration)
  if (!channel) return { provider: 'slack', status: 'skipped', message: 'no_channel' }
  const result = await postJson('https://slack.com/api/chat.postMessage', {
    fetchImpl: deps.fetchImpl,
    token,
    body: {
      channel,
      text: htmlEscape(summaryText(meeting)),
      unfurl_links: false,
      unfurl_media: false,
    },
  })
  if (!result.ok || !result.payload || result.payload.ok === false) {
    const reason = result.payload && typeof result.payload.error === 'string' ? result.payload.error : result.message || 'slack'
    log(JSON.stringify({ connector: 'slack', status: 'failed', reason }))
    return { provider: 'slack', status: 'failed', message: reason.slice(0, 80) }
  }
  return { provider: 'slack', status: 'ok', message: 'posted' }
}

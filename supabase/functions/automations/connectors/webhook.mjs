function webhookUrl(integration, options) {
  const fromOptions = options && typeof options.url === 'string' ? options.url.trim() : ''
  if (fromOptions) return fromOptions
  const cfg = integration && integration.config && typeof integration.config === 'object' ? integration.config : {}
  const fromConfig = typeof cfg.webhookUrl === 'string' ? cfg.webhookUrl.trim() : ''
  return fromConfig
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || console.log
  const fetchImpl = deps.fetchImpl || fetch
  const url = webhookUrl(integration, options)
  if (!url) {
    log(JSON.stringify({ connector: 'webhook', status: 'skipped', reason: 'no_url' }))
    return { provider: 'webhook', status: 'skipped', message: 'no_url' }
  }
  const payload = {
    event: 'meeting.summary',
    meeting: {
      id: meeting.id,
      title: meeting.title,
      summary: meeting.summary || '',
      takeaways: meeting.takeaways || [],
      actionItems: meeting.actionItems || [],
      startedAt: meeting.startedAt ?? null,
      endedAt: meeting.endedAt ?? null,
    },
  }
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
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
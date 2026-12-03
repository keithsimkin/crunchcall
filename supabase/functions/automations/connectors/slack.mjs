/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || console.log
  const creds = integration && integration.credentialsEncrypted
  if (!creds || !String(creds).trim()) {
    log(JSON.stringify({ connector: 'slack', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'slack', status: 'skipped', message: 'no_credentials' }
  }
  log(JSON.stringify({
    connector: 'slack',
    status: 'stub',
    meetingId: meeting.id,
    channel: options.channel || integration.config?.channel || '',
  }))
  return { provider: 'slack', status: 'ok', message: 'stub' }
}
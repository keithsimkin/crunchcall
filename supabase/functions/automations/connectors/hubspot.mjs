/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || console.log
  const creds = integration && integration.credentialsEncrypted
  if (!creds || !String(creds).trim()) {
    log(JSON.stringify({ connector: 'hubspot', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'hubspot', status: 'skipped', message: 'no_credentials' }
  }
  log(JSON.stringify({
    connector: 'hubspot',
    status: 'stub',
    meetingId: meeting.id,
  }))
  return { provider: 'hubspot', status: 'ok', message: 'stub' }
}
/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || console.log
  const creds = integration && integration.credentialsEncrypted
  if (!creds || !String(creds).trim()) {
    log(JSON.stringify({ connector: 'notion', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'notion', status: 'skipped', message: 'no_credentials' }
  }
  log(JSON.stringify({
    connector: 'notion',
    status: 'stub',
    meetingId: meeting.id,
    databaseId: options.databaseId || integration.config?.databaseId || '',
  }))
  return { provider: 'notion', status: 'ok', message: 'stub' }
}
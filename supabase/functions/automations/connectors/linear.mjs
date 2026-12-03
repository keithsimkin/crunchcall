/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || console.log
  const creds = integration && integration.credentialsEncrypted
  if (!creds || !String(creds).trim()) {
    log(JSON.stringify({ connector: 'linear', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'linear', status: 'skipped', message: 'no_credentials' }
  }
  log(JSON.stringify({
    connector: 'linear',
    status: 'stub',
    meetingId: meeting.id,
    teamId: options.teamId || integration.config?.teamId || '',
  }))
  return { provider: 'linear', status: 'ok', message: 'stub' }
}
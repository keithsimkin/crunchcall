import { postJson } from './http.mjs'
import { integrationConfig, summaryText } from '../payload.mjs'

const QUERY = `mutation IssueCreate($input: IssueCreateInput!) {
  issueCreate(input: $input) { success issue { id identifier url } }
}`

function teamId(options, integration) {
  const config = integrationConfig(integration)
  return String((options && options.teamId) || config.teamId || '').trim().slice(0, 80)
}

function targets(meeting) {
  if (meeting && meeting.actionItem && meeting.actionItem.text) return [meeting.actionItem]
  const items = Array.isArray(meeting && meeting.actionItems) ? meeting.actionItems.filter((item) => item && item.text) : []
  if (items.length) return items.slice(0, 20)
  return [{ text: (meeting && meeting.title) || 'Meeting notes' }]
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, accessToken?: string, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const stored = integration && integration.credentialsEncrypted
  if (!stored || !String(stored).trim()) {
    log(JSON.stringify({ connector: 'linear', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'linear', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'linear', status: 'failed', message: 'bad_credentials' }
  const team = teamId(options, integration)
  if (!team) return { provider: 'linear', status: 'skipped', message: 'no_team' }
  const description = summaryText(meeting)
  let created = 0
  for (const item of targets(meeting)) {
    const result = await postJson('https://api.linear.app/graphql', {
      fetchImpl: deps.fetchImpl,
      token,
      body: {
        query: QUERY,
        variables: {
          input: {
            teamId: team,
            title: String(item.text || meeting.title || 'Meeting notes').slice(0, 200),
            description,
          },
        },
      },
    })
    const success = result.ok && result.payload && result.payload.data && result.payload.data.issueCreate && result.payload.data.issueCreate.success === true
    if (!success) {
      log(JSON.stringify({ connector: 'linear', status: 'failed', created }))
      return { provider: 'linear', status: 'failed', message: created ? 'partial' : result.message || 'linear' }
    }
    created += 1
  }
  return { provider: 'linear', status: 'ok', message: `issues_${created}` }
}

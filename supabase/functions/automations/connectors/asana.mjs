import { postJson } from './http.mjs'
import { actionTargets, integrationConfig, summaryText, textSetting } from '../payload.mjs'

function projectId(options, integration) {
  const raw = textSetting(options, integrationConfig(integration), 'projectId')
  if (/^[0-9]{1,30}$/.test(raw)) return raw
  const match = raw.match(/[0-9]{8,20}/)
  return match ? match[0] : ''
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, accessToken?: string, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const stored = integration && integration.credentialsEncrypted
  if (!stored || !String(stored).trim()) {
    log(JSON.stringify({ connector: 'asana', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'asana', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'asana', status: 'failed', message: 'bad_credentials' }
  const project = projectId(options, integration)
  if (!project) return { provider: 'asana', status: 'skipped', message: 'no_project' }
  const notes = summaryText(meeting)
  let created = 0
  for (const item of actionTargets(meeting)) {
    const result = await postJson('https://app.asana.com/api/1.0/tasks', {
      fetchImpl: deps.fetchImpl,
      token,
      body: {
        data: {
          name: String(item.text || meeting.title || 'Meeting notes').slice(0, 255),
          notes,
          projects: [project],
        },
      },
    })
    const gid = result.payload && result.payload.data && result.payload.data.gid
    if (!result.ok || !gid) {
      log(JSON.stringify({ connector: 'asana', status: 'failed', created }))
      return { provider: 'asana', status: 'failed', message: created ? 'partial' : result.message || 'asana' }
    }
    created += 1
  }
  return { provider: 'asana', status: 'ok', message: `tasks_${created}` }
}

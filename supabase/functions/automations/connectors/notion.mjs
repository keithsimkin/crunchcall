import { postJson } from './http.mjs'
import { integrationConfig, summaryText } from '../payload.mjs'

function databaseId(options, integration) {
  const config = integrationConfig(integration)
  const raw = String((options && options.databaseId) || config.databaseId || '').trim()
  const match = raw.replace(/-/g, '').match(/[0-9a-f]{32}/i)
  return match ? match[0] : ''
}

function rich(text) {
  return [{ type: 'text', text: { content: String(text || '').slice(0, 1800) } }]
}

function blocks(meeting) {
  const children = []
  const summary = String(meeting.summary || '').trim()
  if (summary) {
    children.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: rich(summary) } })
  }
  const actions = Array.isArray(meeting.actionItems) ? meeting.actionItems : []
  if (actions.length) {
    children.push({
      object: 'block',
      type: 'heading_2',
      heading_2: { rich_text: rich('Actions') },
    })
    for (const item of actions.slice(0, 40)) {
      const who = item && item.owner ? ` — ${item.owner}` : ''
      children.push({
        object: 'block',
        type: 'bulleted_list_item',
        bulleted_list_item: { rich_text: rich(`${item && item.text ? item.text : ''}${who}`) },
      })
    }
  }
  if (!children.length) {
    children.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: rich(summaryText(meeting)) } })
  }
  return children
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, accessToken?: string, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const stored = integration && integration.credentialsEncrypted
  if (!stored || !String(stored).trim()) {
    log(JSON.stringify({ connector: 'notion', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'notion', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'notion', status: 'failed', message: 'bad_credentials' }
  const database = databaseId(options, integration)
  if (!database) return { provider: 'notion', status: 'skipped', message: 'no_database' }
  const config = integrationConfig(integration)
  const titleProperty = String((options && options.titleProperty) || config.titleProperty || 'Name').slice(0, 80)
  const result = await postJson('https://api.notion.com/v1/pages', {
    fetchImpl: deps.fetchImpl,
    token,
    headers: { 'notion-version': '2022-06-28' },
    body: {
      parent: { database_id: database },
      properties: {
        [titleProperty]: { title: [{ type: 'text', text: { content: String(meeting.title || 'Meeting').slice(0, 200) } }] },
      },
      children: blocks(meeting),
    },
  })
  if (!result.ok || !result.payload || typeof result.payload.id !== 'string') {
    log(JSON.stringify({ connector: 'notion', status: 'failed', httpStatus: result.status }))
    return { provider: 'notion', status: 'failed', message: result.message || 'notion' }
  }
  return { provider: 'notion', status: 'ok', message: 'page' }
}

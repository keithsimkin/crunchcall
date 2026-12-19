import { postJson } from './http.mjs'
import { actionTargets, integrationConfig, textSetting } from '../payload.mjs'
import { parseCredentialRecord } from '../secrets.mjs'

const WITH_GROUP = `mutation ($boardId: ID!, $itemName: String!, $groupId: String!) {
  create_item(board_id: $boardId, item_name: $itemName, group_id: $groupId) { id }
}`

const WITHOUT_GROUP = `mutation ($boardId: ID!, $itemName: String!) {
  create_item(board_id: $boardId, item_name: $itemName) { id }
}`

function boardId(options, integration) {
  const raw = textSetting(options, integrationConfig(integration), 'boardId')
  if (/^[0-9]{1,20}$/.test(raw)) return raw
  const match = raw.match(/boards\/([0-9]{1,20})/)
  return match ? match[1] : ''
}

function authorizationHeader(credentialPlain, accessToken) {
  const record = parseCredentialRecord(credentialPlain)
  if (record.authorization === 'bearer') return `Bearer ${accessToken}`
  return accessToken
}

/** @param {import('./types.mjs').MeetingSummary} meeting */
/** @param {import('./types.mjs').IntegrationRow | null} integration */
/** @param {Record<string, unknown>} [options] */
/** @param {{ fetchImpl?: typeof fetch, accessToken?: string, credentialPlain?: string, log?: (msg: string) => void }} [deps] */
export async function sendSummary(meeting, integration, options = {}, deps = {}) {
  const log = deps.log || (() => {})
  const stored = integration && integration.credentialsEncrypted
  if (!stored || !String(stored).trim()) {
    log(JSON.stringify({ connector: 'monday', status: 'skipped', reason: 'no_credentials' }))
    return { provider: 'monday', status: 'skipped', message: 'no_credentials' }
  }
  const token = typeof deps.accessToken === 'string' ? deps.accessToken.trim() : ''
  if (!token) return { provider: 'monday', status: 'failed', message: 'bad_credentials' }
  const board = boardId(options, integration)
  if (!board) return { provider: 'monday', status: 'skipped', message: 'no_board' }
  const group = textSetting(options, integrationConfig(integration), 'groupId').slice(0, 80)
  const authorization = authorizationHeader(deps.credentialPlain, token)
  let created = 0
  for (const item of actionTargets(meeting)) {
    const result = await postJson('https://api.monday.com/v2', {
      fetchImpl: deps.fetchImpl,
      headers: { authorization, 'API-Version': '2024-10' },
      body: {
        query: group ? WITH_GROUP : WITHOUT_GROUP,
        variables: {
          boardId: board,
          itemName: String(item.text || meeting.title || 'Meeting notes').slice(0, 255),
          ...(group ? { groupId: group } : {}),
        },
      },
    })
    const id = result.payload && result.payload.data && result.payload.data.create_item && result.payload.data.create_item.id
    const errors = result.payload && Array.isArray(result.payload.errors) && result.payload.errors.length
    if (!result.ok || errors || !id) {
      log(JSON.stringify({ connector: 'monday', status: 'failed', created }))
      return { provider: 'monday', status: 'failed', message: created ? 'partial' : result.message || 'monday' }
    }
    created += 1
  }
  return { provider: 'monday', status: 'ok', message: `items_${created}` }
}

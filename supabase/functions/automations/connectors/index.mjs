import * as slack from './slack.mjs'
import * as notion from './notion.mjs'
import * as linear from './linear.mjs'
import * as hubspot from './hubspot.mjs'
import * as webhook from './webhook.mjs'
import * as zapier from './zapier.mjs'
import * as make from './make.mjs'
import * as salesforce from './salesforce.mjs'
import * as attio from './attio.mjs'
import * as gmail from './gmail.mjs'
import * as outlook from './outlook.mjs'
import * as asana from './asana.mjs'
import * as monday from './monday.mjs'
import * as zoho from './zoho.mjs'
import * as folk from './folk.mjs'
import * as intercom from './intercom.mjs'
import * as plain from './plain.mjs'
import * as posthog from './posthog.mjs'
import * as ashby from './ashby.mjs'
import { openCredentials, parseAccessToken } from '../secrets.mjs'

const MAP = {
  slack,
  notion,
  linear,
  hubspot,
  webhook,
  zapier,
  make,
  salesforce,
  attio,
  gmail,
  outlook,
  asana,
  monday,
  zoho,
  folk,
  intercom,
  plain,
  posthog,
  ashby,
}

export function getConnector(name) {
  return MAP[name] || null
}

/**
 * @param {import('./types.mjs').MeetingSummary} meeting
 * @param {{ connector: string, integrationId?: string, options?: Record<string, unknown> }[]} actions
 * @param {Map<string, import('./types.mjs').IntegrationRow>} integrationsById
 * @param {{ fetchImpl?: typeof fetch, resolveHost?: (host: string) => Promise<string[]>, env?: Record<string, string>, event?: string, log?: (msg: string) => void }} deps
 */
export async function runActions(meeting, actions, integrationsById, deps = {}) {
  const out = []
  for (const action of actions) {
    const mod = getConnector(action.connector)
    if (!mod) {
      out.push({ provider: action.connector, status: 'failed', message: 'unknown_connector' })
      continue
    }
    let integration = null
    if (action.integrationId) {
      integration = integrationsById.get(action.integrationId) || null
    } else {
      for (const row of integrationsById.values()) {
        if (row.provider === action.connector) {
          integration = row
          break
        }
      }
    }
    const credentialPlain = integration ? await openCredentials(integration.credentialsEncrypted, deps.env || {}) : ''
    const result = await mod.sendSummary(meeting, integration, action.options || {}, {
      ...deps,
      accessToken: parseAccessToken(credentialPlain),
      credentialPlain,
    })
    out.push(result)
  }
  return out
}
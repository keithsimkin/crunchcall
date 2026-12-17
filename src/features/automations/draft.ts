export const AUTOMATION_RULE_NAME = 'Post meeting notes'

export type AutomationTrigger = 'meeting.ready' | 'action_item.created'

export type AutomationForm = {
  enabled: boolean
  trigger: AutomationTrigger
  slackChannel: string
  notionDatabaseId: string
  webhookUrl: string
  linearTeamId: string
  hubspotEmail: string
  logHubspot: boolean
}

export type StoredRule = {
  id: string
  name: string
  enabled: boolean
  rule: {
    trigger?: { type?: string }
    actions?: { connector?: string; integrationId?: string; options?: Record<string, unknown> }[]
  }
}

export type StoredIntegration = {
  id: string
  provider: string
  config?: Record<string, unknown>
  hasCredentials?: boolean
}

type RuleAction = {
  connector: string
  integrationId?: string
  options: Record<string, string>
}

export function emptyForm(): AutomationForm {
  return {
    enabled: true,
    trigger: 'meeting.ready',
    slackChannel: '',
    notionDatabaseId: '',
    webhookUrl: '',
    linearTeamId: '',
    hubspotEmail: '',
    logHubspot: false,
  }
}

function textOption(options: Record<string, unknown> | undefined, key: string) {
  const value = options?.[key]
  return typeof value === 'string' ? value : ''
}

function textConfig(config: Record<string, unknown> | undefined, key: string) {
  const value = config?.[key]
  return typeof value === 'string' ? value : ''
}

export function formFromRemote(rules: StoredRule[], integrations: StoredIntegration[]) {
  const rule = rules.find((item) => item.name === AUTOMATION_RULE_NAME) || null
  const form = emptyForm()
  const slack = integrations.find((item) => item.provider === 'slack')
  const notion = integrations.find((item) => item.provider === 'notion')
  const hook = integrations.find((item) => item.provider === 'webhook')
  const linear = integrations.find((item) => item.provider === 'linear')
  const hubspot = integrations.find((item) => item.provider === 'hubspot')
  const actions = rule && Array.isArray(rule.rule?.actions) ? rule.rule.actions : []
  const slackAction = actions.find((item) => item.connector === 'slack')
  const notionAction = actions.find((item) => item.connector === 'notion')
  const hookAction = actions.find((item) => item.connector === 'webhook')
  const linearAction = actions.find((item) => item.connector === 'linear')
  const hubspotAction = actions.find((item) => item.connector === 'hubspot')
  form.slackChannel = textOption(slackAction?.options, 'channel') || textConfig(slack?.config, 'channel')
  form.notionDatabaseId = textOption(notionAction?.options, 'databaseId') || textConfig(notion?.config, 'databaseId')
  form.webhookUrl = textOption(hookAction?.options, 'url') || textConfig(hook?.config, 'webhookUrl')
  form.linearTeamId = textOption(linearAction?.options, 'teamId') || textConfig(linear?.config, 'teamId')
  form.hubspotEmail = textOption(hubspotAction?.options, 'email') || textConfig(hubspot?.config, 'email')
  form.logHubspot = Boolean(hubspotAction) || hubspot?.config?.logNotes === true
  if (rule) {
    form.enabled = rule.enabled !== false
    const trigger = rule.rule?.trigger?.type
    form.trigger =
      trigger === 'action_item.created' || trigger === 'action_item_created' ? 'action_item.created' : 'meeting.ready'
  }
  return { form, ruleId: rule ? rule.id : null }
}

export function buildRule(
  form: AutomationForm,
  ids: { slack?: string; notion?: string; webhook?: string; linear?: string; hubspot?: string },
) {
  const actions: RuleAction[] = []
  const channel = form.slackChannel.trim().replace(/^#/, '')
  if (channel) {
    actions.push({
      connector: 'slack',
      ...(ids.slack ? { integrationId: ids.slack } : {}),
      options: { channel },
    })
  }
  const databaseId = form.notionDatabaseId.trim()
  if (databaseId) {
    actions.push({
      connector: 'notion',
      ...(ids.notion ? { integrationId: ids.notion } : {}),
      options: { databaseId },
    })
  }
  const url = form.webhookUrl.trim()
  if (url) {
    actions.push({
      connector: 'webhook',
      ...(ids.webhook ? { integrationId: ids.webhook } : {}),
      options: { url },
    })
  }
  const teamId = form.linearTeamId.trim()
  if (teamId) {
    actions.push({
      connector: 'linear',
      ...(ids.linear ? { integrationId: ids.linear } : {}),
      options: { teamId },
    })
  }
  if (form.logHubspot) {
    const email = form.hubspotEmail.trim()
    actions.push({
      connector: 'hubspot',
      ...(ids.hubspot ? { integrationId: ids.hubspot } : {}),
      options: email ? { email } : {},
    })
  }
  if (!actions.length) return { ok: false as const, reason: 'actions' }
  return {
    ok: true as const,
    name: AUTOMATION_RULE_NAME,
    enabled: form.enabled,
    rule: {
      version: 1 as const,
      trigger: { type: form.trigger },
      actions,
    },
  }
}

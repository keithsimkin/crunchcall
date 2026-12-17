export const AUTOMATION_RULE_NAME = 'Post meeting notes'

export type AutomationTrigger = 'meeting.ready' | 'action_item.created'

export type IntercomRegion = 'us' | 'eu' | 'au'

export type AutomationForm = {
  enabled: boolean
  trigger: AutomationTrigger
  slackChannel: string
  notionDatabaseId: string
  webhookUrl: string
  linearTeamId: string
  hubspotEmail: string
  logHubspot: boolean
  logFolk: boolean
  folkEmail: string
  logIntercom: boolean
  intercomEmail: string
  intercomRegion: IntercomRegion
  logPlain: boolean
  plainEmail: string
  logPosthog: boolean
  posthogHost: string
  posthogDistinctId: string
  logAshby: boolean
  ashbyEmail: string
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
    logFolk: false,
    folkEmail: '',
    logIntercom: false,
    intercomEmail: '',
    intercomRegion: 'us',
    logPlain: false,
    plainEmail: '',
    logPosthog: false,
    posthogHost: '',
    posthogDistinctId: '',
    logAshby: false,
    ashbyEmail: '',
  }
}

function regionOf(value: string): IntercomRegion {
  if (value === 'eu' || value === 'au') return value
  return 'us'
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
  const folk = integrations.find((item) => item.provider === 'folk')
  const intercom = integrations.find((item) => item.provider === 'intercom')
  const plain = integrations.find((item) => item.provider === 'plain')
  const posthog = integrations.find((item) => item.provider === 'posthog')
  const ashby = integrations.find((item) => item.provider === 'ashby')
  const actions = rule && Array.isArray(rule.rule?.actions) ? rule.rule.actions : []
  const slackAction = actions.find((item) => item.connector === 'slack')
  const notionAction = actions.find((item) => item.connector === 'notion')
  const hookAction = actions.find((item) => item.connector === 'webhook')
  const linearAction = actions.find((item) => item.connector === 'linear')
  const hubspotAction = actions.find((item) => item.connector === 'hubspot')
  const folkAction = actions.find((item) => item.connector === 'folk')
  const intercomAction = actions.find((item) => item.connector === 'intercom')
  const plainAction = actions.find((item) => item.connector === 'plain')
  const posthogAction = actions.find((item) => item.connector === 'posthog')
  const ashbyAction = actions.find((item) => item.connector === 'ashby')
  form.slackChannel = textOption(slackAction?.options, 'channel') || textConfig(slack?.config, 'channel')
  form.notionDatabaseId = textOption(notionAction?.options, 'databaseId') || textConfig(notion?.config, 'databaseId')
  form.webhookUrl = textOption(hookAction?.options, 'url') || textConfig(hook?.config, 'webhookUrl')
  form.linearTeamId = textOption(linearAction?.options, 'teamId') || textConfig(linear?.config, 'teamId')
  form.hubspotEmail = textOption(hubspotAction?.options, 'email') || textConfig(hubspot?.config, 'email')
  form.logHubspot = Boolean(hubspotAction) || hubspot?.config?.logNotes === true
  form.folkEmail = textOption(folkAction?.options, 'email') || textConfig(folk?.config, 'email')
  form.logFolk = Boolean(folkAction) || folk?.config?.logFolk === true
  form.intercomEmail = textOption(intercomAction?.options, 'email') || textConfig(intercom?.config, 'email')
  form.intercomRegion = regionOf(textOption(intercomAction?.options, 'region') || textConfig(intercom?.config, 'region'))
  form.logIntercom = Boolean(intercomAction) || intercom?.config?.logIntercom === true
  form.plainEmail = textOption(plainAction?.options, 'email') || textConfig(plain?.config, 'email')
  form.logPlain = Boolean(plainAction) || plain?.config?.logPlain === true
  form.posthogHost = textOption(posthogAction?.options, 'host') || textConfig(posthog?.config, 'host')
  form.posthogDistinctId = textOption(posthogAction?.options, 'distinctId') || textConfig(posthog?.config, 'distinctId')
  form.logPosthog = Boolean(posthogAction) || posthog?.config?.logPosthog === true
  form.ashbyEmail = textOption(ashbyAction?.options, 'email') || textConfig(ashby?.config, 'email')
  form.logAshby = Boolean(ashbyAction) || ashby?.config?.logAshby === true
  if (rule) {
    form.enabled = rule.enabled !== false
    const trigger = rule.rule?.trigger?.type
    form.trigger =
      trigger === 'action_item.created' || trigger === 'action_item_created' ? 'action_item.created' : 'meeting.ready'
  }
  return { form, ruleId: rule ? rule.id : null }
}

function emailOptions(email: string, extra?: Record<string, string>) {
  const options: Record<string, string> = { ...(extra || {}) }
  const trimmed = email.trim()
  if (trimmed) options.email = trimmed
  return options
}

export function buildRule(
  form: AutomationForm,
  ids: {
    slack?: string
    notion?: string
    webhook?: string
    linear?: string
    hubspot?: string
    folk?: string
    intercom?: string
    plain?: string
    posthog?: string
    ashby?: string
  },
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
  if (form.logFolk) {
    actions.push({
      connector: 'folk',
      ...(ids.folk ? { integrationId: ids.folk } : {}),
      options: emailOptions(form.folkEmail),
    })
  }
  if (form.logIntercom) {
    actions.push({
      connector: 'intercom',
      ...(ids.intercom ? { integrationId: ids.intercom } : {}),
      options: emailOptions(form.intercomEmail, { region: form.intercomRegion }),
    })
  }
  if (form.logPlain) {
    actions.push({
      connector: 'plain',
      ...(ids.plain ? { integrationId: ids.plain } : {}),
      options: emailOptions(form.plainEmail),
    })
  }
  if (form.logPosthog) {
    const host = form.posthogHost.trim()
    const distinctId = form.posthogDistinctId.trim()
    actions.push({
      connector: 'posthog',
      ...(ids.posthog ? { integrationId: ids.posthog } : {}),
      options: {
        ...(host ? { host } : {}),
        ...(distinctId ? { distinctId } : {}),
      },
    })
  }
  if (form.logAshby) {
    actions.push({
      connector: 'ashby',
      ...(ids.ashby ? { integrationId: ids.ashby } : {}),
      options: emailOptions(form.ashbyEmail),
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

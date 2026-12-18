export const AUTOMATION_RULE_NAME = 'Post meeting notes'

export type AutomationTrigger = 'meeting.ready' | 'action_item.created'

export type OAuthProvider =
  | 'slack'
  | 'notion'
  | 'linear'
  | 'hubspot'
  | 'salesforce'
  | 'attio'
  | 'gmail'
  | 'outlook'
  | 'asana'
  | 'monday'
  | 'zoho'

export type ApiKeyProvider = 'folk' | 'intercom' | 'plain' | 'posthog' | 'ashby'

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
  logSalesforce: boolean
  salesforceEmail: string
  salesforceInstanceUrl: string
  logAttio: boolean
  attioEmail: string
  saveGmail: boolean
  gmailTo: string
  saveOutlook: boolean
  outlookTo: string
  asanaProjectId: string
  mondayBoardId: string
  mondayGroupId: string
  logZoho: boolean
  zohoEmail: string
  zohoApiDomain: string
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

export type AutomationIds = {
  slack?: string
  notion?: string
  webhook?: string
  linear?: string
  hubspot?: string
  salesforce?: string
  attio?: string
  gmail?: string
  outlook?: string
  asana?: string
  monday?: string
  zoho?: string
  folk?: string
  intercom?: string
  plain?: string
  posthog?: string
  ashby?: string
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
    logSalesforce: false,
    salesforceEmail: '',
    salesforceInstanceUrl: '',
    logAttio: false,
    attioEmail: '',
    saveGmail: false,
    gmailTo: '',
    saveOutlook: false,
    outlookTo: '',
    asanaProjectId: '',
    mondayBoardId: '',
    mondayGroupId: '',
    logZoho: false,
    zohoEmail: '',
    zohoApiDomain: '',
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
  const salesforce = integrations.find((item) => item.provider === 'salesforce')
  const attio = integrations.find((item) => item.provider === 'attio')
  const gmail = integrations.find((item) => item.provider === 'gmail')
  const outlook = integrations.find((item) => item.provider === 'outlook')
  const asana = integrations.find((item) => item.provider === 'asana')
  const monday = integrations.find((item) => item.provider === 'monday')
  const zoho = integrations.find((item) => item.provider === 'zoho')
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
  const salesforceAction = actions.find((item) => item.connector === 'salesforce')
  const attioAction = actions.find((item) => item.connector === 'attio')
  const gmailAction = actions.find((item) => item.connector === 'gmail')
  const outlookAction = actions.find((item) => item.connector === 'outlook')
  const asanaAction = actions.find((item) => item.connector === 'asana')
  const mondayAction = actions.find((item) => item.connector === 'monday')
  const zohoAction = actions.find((item) => item.connector === 'zoho')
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
  form.salesforceEmail = textOption(salesforceAction?.options, 'email') || textConfig(salesforce?.config, 'email')
  form.salesforceInstanceUrl = textOption(salesforceAction?.options, 'instanceUrl') || textConfig(salesforce?.config, 'instanceUrl')
  form.logSalesforce = Boolean(salesforceAction) || salesforce?.config?.logNotes === true
  form.attioEmail = textOption(attioAction?.options, 'email') || textConfig(attio?.config, 'email')
  form.logAttio = Boolean(attioAction) || attio?.config?.logNotes === true
  form.gmailTo = textOption(gmailAction?.options, 'to') || textConfig(gmail?.config, 'to')
  form.saveGmail = Boolean(gmailAction)
  form.outlookTo = textOption(outlookAction?.options, 'to') || textConfig(outlook?.config, 'to')
  form.saveOutlook = Boolean(outlookAction)
  form.asanaProjectId = textOption(asanaAction?.options, 'projectId') || textConfig(asana?.config, 'projectId')
  form.mondayBoardId = textOption(mondayAction?.options, 'boardId') || textConfig(monday?.config, 'boardId')
  form.mondayGroupId = textOption(mondayAction?.options, 'groupId') || textConfig(monday?.config, 'groupId')
  form.zohoEmail = textOption(zohoAction?.options, 'email') || textConfig(zoho?.config, 'email')
  form.zohoApiDomain = textOption(zohoAction?.options, 'apiDomain') || textConfig(zoho?.config, 'apiDomain')
  form.logZoho = Boolean(zohoAction) || zoho?.config?.logNotes === true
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

function withId(ids: AutomationIds, key: keyof AutomationIds) {
  return ids[key] ? { integrationId: ids[key] } : {}
}

function emailOptions(email: string, extra?: Record<string, string>) {
  const options: Record<string, string> = { ...(extra || {}) }
  const trimmed = email.trim()
  if (trimmed) options.email = trimmed
  return options
}

export function buildRule(form: AutomationForm, ids: AutomationIds) {
  const actions: RuleAction[] = []
  const channel = form.slackChannel.trim().replace(/^#/, '')
  if (channel) {
    actions.push({
      connector: 'slack',
      ...withId(ids, 'slack'),
      options: { channel },
    })
  }
  const databaseId = form.notionDatabaseId.trim()
  if (databaseId) {
    actions.push({
      connector: 'notion',
      ...withId(ids, 'notion'),
      options: { databaseId },
    })
  }
  const url = form.webhookUrl.trim()
  if (url) {
    actions.push({
      connector: 'webhook',
      ...withId(ids, 'webhook'),
      options: { url },
    })
  }
  const teamId = form.linearTeamId.trim()
  if (teamId) {
    actions.push({
      connector: 'linear',
      ...withId(ids, 'linear'),
      options: { teamId },
    })
  }
  if (form.logHubspot) {
    const email = form.hubspotEmail.trim()
    actions.push({
      connector: 'hubspot',
      ...withId(ids, 'hubspot'),
      options: email ? { email } : {},
    })
  }
  if (form.logSalesforce) {
    const options: Record<string, string> = {}
    if (form.salesforceEmail.trim()) options.email = form.salesforceEmail.trim()
    if (form.salesforceInstanceUrl.trim()) options.instanceUrl = form.salesforceInstanceUrl.trim()
    actions.push({ connector: 'salesforce', ...withId(ids, 'salesforce'), options })
  }
  if (form.logAttio) {
    const email = form.attioEmail.trim()
    actions.push({
      connector: 'attio',
      ...withId(ids, 'attio'),
      options: email ? { email } : {},
    })
  }
  if (form.saveGmail || form.gmailTo.trim()) {
    const to = form.gmailTo.trim()
    actions.push({
      connector: 'gmail',
      ...withId(ids, 'gmail'),
      options: to ? { to } : {},
    })
  }
  if (form.saveOutlook || form.outlookTo.trim()) {
    const to = form.outlookTo.trim()
    actions.push({
      connector: 'outlook',
      ...withId(ids, 'outlook'),
      options: to ? { to } : {},
    })
  }
  const projectId = form.asanaProjectId.trim()
  if (projectId) {
    actions.push({
      connector: 'asana',
      ...withId(ids, 'asana'),
      options: { projectId },
    })
  }
  const boardId = form.mondayBoardId.trim()
  if (boardId) {
    const options: Record<string, string> = { boardId }
    if (form.mondayGroupId.trim()) options.groupId = form.mondayGroupId.trim()
    actions.push({ connector: 'monday', ...withId(ids, 'monday'), options })
  }
  if (form.logZoho) {
    const options: Record<string, string> = {}
    if (form.zohoEmail.trim()) options.email = form.zohoEmail.trim()
    if (form.zohoApiDomain.trim()) options.apiDomain = form.zohoApiDomain.trim()
    actions.push({ connector: 'zoho', ...withId(ids, 'zoho'), options })
  }
  if (form.logFolk) {
    actions.push({
      connector: 'folk',
      ...withId(ids, 'folk'),
      options: emailOptions(form.folkEmail),
    })
  }
  if (form.logIntercom) {
    actions.push({
      connector: 'intercom',
      ...withId(ids, 'intercom'),
      options: emailOptions(form.intercomEmail, { region: form.intercomRegion }),
    })
  }
  if (form.logPlain) {
    actions.push({
      connector: 'plain',
      ...withId(ids, 'plain'),
      options: emailOptions(form.plainEmail),
    })
  }
  if (form.logPosthog) {
    const host = form.posthogHost.trim()
    const distinctId = form.posthogDistinctId.trim()
    actions.push({
      connector: 'posthog',
      ...withId(ids, 'posthog'),
      options: {
        ...(host ? { host } : {}),
        ...(distinctId ? { distinctId } : {}),
      },
    })
  }
  if (form.logAshby) {
    actions.push({
      connector: 'ashby',
      ...withId(ids, 'ashby'),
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

const CONNECTORS = new Set([
  'slack',
  'notion',
  'linear',
  'hubspot',
  'webhook',
  'zapier',
  'make',
  'salesforce',
  'attio',
  'gmail',
  'outlook',
  'asana',
  'monday',
  'zoho',
  'folk',
  'intercom',
  'plain',
  'posthog',
  'ashby',
])

const TRIGGER_ALIASES = {
  meeting_ready: 'meeting.ready',
  'meeting.ready': 'meeting.ready',
  action_item_created: 'action_item.created',
  'action_item.created': 'action_item.created',
}

export function canonicalTrigger(type) {
  if (typeof type !== 'string') return null
  return TRIGGER_ALIASES[type] || null
}

export function automationRuleSchema() {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://annotated.click/schemas/automation-rule.json',
    type: 'object',
    additionalProperties: false,
    required: ['version', 'trigger', 'actions'],
    properties: {
      version: { type: 'integer', const: 1 },
      trigger: {
        type: 'object',
        additionalProperties: false,
        required: ['type'],
        properties: {
          type: { type: 'string', enum: Object.keys(TRIGGER_ALIASES) },
        },
      },
      conditions: {
        type: 'object',
        additionalProperties: false,
        properties: {
          match: { type: 'string', enum: ['all', 'any'], default: 'all' },
          clauses: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['field', 'op', 'value'],
              properties: {
                field: {
                  type: 'string',
                  enum: ['title', 'summary', 'has_action_items', 'project_id', 'tag'],
                },
                op: {
                  type: 'string',
                  enum: ['eq', 'neq', 'contains', 'not_contains', 'exists', 'not_exists'],
                },
                value: {},
              },
            },
          },
        },
      },
      actions: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['connector'],
          properties: {
            connector: { type: 'string', enum: [...CONNECTORS] },
            integrationId: { type: 'string', format: 'uuid' },
            options: { type: 'object' },
          },
        },
      },
    },
  }
}

function readField(meeting, field) {
  switch (field) {
    case 'title':
      return meeting.title || ''
    case 'summary':
      return meeting.summary || ''
    case 'has_action_items':
      return Array.isArray(meeting.actionItems) && meeting.actionItems.length > 0
    case 'project_id':
      return meeting.projectId || ''
    case 'tag':
      return Array.isArray(meeting.tags) ? meeting.tags : []
    default:
      return undefined
  }
}

function evalClause(meeting, clause) {
  if (!clause || typeof clause !== 'object') return false
  const field = clause.field
  const op = clause.op
  const expected = clause.value
  const actual = readField(meeting, field)
  if (op === 'exists') return actual !== undefined && actual !== null && actual !== '' && !(Array.isArray(actual) && actual.length === 0)
  if (op === 'not_exists') return !evalClause(meeting, { field, op: 'exists', value: expected })
  if (field === 'has_action_items') {
    const flag = actual === true
    if (op === 'eq') return flag === Boolean(expected)
    if (op === 'neq') return flag !== Boolean(expected)
    return false
  }
  if (field === 'tag' && Array.isArray(actual)) {
    const needle = String(expected || '')
    if (op === 'contains') return actual.some((tag) => String(tag) === needle)
    if (op === 'not_contains') return !actual.some((tag) => String(tag) === needle)
    if (op === 'eq') return actual.length === 1 && actual[0] === expected
    return false
  }
  const left = String(actual ?? '')
  const right = String(expected ?? '')
  if (op === 'eq') return left === right
  if (op === 'neq') return left !== right
  if (op === 'contains') return left.toLowerCase().includes(right.toLowerCase())
  if (op === 'not_contains') return !left.toLowerCase().includes(right.toLowerCase())
  return false
}

/** @param {import('./connectors/types.mjs').MeetingSummary & { projectId?: string, tags?: string[] }} meeting */
export function matchesConditions(meeting, conditions) {
  if (!conditions || typeof conditions !== 'object') return true
  const clauses = Array.isArray(conditions.clauses) ? conditions.clauses : []
  if (!clauses.length) return true
  const mode = conditions.match === 'any' ? 'any' : 'all'
  const results = clauses.map((clause) => evalClause(meeting, clause))
  return mode === 'any' ? results.some(Boolean) : results.every(Boolean)
}

export function matchesTrigger(ruleBody, eventType) {
  const trigger = ruleBody && ruleBody.trigger
  if (!trigger || typeof trigger !== 'object') return false
  const ruleEvent = canonicalTrigger(trigger.type)
  const incoming = canonicalTrigger(eventType)
  if (!ruleEvent || !incoming) return false
  return ruleEvent === incoming
}

/** @param {import('./connectors/types.mjs').MeetingSummary & { projectId?: string, tags?: string[] }} meeting */
export function ruleMatchesMeeting(ruleRow, meeting, eventType = 'meeting_ready') {
  if (!ruleRow || ruleRow.enabled === false) return false
  const body = ruleRow.rule && typeof ruleRow.rule === 'object' ? ruleRow.rule : null
  if (!body) return false
  if (!matchesTrigger(body, eventType)) return false
  return matchesConditions(meeting, body.conditions)
}

export function validateRuleBody(rule) {
  if (!rule || typeof rule !== 'object') return { ok: false, reason: 'invalid' }
  if (rule.version !== 1) return { ok: false, reason: 'version' }
  if (!rule.trigger || !canonicalTrigger(rule.trigger.type)) return { ok: false, reason: 'trigger' }
  const actions = Array.isArray(rule.actions) ? rule.actions : []
  if (!actions.length) return { ok: false, reason: 'actions' }
  for (const action of actions) {
    if (!action || typeof action.connector !== 'string' || !CONNECTORS.has(action.connector)) {
      return { ok: false, reason: 'connector' }
    }
  }
  return { ok: true }
}
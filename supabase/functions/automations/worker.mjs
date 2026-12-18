import { runActions } from './connectors/index.mjs'
import { handleHookApi } from './hooks.mjs'
import { handleIntegrationApi } from './integrations-api.mjs'
import { canonicalTrigger, automationRuleSchema, matchesConditions, matchesTrigger, validateRuleBody } from './rules.mjs'
import { resolvePublicHost } from './ssrf.mjs'

function log(event, fields) {
  console.log(JSON.stringify({ event, ...fields }))
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

export function automationsPath(url) {
  const path = new URL(url).pathname.replace(/\/+$/, '') || '/'
  const match = path.match(/(?:^|\/)automations(?=\/|$)(.*)$/)
  if (!match) return path
  return match[1] || '/'
}

function bearer(request) {
  const header = request.headers.get('authorization') || ''
  const found = /^Bearer\s+(\S+)/i.exec(header)
  return found ? found[1] : ''
}

function serviceHeaders(serviceKey, extra) {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    ...(extra || {}),
  }
}

async function readJson(request) {
  const text = await request.text()
  if (text.length > 100_000) return { error: 'invalid' }
  try {
    const value = JSON.parse(text)
    return { value: value && typeof value === 'object' ? value : {} }
  } catch {
    return { error: 'invalid' }
  }
}

function normalizeMeeting(body, meetingId) {
  const fromBody = body.meeting && typeof body.meeting === 'object' ? body.meeting : null
  if (fromBody && typeof fromBody.id === 'string') {
    return attachAction({
      id: fromBody.id,
      title: typeof fromBody.title === 'string' ? fromBody.title : 'Untitled meeting',
      summary: typeof fromBody.summary === 'string' ? fromBody.summary : '',
      takeaways: Array.isArray(fromBody.takeaways) ? fromBody.takeaways.map(String) : [],
      actionItems: Array.isArray(fromBody.actionItems)
        ? fromBody.actionItems.map((item) => ({
            id: String(item && item.id ? item.id : ''),
            text: String(item && item.text ? item.text : ''),
            owner: item && item.owner != null ? String(item.owner) : null,
            due: item && item.due != null ? String(item.due) : null,
          }))
        : [],
      startedAt: typeof fromBody.startedAt === 'number' ? fromBody.startedAt : null,
      endedAt: typeof fromBody.endedAt === 'number' ? fromBody.endedAt : null,
      projectId: typeof fromBody.projectId === 'string' ? fromBody.projectId : '',
      tags: Array.isArray(fromBody.tags) ? fromBody.tags.map(String) : [],
      emails: emailList(fromBody.emails),
    }, fromBody, body)
  }
  const meeting = {
    id: meetingId,
    title: 'Untitled meeting',
    summary: '',
    takeaways: [],
    actionItems: [],
    startedAt: null,
    endedAt: null,
    projectId: '',
    tags: [],
    emails: emailList(body.emails),
  }
  return attachAction(meeting, fromBody, body)
}

function emailList(value) {
  if (!Array.isArray(value)) return []
  return value
    .filter((item) => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 20)
}

function normalizeAction(item) {
  if (!item || typeof item !== 'object') return null
  const text = String(item.text || '').trim()
  if (!text) return null
  return {
    id: String(item.id || ''),
    text,
    owner: item.owner != null ? String(item.owner) : null,
    due: item.due != null ? String(item.due) : null,
  }
}

function attachAction(meeting, fromBody, body) {
  const actionItem = normalizeAction(fromBody && fromBody.actionItem) || normalizeAction(body.actionItem)
  const already = actionItem
    ? meeting.actionItems.some((item) => (actionItem.id && item.id === actionItem.id) || item.text === actionItem.text)
    : false
  if (actionItem && !already) {
    meeting.actionItems = [...meeting.actionItems, actionItem]
  }
  meeting.actionItem = actionItem
  if (!meeting.emails.length) meeting.emails = emailList(body.emails)
  return meeting
}

function mapRuleRow(row) {
  return {
    id: row.id,
    name: row.name,
    enabled: row.enabled !== false,
    rule: row.rule,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapIntegrationRow(row) {
  return {
    id: row.id,
    provider: row.provider,
    label: row.label || '',
    config: row.config && typeof row.config === 'object' ? row.config : {},
    credentialsEncrypted: row.credentials_encrypted || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function createSupabaseAutomations({ url, serviceKey, userToken, fetchImpl }) {
  const root = String(url || '').replace(/\/$/, '')
  const fetchFn = fetchImpl || fetch

  async function rest(path, init, asUser = true) {
    const headers = serviceHeaders(serviceKey, init && init.headers)
    if (asUser && userToken) {
      headers.Authorization = `Bearer ${userToken}`
    }
    const response = await fetchFn(`${root}/rest/v1/${path}`, {
      method: init && init.method ? init.method : 'GET',
      body: init && init.body,
      headers,
    })
    const payload = await response.json().catch(() => null)
    if (!response.ok) {
      const error = new Error('supabase')
      error.reason = 'unavailable'
      error.status = response.status
      throw error
    }
    return payload
  }

  return {
    async userFromToken(token) {
      if (!token) return null
      const response = await fetchFn(`${root}/auth/v1/user`, {
        headers: { apikey: serviceKey, Authorization: `Bearer ${token}` },
      })
      if (!response.ok) return null
      const user = await response.json().catch(() => null)
      if (!user || typeof user.id !== 'string') return null
      return { id: user.id, email: typeof user.email === 'string' ? user.email : '' }
    },
    async listRules(userId) {
      const rows = await rest(
        `automation_rules?user_id=eq.${encodeURIComponent(userId)}&select=id,name,enabled,rule,created_at,updated_at&order=created_at.desc`,
      )
      return Array.isArray(rows) ? rows.map(mapRuleRow) : []
    },
    async getRule(userId, id) {
      const rows = await rest(
        `automation_rules?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(userId)}&select=id,name,enabled,rule,created_at,updated_at`,
      )
      const row = Array.isArray(rows) ? rows[0] : null
      return row ? mapRuleRow(row) : null
    },
    async createRule(userId, { name, enabled, rule }) {
      const rows = await rest('automation_rules', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          user_id: userId,
          name,
          enabled: enabled !== false,
          rule,
        }),
      })
      const row = Array.isArray(rows) ? rows[0] : rows
      return row ? mapRuleRow(row) : null
    },
    async updateRule(userId, id, patch) {
      const body = {}
      if (typeof patch.name === 'string') body.name = patch.name
      if (typeof patch.enabled === 'boolean') body.enabled = patch.enabled
      if (patch.rule && typeof patch.rule === 'object') body.rule = patch.rule
      body.updated_at = new Date().toISOString()
      const rows = await rest(`automation_rules?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(body),
      })
      const row = Array.isArray(rows) ? rows[0] : null
      return row ? mapRuleRow(row) : null
    },
    async deleteRule(userId, id) {
      await rest(`automation_rules?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      })
      return { ok: true }
    },
    async listIntegrations(userId) {
      const rows = await rest(
        `integrations?user_id=eq.${encodeURIComponent(userId)}&select=id,provider,label,config,credentials_encrypted,created_at,updated_at`,
      )
      return Array.isArray(rows) ? rows.map(mapIntegrationRow) : []
    },
    async upsertIntegration(userId, input) {
      const rows = await rest(
        `integrations?user_id=eq.${encodeURIComponent(userId)}&provider=eq.${encodeURIComponent(input.provider)}&select=id,provider,label,config,credentials_encrypted,created_at,updated_at&limit=1`,
      )
      const existing = Array.isArray(rows) ? rows[0] : null
      const config = {
        ...(existing && existing.config && typeof existing.config === 'object' ? existing.config : {}),
        ...(input.config && typeof input.config === 'object' ? input.config : {}),
      }
      const body = {
        label: typeof input.label === 'string' ? input.label : (existing && existing.label) || input.provider,
        config,
        updated_at: new Date().toISOString(),
      }
      if (typeof input.credentialsEncrypted === 'string') body.credentials_encrypted = input.credentialsEncrypted
      if (input.clearCredentials === true) body.credentials_encrypted = null
      if (existing) {
        const updated = await rest(
          `integrations?id=eq.${encodeURIComponent(existing.id)}&user_id=eq.${encodeURIComponent(userId)}`,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify(body),
          },
        )
        const row = Array.isArray(updated) ? updated[0] : updated
        return row ? mapIntegrationRow(row) : null
      }
      const created = await rest('integrations', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          user_id: userId,
          provider: input.provider,
          ...body,
          credentials_encrypted: Object.prototype.hasOwnProperty.call(body, 'credentials_encrypted')
            ? body.credentials_encrypted
            : null,
        }),
      })
      const row = Array.isArray(created) ? created[0] : created
      return row ? mapIntegrationRow(row) : null
    },
    async deleteIntegration(userId, id) {
      const existing = await rest(
        `integrations?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(userId)}&select=id`,
      )
      if (!Array.isArray(existing) || !existing[0]) return { ok: false }
      await rest(`integrations?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      })
      return { ok: true }
    },
    async insertIntegration(userId, input) {
      const created = await rest('integrations', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          user_id: userId,
          provider: input.provider,
          label: typeof input.label === 'string' ? input.label : input.provider,
          config: input.config && typeof input.config === 'object' ? input.config : {},
          credentials_encrypted: input.credentialsEncrypted || null,
        }),
      })
      const row = Array.isArray(created) ? created[0] : created
      return row ? mapIntegrationRow(row) : null
    },
    async insertRun(userId, payload) {
      const rows = await rest(
        'automation_runs',
        {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            user_id: userId,
            rule_id: payload.ruleId || null,
            meeting_id: payload.meetingId,
            status: payload.status,
            detail: payload.detail || {},
            finished_at: payload.finishedAt || new Date().toISOString(),
          }),
        },
        false,
      )
      const row = Array.isArray(rows) ? rows[0] : rows
      return row
    },
  }
}

export function createMemoryAutomations(seed = {}) {
  const rules = new Map((seed.rules || []).map((r) => [r.id, { ...r }]))
  const integrations = new Map((seed.integrations || []).map((r) => [r.id, { ...r }]))
  const runs = []
  let ruleSeq = rules.size + 1
  let integrationSeq = integrations.size + 1

  return {
    async userFromToken(token) {
      if (token === 'user-token') return { id: 'user_1', email: 'user@example.com' }
      return null
    },
    async listRules(userId) {
      return [...rules.values()].filter((r) => r.userId === userId)
    },
    async getRule(userId, id) {
      const row = rules.get(id)
      return row && row.userId === userId ? row : null
    },
    async createRule(userId, { name, enabled, rule }) {
      const id = `rule_${ruleSeq++}`
      const row = {
        id,
        userId,
        name,
        enabled: enabled !== false,
        rule,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
      rules.set(id, row)
      return row
    },
    async updateRule(userId, id, patch) {
      const row = rules.get(id)
      if (!row || row.userId !== userId) return null
      if (typeof patch.name === 'string') row.name = patch.name
      if (typeof patch.enabled === 'boolean') row.enabled = patch.enabled
      if (patch.rule && typeof patch.rule === 'object') row.rule = patch.rule
      row.updatedAt = new Date().toISOString()
      return row
    },
    async deleteRule(userId, id) {
      const row = rules.get(id)
      if (!row || row.userId !== userId) return { ok: false }
      rules.delete(id)
      return { ok: true }
    },
    async listIntegrations(userId) {
      return [...integrations.values()].filter((r) => r.userId === userId)
    },
    async upsertIntegration(userId, input) {
      const existing = [...integrations.values()].find((row) => row.userId === userId && row.provider === input.provider)
      if (existing) {
        if (typeof input.label === 'string') existing.label = input.label
        if (input.config && typeof input.config === 'object') {
          existing.config = { ...(existing.config || {}), ...input.config }
        }
        if (typeof input.credentialsEncrypted === 'string') existing.credentialsEncrypted = input.credentialsEncrypted
        if (input.clearCredentials === true) existing.credentialsEncrypted = null
        existing.updatedAt = new Date().toISOString()
        return existing
      }
      const id = `int_${integrationSeq++}`
      const saved = {
        id,
        userId,
        provider: input.provider,
        label: typeof input.label === 'string' ? input.label : input.provider,
        config: input.config && typeof input.config === 'object' ? { ...input.config } : {},
        credentialsEncrypted: input.clearCredentials === true ? null : input.credentialsEncrypted || null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
      integrations.set(id, saved)
      return saved
    },
    async deleteIntegration(userId, id) {
      const row = integrations.get(id)
      if (!row || row.userId !== userId) return { ok: false }
      integrations.delete(id)
      return { ok: true }
    },
    async insertIntegration(userId, input) {
      const id = `int_${integrationSeq++}`
      const saved = {
        id,
        userId,
        provider: input.provider,
        label: typeof input.label === 'string' ? input.label : input.provider,
        config: input.config && typeof input.config === 'object' ? { ...input.config } : {},
        credentialsEncrypted: input.credentialsEncrypted || null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
      integrations.set(id, saved)
      return saved
    },
    async insertRun(userId, payload) {
      const row = { id: `run_${runs.length + 1}`, userId, ...payload }
      runs.push(row)
      return row
    },
    seedIntegration(row) {
      const id = row.id || `int_${integrationSeq++}`
      const saved = { ...row, id }
      integrations.set(id, saved)
      return saved
    },
    runs() {
      return runs
    },
  }
}

function summarizeRunStatus(results) {
  if (!results.length) return 'skipped'
  if (results.every((r) => r.status === 'skipped')) return 'skipped'
  if (results.every((r) => r.status === 'ok' || r.status === 'skipped')) return 'ok'
  if (results.some((r) => r.status === 'ok')) return 'partial'
  return 'failed'
}

export async function handleAutomations(request, env, overrides = {}) {
  const path = automationsPath(request.url)
  const token = bearer(request)
  const fetchImpl = overrides.fetchImpl || fetch
  const storeFactory = overrides.store
    ? () => overrides.store
    : () => {
        const base = createSupabaseAutomations({
          url: env.SUPABASE_URL,
          serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
          userToken: token,
          fetchImpl,
        })
        return base
      }
  const store = storeFactory()
  const resolveHost = Object.prototype.hasOwnProperty.call(overrides, 'resolveHost')
    ? overrides.resolveHost
    : resolvePublicHost

  const integrationResponse = await handleIntegrationApi(request, path, {
    store,
    env: env || {},
    fetchImpl,
    token,
    json,
    readJson,
    log,
  })
  if (integrationResponse) return integrationResponse

  const hookResponse = await handleHookApi(request, path, { store, token, json, readJson, log })
  if (hookResponse) return hookResponse

  if (path === '/api/rules/schema' && request.method === 'GET') {
    return json({ ok: true, schema: automationRuleSchema() })
  }

  if (path === '/api/rules' && request.method === 'GET') {
    const user = await store.userFromToken(token)
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    const rules = await store.listRules(user.id)
    return json({ ok: true, rules })
  }

  if (path === '/api/rules' && request.method === 'POST') {
    const user = await store.userFromToken(token)
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    const body = await readJson(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    const name = typeof body.value.name === 'string' ? body.value.name.trim() : ''
    const rule = body.value.rule
    if (!name || name.length > 200) return json({ ok: false, reason: 'name' }, 400)
    const valid = validateRuleBody(rule)
    if (!valid.ok) return json({ ok: false, reason: valid.reason }, 400)
    const enabled = body.value.enabled !== false
    const saved = await store.createRule(user.id, { name, enabled, rule })
    if (!saved) return json({ ok: false, reason: 'unavailable' }, 503)
    log('rule_create', { ok: true, ruleId: saved.id })
    return json({ ok: true, rule: saved }, 201)
  }

  const ruleIdMatch = /^\/api\/rules\/([^/]+)$/.exec(path)
  if (ruleIdMatch) {
    const ruleId = decodeURIComponent(ruleIdMatch[1])
    const user = await store.userFromToken(token)
    if (!user) return json({ ok: false, reason: 'auth' }, 401)

    if (request.method === 'GET') {
      const rule = await store.getRule(user.id, ruleId)
      if (!rule) return json({ ok: false, reason: 'not_found' }, 404)
      return json({ ok: true, rule })
    }

    if (request.method === 'PATCH') {
      const body = await readJson(request)
      if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
      if (body.value.rule) {
        const valid = validateRuleBody(body.value.rule)
        if (!valid.ok) return json({ ok: false, reason: valid.reason }, 400)
      }
      const saved = await store.updateRule(user.id, ruleId, body.value)
      if (!saved) return json({ ok: false, reason: 'not_found' }, 404)
      return json({ ok: true, rule: saved })
    }

    if (request.method === 'DELETE') {
      const existing = await store.getRule(user.id, ruleId)
      if (!existing) return json({ ok: false, reason: 'not_found' }, 404)
      await store.deleteRule(user.id, ruleId)
      return json({ ok: true })
    }
  }

  if (path === '/api/automations/run' && request.method === 'POST') {
    const user = await store.userFromToken(token)
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    const body = await readJson(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    const meetingId = typeof body.value.meetingId === 'string' ? body.value.meetingId.trim() : ''
    if (!meetingId) return json({ ok: false, reason: 'meeting_id' }, 400)
    const event = canonicalTrigger(typeof body.value.event === 'string' ? body.value.event : 'meeting.ready')
    if (!event) return json({ ok: false, reason: 'trigger' }, 400)
    const meeting = normalizeMeeting(body.value, meetingId)

    const rules = await store.listRules(user.id)
    const integrations = await store.listIntegrations(user.id)
    const integrationsById = new Map(
      integrations.map((row) => [
        row.id,
        {
          id: row.id,
          provider: row.provider,
          config: row.config,
          credentialsEncrypted: row.credentialsEncrypted,
        },
      ]),
    )

    const executions = []
    for (const rule of rules) {
      if (rule.enabled === false) {
        executions.push({
          ruleId: rule.id,
          ruleName: rule.name,
          status: 'skipped',
          reason: 'disabled',
          results: [],
        })
        continue
      }
      const ruleBody = rule.rule && typeof rule.rule === 'object' ? rule.rule : null
      let reason = ''
      if (!matchesTrigger(ruleBody, event)) reason = 'trigger'
      else if (!matchesConditions(meeting, ruleBody && ruleBody.conditions)) reason = 'no_match'
      if (reason) {
        await store.insertRun(user.id, {
          ruleId: rule.id,
          meetingId,
          status: 'skipped',
          detail: { event, reason, results: [], meetingId: meeting.id },
        })
        executions.push({
          ruleId: rule.id,
          ruleName: rule.name,
          status: 'skipped',
          reason,
          results: [],
        })
        continue
      }
      const actions = Array.isArray(rule.rule.actions) ? rule.rule.actions : []
      const results = await runActions(meeting, actions, integrationsById, {
        fetchImpl,
        resolveHost,
        env: env || {},
        event,
        log: (msg) => log('connector', { message: msg }),
      })
      const status = summarizeRunStatus(results)
      await store.insertRun(user.id, {
        ruleId: rule.id,
        meetingId,
        status,
        detail: { event, results, meetingId: meeting.id },
      })
      executions.push({ ruleId: rule.id, ruleName: rule.name, status, results })
    }

    log('automations_run', { ok: true, meetingId, event, count: executions.length })
    return json({ ok: true, meetingId, event, executions })
  }

  return json({ ok: false, reason: 'not_found' }, 404)
}
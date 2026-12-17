import { webhookPayload } from './payload.mjs'
import { createSigningSecret } from './sign.mjs'
import { inspectWebhookUrl } from './ssrf.mjs'

const SAMPLE_MEETING = {
  id: 'mtg_sample',
  title: 'Q4 planning sync',
  summary: 'We locked scope for the launch.',
  takeaways: ['Ship the overlay in December'],
  actionItems: [{ id: 'a1', text: 'Send the deck', owner: 'Priya', due: 'Friday' }],
  startedAt: 1730000000000,
  endedAt: 1730003600000,
}

function firstString(value, keys) {
  if (!value || typeof value !== 'object') return ''
  for (const key of keys) {
    if (typeof value[key] === 'string' && value[key].trim()) return value[key].trim()
  }
  return ''
}

export function parseSubscribeBody(value) {
  const targetUrl = firstString(value, ['targetUrl', 'target_url', 'hookUrl', 'hook_url', 'url'])
  const event = firstString(value, ['event']) || 'meeting.ready'
  const platformRaw = firstString(value, ['platform']) || 'zapier'
  const platform = platformRaw === 'make' ? 'make' : platformRaw === 'zapier' ? 'zapier' : ''
  return { targetUrl, event, platform }
}

export function sampleBody(url) {
  const payload = webhookPayload(SAMPLE_MEETING, 'meeting.ready')
  if (new URL(url).searchParams.get('zapier') === '1') return [payload]
  return { ok: true, samples: [payload] }
}

function hookConfig(row) {
  return row && row.config && typeof row.config === 'object' ? row.config : {}
}

async function dropSubscription(store, userId, id) {
  const integrations = await store.listIntegrations(userId)
  if (!integrations.some((row) => row.id === id)) return false
  const rules = await store.listRules(userId)
  for (const rule of rules) {
    const actions = rule.rule && Array.isArray(rule.rule.actions) ? rule.rule.actions : []
    if (actions.some((action) => action && action.integrationId === id)) {
      await store.deleteRule(userId, rule.id)
    }
  }
  await store.deleteIntegration(userId, id)
  return true
}

export async function handleHookApi(request, path, ctx) {
  if (!path.startsWith('/api/hooks')) return null
  const { store, token, json, readJson, log } = ctx

  if (path === '/api/hooks/sample' && request.method === 'GET') {
    return json(sampleBody(request.url))
  }

  if (path === '/api/hooks/subscribe' && request.method === 'POST') {
    const user = await store.userFromToken(token)
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    const body = await readJson(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    const parsed = parseSubscribeBody(body.value)
    if (!parsed.platform) return json({ ok: false, reason: 'platform' }, 400)
    if (parsed.event !== 'meeting.ready') return json({ ok: false, reason: 'event' }, 400)
    const inspected = inspectWebhookUrl(parsed.targetUrl)
    if (!inspected.ok) return json({ ok: false, reason: inspected.reason }, 400)
    const integrations = await store.listIntegrations(user.id)
    const existing = integrations.find((row) => {
      const config = hookConfig(row)
      return row.provider === parsed.platform && config.webhookUrl === inspected.url
    })
    if (existing) {
      const config = hookConfig(existing)
      return json({
        ok: true,
        id: existing.id,
        event: 'meeting.ready',
        signingSecret: typeof config.signingSecret === 'string' ? config.signingSecret : null,
        existing: true,
      })
    }
    const signingSecret = createSigningSecret()
    const label = parsed.platform === 'make' ? 'Make' : 'Zapier'
    const saved = await store.insertIntegration(user.id, {
      provider: parsed.platform,
      label,
      config: {
        webhookUrl: inspected.url,
        event: 'meeting.ready',
        signingSecret,
        platform: parsed.platform,
      },
    })
    if (!saved) return json({ ok: false, reason: 'unavailable' }, 503)
    const created = await store.createRule(user.id, {
      name: `${label} meeting.ready`,
      enabled: true,
      rule: {
        version: 1,
        trigger: { type: 'meeting.ready' },
        actions: [{ connector: parsed.platform, integrationId: saved.id }],
      },
    })
    if (!created) {
      await store.deleteIntegration(user.id, saved.id)
      return json({ ok: false, reason: 'unavailable' }, 503)
    }
    log('hook_subscribe', { ok: true, provider: parsed.platform, id: saved.id })
    return json({ ok: true, id: saved.id, event: 'meeting.ready', signingSecret }, 201)
  }

  if (path === '/api/hooks/unsubscribe' && request.method === 'POST') {
    const user = await store.userFromToken(token)
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    const body = await readJson(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    const id = typeof body.value.id === 'string' ? body.value.id.trim() : ''
    if (!id) return json({ ok: false, reason: 'id' }, 400)
    const removed = await dropSubscription(store, user.id, id)
    if (!removed) return json({ ok: false, reason: 'not_found' }, 404)
    log('hook_unsubscribe', { ok: true, id })
    return json({ ok: true })
  }

  const hookId = /^\/api\/hooks\/subscribe\/([^/]+)$/.exec(path)
  if (hookId && request.method === 'DELETE') {
    const user = await store.userFromToken(token)
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    const id = decodeURIComponent(hookId[1])
    const removed = await dropSubscription(store, user.id, id)
    if (!removed) return json({ ok: false, reason: 'not_found' }, 404)
    log('hook_unsubscribe', { ok: true, id })
    return json({ ok: true })
  }

  return json({ ok: false, reason: 'not_found' }, 404)
}

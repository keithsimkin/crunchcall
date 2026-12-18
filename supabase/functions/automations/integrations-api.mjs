import { authorizeUrl, exchangeCode, isOAuthProvider, issueState, OAUTH_PROVIDERS, verifyState } from './oauth.mjs'
import { inspectAllowedUrl, SALESFORCE_HOSTS, ZOHO_API_HOSTS } from './provider-urls.mjs'
import { encryptSecret, tokenKey } from './secrets.mjs'
import { inspectWebhookUrl } from './ssrf.mjs'

const API_KEY_PROVIDERS = ['folk', 'intercom', 'plain', 'posthog', 'ashby']
const PROVIDERS = new Set([...OAUTH_PROVIDERS, 'webhook', 'zapier', 'make', ...API_KEY_PROVIDERS])
const OAUTH_NAMES = [...OAUTH_PROVIDERS].join('|')

function cleanLine(value, max) {
  return String(value || '').replace(/[\u0000\r\n]/g, '').trim().slice(0, max)
}

export function cleanConfig(config) {
  const source = config && typeof config === 'object' ? config : {}
  const out = {}
  if ('channel' in source) out.channel = cleanLine(source.channel, 80).replace(/^#/, '')
  if ('databaseId' in source) out.databaseId = cleanLine(source.databaseId, 80)
  if ('teamId' in source) out.teamId = cleanLine(source.teamId, 80)
  if ('titleProperty' in source) out.titleProperty = cleanLine(source.titleProperty, 80)
  if ('email' in source) out.email = cleanLine(source.email, 200)
  if ('webhookUrl' in source) out.webhookUrl = cleanLine(source.webhookUrl, 2000)
  if ('signingSecret' in source) out.signingSecret = cleanLine(source.signingSecret, 200)
  if ('host' in source) out.host = cleanLine(source.host, 200)
  if ('distinctId' in source) out.distinctId = cleanLine(source.distinctId, 200)
  if ('adminId' in source) out.adminId = cleanLine(source.adminId, 40)
  if ('region' in source) {
    const region = cleanLine(source.region, 8).toLowerCase()
    if (region === 'us' || region === 'eu' || region === 'au') out.region = region
  }
  if ('logNotes' in source) out.logNotes = source.logNotes === true
  if ('instanceUrl' in source) out.instanceUrl = cleanLine(source.instanceUrl, 300)
  if ('apiDomain' in source) out.apiDomain = cleanLine(source.apiDomain, 300)
  if ('projectId' in source) out.projectId = cleanLine(source.projectId, 80)
  if ('boardId' in source) out.boardId = cleanLine(source.boardId, 80)
  if ('groupId' in source) out.groupId = cleanLine(source.groupId, 80)
  if ('to' in source) out.to = cleanLine(source.to, 500)
  if ('send' in source) out.send = source.send === true
  for (const flag of ['logFolk', 'logIntercom', 'logPlain', 'logPosthog', 'logAshby']) {
    if (flag in source) out[flag] = source[flag] === true
  }
  return out
}

export function publicIntegration(row) {
  const config = row.config && typeof row.config === 'object' ? { ...row.config } : {}
  delete config.signingSecret
  return {
    id: row.id,
    provider: row.provider,
    label: row.label || '',
    config,
    hasCredentials: Boolean(row.credentialsEncrypted && String(row.credentialsEncrypted).trim()),
    createdAt: row.createdAt || row.created_at || null,
    updatedAt: row.updatedAt || row.updated_at || null,
  }
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function htmlPage(title, message, status = 200) {
  const safeTitle = escapeHtml(title)
  const safeMessage = escapeHtml(message)
  return new Response(
    `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title><body style="font:16px/1.5 system-ui,sans-serif;padding:48px;max-width:32rem"><h1>${safeTitle}</h1><p>${safeMessage}</p></body></html>`,
    {
      status,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    },
  )
}

async function sealToken(token, env, extra) {
  const key = tokenKey(env)
  if (!key) return { error: 'encryption_unconfigured' }
  const stored = await encryptSecret(JSON.stringify({ access_token: token, ...(extra || {}) }), key)
  return { stored }
}

async function saveIntegration(store, userId, provider, body, env) {
  if (!PROVIDERS.has(provider)) return { error: 'connector', status: 400 }
  const config = cleanConfig(body.config)
  if (config.webhookUrl) {
    const verdict = inspectWebhookUrl(config.webhookUrl)
    if (!verdict.ok) return { error: verdict.reason, status: 400 }
    config.webhookUrl = verdict.url
  }
  if (config.instanceUrl) {
    const verdict = inspectAllowedUrl(config.instanceUrl, SALESFORCE_HOSTS)
    if (!verdict.ok) return { error: verdict.reason, status: 400 }
    config.instanceUrl = verdict.url
  }
  if (config.apiDomain) {
    const verdict = inspectAllowedUrl(config.apiDomain, ZOHO_API_HOSTS)
    if (!verdict.ok) return { error: verdict.reason, status: 400 }
    config.apiDomain = verdict.url
  }
  if (provider === 'posthog' && config.host) {
    const verdict = inspectWebhookUrl(config.host)
    if (!verdict.ok) return { error: verdict.reason, status: 400 }
    config.host = new URL(verdict.url).origin
  }
  const patch = { provider, config }
  if (typeof body.label === 'string') patch.label = cleanLine(body.label, 120)
  if (body.clearCredentials === true) patch.clearCredentials = true
  let token = typeof body.token === 'string' ? body.token.trim() : ''
  if (token) {
    if (token.length > 8000) return { error: 'token', status: 400 }
    if (provider === 'webhook' || provider === 'zapier' || provider === 'make') {
      const verdict = inspectWebhookUrl(token)
      if (!verdict.ok) return { error: verdict.reason, status: 400 }
      token = verdict.url
    }
    const sealed = await sealToken(token, env, provider === 'monday' ? { authorization: 'raw' } : null)
    if (sealed.error) return { error: sealed.error, status: 503 }
    patch.credentialsEncrypted = sealed.stored
  }
  const saved = await store.upsertIntegration(userId, patch)
  if (!saved) return { error: 'unavailable', status: 503 }
  return { integration: publicIntegration(saved) }
}

export async function handleIntegrationApi(request, path, ctx) {
  if (!path.startsWith('/api/integrations')) return null
  const { store, env, fetchImpl, token, json, readJson, log } = ctx

  const oauth = new RegExp(`^/api/integrations/(${OAUTH_NAMES})/oauth/(start|callback)$`).exec(path)
  if (oauth) {
    const provider = oauth[1]
    const action = oauth[2]
    if (action === 'callback' && request.method === 'GET') {
      const url = new URL(request.url)
      if (url.searchParams.get('error')) {
        return htmlPage('Connection cancelled', 'annotated did not receive access. You can close this window.', 400)
      }
      const code = url.searchParams.get('code') || ''
      const state = url.searchParams.get('state') || ''
      const payload = await verifyState(state, provider, env)
      if (!payload || !code) return htmlPage('Connection failed', 'This sign-in link is invalid or expired. Start again from annotated settings.', 400)
      const exchanged = await exchangeCode(provider, env, code, fetchImpl)
      if (exchanged.error || !exchanged.token) {
        log('oauth_callback', { provider, ok: false })
        return htmlPage('Connection failed', 'The app did not return a token. Check the OAuth client configuration and try again.', 502)
      }
      const key = tokenKey(env)
      if (!key) return htmlPage('Connection failed', 'Token encryption is not configured on the server.', 503)
      const stored = await encryptSecret(JSON.stringify(exchanged.token), key)
      const saved = await store.upsertIntegration(payload.uid, { provider, credentialsEncrypted: stored })
      if (!saved) return htmlPage('Connection failed', 'The token could not be saved. Try again in a moment.', 503)
      log('oauth_callback', { provider, ok: true })
      const label = provider[0].toUpperCase() + provider.slice(1)
      return htmlPage(`${label} connected`, `${label} is connected. You can close this window and return to annotated.`)
    }
    if (action === 'start' && request.method === 'GET') {
      const user = await store.userFromToken(token)
      if (!user) return json({ ok: false, reason: 'auth' }, 401)
      if (!isOAuthProvider(provider)) return json({ ok: false, reason: 'connector' }, 400)
      const issued = await issueState(provider, user.id, env)
      if (issued.error) return json({ ok: false, reason: issued.error }, issued.error === 'encryption_unconfigured' ? 503 : 400)
      const url = authorizeUrl(provider, env, issued.state)
      if (!url) return json({ ok: false, reason: 'oauth_not_configured' }, 501)
      log('oauth_start', { provider, ok: true })
      return json({ ok: true, url })
    }
    return json({ ok: false, reason: 'method' }, 405)
  }

  const tokenPath = /^\/api\/integrations\/([a-z0-9_-]+)\/token$/.exec(path)
  if (tokenPath && PROVIDERS.has(tokenPath[1])) {
    if (request.method !== 'POST') return json({ ok: false, reason: 'method' }, 405)
    const user = await store.userFromToken(token)
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    const body = await readJson(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    const saved = await saveIntegration(store, user.id, tokenPath[1], body.value, env)
    if (saved.error) return json({ ok: false, reason: saved.error }, saved.status)
    log('integration_token', { provider: tokenPath[1], ok: true })
    return json({ ok: true, integration: saved.integration })
  }

  if (path === '/api/integrations' && request.method === 'GET') {
    const user = await store.userFromToken(token)
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    const rows = await store.listIntegrations(user.id)
    return json({ ok: true, integrations: rows.map(publicIntegration) })
  }

  if (path === '/api/integrations' && request.method === 'POST') {
    const user = await store.userFromToken(token)
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    const body = await readJson(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    const provider = typeof body.value.provider === 'string' ? body.value.provider : ''
    const saved = await saveIntegration(store, user.id, provider, body.value, env)
    if (saved.error) return json({ ok: false, reason: saved.error }, saved.status)
    log('integration_save', { provider, ok: true })
    return json({ ok: true, integration: saved.integration })
  }

  const one = /^\/api\/integrations\/([^/]+)$/.exec(path)
  if (one && request.method === 'DELETE') {
    const user = await store.userFromToken(token)
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    const removed = await store.deleteIntegration(user.id, decodeURIComponent(one[1]))
    if (!removed || removed.ok === false) return json({ ok: false, reason: 'not_found' }, 404)
    return json({ ok: true })
  }

  return json({ ok: false, reason: 'not_found' }, 404)
}

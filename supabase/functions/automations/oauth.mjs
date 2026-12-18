import { inspectAllowedUrl, SALESFORCE_HOSTS, ZOHO_API_HOSTS } from './provider-urls.mjs'
import { readState, signState, tokenKey } from './secrets.mjs'

export const OAUTH_PROVIDERS = new Set([
  'slack',
  'notion',
  'linear',
  'hubspot',
  'salesforce',
  'attio',
  'gmail',
  'outlook',
  'asana',
  'monday',
  'zoho',
])

const CLIENT_ENV = {
  slack: ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET'],
  notion: ['NOTION_CLIENT_ID', 'NOTION_CLIENT_SECRET'],
  linear: ['LINEAR_CLIENT_ID', 'LINEAR_CLIENT_SECRET'],
  hubspot: ['HUBSPOT_CLIENT_ID', 'HUBSPOT_CLIENT_SECRET'],
  salesforce: ['SALESFORCE_CLIENT_ID', 'SALESFORCE_CLIENT_SECRET'],
  attio: ['ATTIO_CLIENT_ID', 'ATTIO_CLIENT_SECRET'],
  gmail: ['GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET'],
  outlook: ['OUTLOOK_CLIENT_ID', 'OUTLOOK_CLIENT_SECRET'],
  asana: ['ASANA_CLIENT_ID', 'ASANA_CLIENT_SECRET'],
  monday: ['MONDAY_CLIENT_ID', 'MONDAY_CLIENT_SECRET'],
  zoho: ['ZOHO_CLIENT_ID', 'ZOHO_CLIENT_SECRET'],
}

const SALESFORCE_LOGIN_HOSTS = new Set(['login.salesforce.com', 'test.salesforce.com'])

const ZOHO_ACCOUNTS_HOSTS = new Set([
  'accounts.zoho.com',
  'accounts.zoho.eu',
  'accounts.zoho.in',
  'accounts.zoho.com.au',
  'accounts.zoho.jp',
  'accounts.zoho.ca',
  'accounts.zoho.sa',
])

const STANDARD = {
  salesforce: {
    authorize: 'https://login.salesforce.com/services/oauth2/authorize',
    token: 'https://login.salesforce.com/services/oauth2/token',
    scope: 'api refresh_token',
    params: { prompt: 'consent' },
  },
  attio: {
    authorize: 'https://app.attio.com/authorize',
    token: 'https://app.attio.com/oauth/token',
    scope: 'note:read-write record_permission:read-write object_configuration:read',
    json: true,
  },
  gmail: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/gmail.compose',
    params: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
  },
  outlook: {
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scope: 'offline_access https://graph.microsoft.com/Mail.ReadWrite',
    params: { response_mode: 'query', prompt: 'select_account' },
  },
  asana: {
    authorize: 'https://app.asana.com/-/oauth_authorize',
    token: 'https://app.asana.com/-/oauth_token',
    scope: 'tasks:write',
  },
  monday: {
    authorize: 'https://auth.monday.com/oauth2/authorize',
    token: 'https://auth.monday.com/oauth2/token',
    scope: 'boards:write',
  },
  zoho: {
    authorize: 'https://accounts.zoho.com/oauth/v2/auth',
    token: 'https://accounts.zoho.com/oauth/v2/token',
    scope: 'ZohoCRM.modules.contacts.READ,ZohoCRM.modules.notes.CREATE',
    params: { access_type: 'offline', prompt: 'consent' },
  },
}

function fixedOrigin(raw, fallback, hosts) {
  if (typeof raw !== 'string' || !raw.trim()) return fallback
  try {
    const url = new URL(raw.trim())
    if (url.protocol === 'https:' && hosts.has(url.hostname.toLowerCase())) return url.origin
  } catch {
    return fallback
  }
  return fallback
}

function specFor(provider, env) {
  const spec = STANDARD[provider]
  if (!spec) return null
  if (provider === 'salesforce') {
    const origin = fixedOrigin(env && env.SALESFORCE_LOGIN_URL, 'https://login.salesforce.com', SALESFORCE_LOGIN_HOSTS)
    return {
      ...spec,
      authorize: `${origin}/services/oauth2/authorize`,
      token: `${origin}/services/oauth2/token`,
    }
  }
  if (provider === 'zoho') {
    const origin = fixedOrigin(env && env.ZOHO_ACCOUNTS_URL, 'https://accounts.zoho.com', ZOHO_ACCOUNTS_HOSTS)
    return {
      ...spec,
      authorize: `${origin}/oauth/v2/auth`,
      token: `${origin}/oauth/v2/token`,
    }
  }
  return spec
}

export function isOAuthProvider(provider) {
  return OAUTH_PROVIDERS.has(provider)
}

export function publicBase(env) {
  const configured = env && typeof env.AUTOMATIONS_PUBLIC_URL === 'string' ? env.AUTOMATIONS_PUBLIC_URL.trim() : ''
  return (configured || 'https://annotated.click').replace(/\/$/, '')
}

export function redirectUri(provider, env) {
  return `${publicBase(env)}/api/integrations/${provider}/oauth/callback`
}

export function oauthClient(provider, env) {
  const keys = CLIENT_ENV[provider]
  if (!keys) return null
  const clientId = String((env && env[keys[0]]) || '').trim()
  const clientSecret = String((env && env[keys[1]]) || '').trim()
  if (!clientId || !clientSecret) return null
  return { clientId, clientSecret }
}

export function authorizeUrl(provider, env, state) {
  const client = oauthClient(provider, env)
  if (!client) return null
  const redirect = redirectUri(provider, env)
  if (provider === 'slack') {
    const url = new URL('https://slack.com/oauth/v2/authorize')
    url.searchParams.set('client_id', client.clientId)
    url.searchParams.set('scope', 'chat:write')
    url.searchParams.set('redirect_uri', redirect)
    url.searchParams.set('state', state)
    return url.toString()
  }
  if (provider === 'notion') {
    const url = new URL('https://api.notion.com/v1/oauth/authorize')
    url.searchParams.set('client_id', client.clientId)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('owner', 'user')
    url.searchParams.set('redirect_uri', redirect)
    url.searchParams.set('state', state)
    return url.toString()
  }
  if (provider === 'linear') {
    const url = new URL('https://linear.app/oauth/authorize')
    url.searchParams.set('client_id', client.clientId)
    url.searchParams.set('redirect_uri', redirect)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('scope', 'write')
    url.searchParams.set('state', state)
    url.searchParams.set('prompt', 'consent')
    return url.toString()
  }
  if (provider === 'hubspot') {
    const url = new URL('https://app.hubspot.com/oauth/authorize')
    url.searchParams.set('client_id', client.clientId)
    url.searchParams.set('redirect_uri', redirect)
    url.searchParams.set('scope', 'crm.objects.contacts.read crm.objects.notes.write')
    url.searchParams.set('state', state)
    return url.toString()
  }
  const spec = specFor(provider, env)
  if (!spec) return null
  const url = new URL(spec.authorize)
  url.searchParams.set('client_id', client.clientId)
  url.searchParams.set('redirect_uri', redirect)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('state', state)
  if (spec.scope) url.searchParams.set('scope', spec.scope)
  for (const [key, value] of Object.entries(spec.params || {})) url.searchParams.set(key, value)
  return url.toString()
}

function basicAuth(id, secret) {
  const bytes = new TextEncoder().encode(`${id}:${secret}`)
  let bin = ''
  for (const byte of bytes) bin += String.fromCharCode(byte)
  return btoa(bin)
}

async function readPayload(response) {
  return response.json().catch(() => null)
}

export async function exchangeCode(provider, env, code, fetchImpl) {
  const client = oauthClient(provider, env)
  if (!client) return { error: 'oauth_not_configured' }
  const fetchFn = fetchImpl || fetch
  const redirect = redirectUri(provider, env)
  if (provider === 'slack') {
    const body = new URLSearchParams({
      client_id: client.clientId,
      client_secret: client.clientSecret,
      code,
      redirect_uri: redirect,
    })
    const response = await fetchFn('https://slack.com/api/oauth.v2.access', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    })
    const payload = await readPayload(response)
    if (!payload || payload.ok === false || typeof payload.access_token !== 'string') return { error: 'oauth_exchange' }
    return {
      token: {
        access_token: payload.access_token,
        refresh_token: typeof payload.refresh_token === 'string' ? payload.refresh_token : '',
        scope: typeof payload.scope === 'string' ? payload.scope : '',
      },
    }
  }
  if (provider === 'notion') {
    const response = await fetchFn('https://api.notion.com/v1/oauth/token', {
      method: 'POST',
      headers: {
        authorization: `Basic ${basicAuth(client.clientId, client.clientSecret)}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ grant_type: 'authorization_code', code, redirect_uri: redirect }),
    })
    const payload = await readPayload(response)
    if (!response.ok || !payload || typeof payload.access_token !== 'string') return { error: 'oauth_exchange' }
    return {
      token: {
        access_token: payload.access_token,
        refresh_token: typeof payload.refresh_token === 'string' ? payload.refresh_token : '',
        workspace_id: typeof payload.workspace_id === 'string' ? payload.workspace_id : '',
      },
    }
  }
  if (provider === 'linear' || provider === 'hubspot') {
    const endpoint = provider === 'linear' ? 'https://api.linear.app/oauth/token' : 'https://api.hubapi.com/oauth/v1/token'
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirect,
      client_id: client.clientId,
      client_secret: client.clientSecret,
    })
    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    })
    const payload = await readPayload(response)
    if (!response.ok || !payload || typeof payload.access_token !== 'string') return { error: 'oauth_exchange' }
    return {
      token: {
        access_token: payload.access_token,
        refresh_token: typeof payload.refresh_token === 'string' ? payload.refresh_token : '',
        scope: typeof payload.scope === 'string' ? payload.scope : '',
      },
    }
  }
  const spec = specFor(provider, env)
  if (!spec) return { error: 'connector' }
  const tokenBody = {
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirect,
    client_id: client.clientId,
    client_secret: client.clientSecret,
  }
  const response = await fetchFn(spec.token, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': spec.json ? 'application/json' : 'application/x-www-form-urlencoded',
    },
    body: spec.json ? JSON.stringify(tokenBody) : new URLSearchParams(tokenBody),
  })
  const payload = await readPayload(response)
  if (!response.ok || !payload || typeof payload.access_token !== 'string') return { error: 'oauth_exchange' }
  const token = {
    access_token: payload.access_token,
    refresh_token: typeof payload.refresh_token === 'string' ? payload.refresh_token : '',
    scope: typeof payload.scope === 'string' ? payload.scope : '',
  }
  if (provider === 'salesforce') {
    const instance = inspectAllowedUrl(payload.instance_url, SALESFORCE_HOSTS)
    if (!instance.ok) return { error: 'oauth_exchange' }
    token.instance_url = instance.url
  }
  if (provider === 'monday') token.authorization = 'bearer'
  if (provider === 'zoho' && typeof payload.api_domain === 'string') {
    const domain = inspectAllowedUrl(payload.api_domain, ZOHO_API_HOSTS)
    if (domain.ok) token.api_domain = domain.url
  }
  return { token }
}

export async function issueState(provider, userId, env) {
  const secret = tokenKey(env)
  if (!secret) return { error: 'encryption_unconfigured' }
  const state = await signState(
    {
      v: 1,
      uid: userId,
      provider,
      exp: Date.now() + 10 * 60 * 1000,
      n: crypto.randomUUID(),
    },
    secret,
  )
  return { state }
}

export async function verifyState(state, provider, env) {
  const secret = tokenKey(env)
  if (!secret) return null
  const payload = await readState(state, secret)
  if (!payload || payload.provider !== provider) return null
  return payload
}

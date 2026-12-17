import { readState, signState, tokenKey } from './secrets.mjs'

const OAUTH_PROVIDERS = new Set(['slack', 'notion', 'linear', 'hubspot'])

const CLIENT_ENV = {
  slack: ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET'],
  notion: ['NOTION_CLIENT_ID', 'NOTION_CLIENT_SECRET'],
  linear: ['LINEAR_CLIENT_ID', 'LINEAR_CLIENT_SECRET'],
  hubspot: ['HUBSPOT_CLIENT_ID', 'HUBSPOT_CLIENT_SECRET'],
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
  return null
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
  return { error: 'connector' }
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

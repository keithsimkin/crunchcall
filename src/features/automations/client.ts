import type { OAuthProvider } from './draft'
import { SITE_URL } from '../../ui/useLicense'

export type IntegrationRecord = {
  id: string
  provider: string
  label: string
  config: Record<string, unknown>
  hasCredentials: boolean
}

export type RuleRecord = {
  id: string
  name: string
  enabled: boolean
  rule: {
    trigger?: { type?: string }
    actions?: { connector?: string; integrationId?: string; options?: Record<string, unknown> }[]
  }
}

type ApiResult = { ok: true; payload: Record<string, unknown> } | { ok: false; reason: string }

async function api(token: string, path: string, init?: { method?: string; body?: unknown }): Promise<ApiResult> {
  let response: Response
  try {
    response = await fetch(`${SITE_URL}${path}`, {
      method: init?.method || 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    })
  } catch {
    return { ok: false, reason: 'network' }
  }
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null
  if (!response.ok || !payload || payload.ok !== true) {
    const reason = payload && typeof payload.reason === 'string' ? payload.reason : 'unavailable'
    return { ok: false, reason }
  }
  return { ok: true, payload }
}

export async function loadAutomations(token: string) {
  const [rules, integrations] = await Promise.all([
    api(token, '/api/rules'),
    api(token, '/api/integrations'),
  ])
  if (!rules.ok) return rules
  if (!integrations.ok) return integrations
  return {
    ok: true as const,
    rules: Array.isArray(rules.payload.rules) ? (rules.payload.rules as RuleRecord[]) : [],
    integrations: Array.isArray(integrations.payload.integrations)
      ? (integrations.payload.integrations as IntegrationRecord[])
      : [],
  }
}

export async function saveIntegration(
  token: string,
  body: { provider: string; config?: Record<string, unknown>; token?: string },
) {
  const result = await api(token, '/api/integrations', { method: 'POST', body })
  if (!result.ok) return result
  const integration = result.payload.integration
  if (!integration || typeof integration !== 'object') return { ok: false as const, reason: 'unavailable' }
  return { ok: true as const, integration: integration as IntegrationRecord }
}

export async function saveRule(
  token: string,
  ruleId: string | null,
  body: { name: string; enabled: boolean; rule: unknown },
) {
  const result = await api(token, ruleId ? `/api/rules/${encodeURIComponent(ruleId)}` : '/api/rules', {
    method: ruleId ? 'PATCH' : 'POST',
    body,
  })
  if (!result.ok) return result
  const rule = result.payload.rule
  if (!rule || typeof rule !== 'object') return { ok: false as const, reason: 'unavailable' }
  return { ok: true as const, rule: rule as RuleRecord }
}

export async function startOAuth(token: string, provider: OAuthProvider) {
  const result = await api(token, `/api/integrations/${provider}/oauth/start`)
  if (!result.ok) return result
  const url = result.payload.url
  if (typeof url !== 'string' || !url) return { ok: false as const, reason: 'oauth_not_configured' }
  return { ok: true as const, url }
}

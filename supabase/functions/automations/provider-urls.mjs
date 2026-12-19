import { assertWebhookDestination, inspectWebhookUrl } from './ssrf.mjs'

export const SALESFORCE_HOSTS = ['salesforce.com', 'force.com', 'cloudforce.com', 'salesforce.mil']

export const ZOHO_API_HOSTS = [
  'zohoapis.com',
  'zohoapis.eu',
  'zohoapis.in',
  'zohoapis.com.au',
  'zohoapis.jp',
  'zohoapis.ca',
  'zohoapis.sa',
  'zohoapis.com.cn',
]

function hostAllowed(hostname, suffixes) {
  const host = String(hostname || '').toLowerCase()
  return suffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))
}

export function inspectAllowedUrl(raw, suffixes) {
  const inspected = inspectWebhookUrl(raw)
  if (!inspected.ok) return inspected
  if (!hostAllowed(inspected.hostname, suffixes)) return { ok: false, reason: 'invalid_url' }
  return { ok: true, url: new URL(inspected.url).origin, hostname: inspected.hostname }
}

export async function assertAllowedUrl(raw, suffixes, resolveHost) {
  const inspected = inspectAllowedUrl(raw, suffixes)
  if (!inspected.ok) return inspected
  const verdict = await assertWebhookDestination(inspected.url, resolveHost)
  if (!verdict.ok) return verdict
  return inspected
}

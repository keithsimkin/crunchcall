const DEFAULT_POLICY = { kind: 'all', config: {} }

export function normalizePolicy(row) {
  if (!row || typeof row !== 'object') return DEFAULT_POLICY
  const kind = typeof row.kind === 'string' ? row.kind : 'all'
  const config = row.config && typeof row.config === 'object' ? row.config : {}
  return { kind, config }
}

export function shouldScheduleBot(event, policyInput) {
  const policy = normalizePolicy(policyInput)
  const url = event.meetingUrl || ''
  if (!url) return { ok: false, reason: 'no_meeting_url' }

  const title = String(event.title || '')

  if (policy.kind === 'skip_keywords') {
    const keywords = keywordList(policy.config)
    if (keywords.some((word) => title.toLowerCase().includes(word))) {
      return { ok: false, reason: 'skip_keyword' }
    }
    return { ok: true, meetingUrl: url }
  }

  if (policy.kind === 'title_regex') {
    const pattern = typeof policy.config.pattern === 'string' ? policy.config.pattern : ''
    if (!pattern) return { ok: false, reason: 'invalid_policy' }
    let regex
    try {
      regex = new RegExp(pattern, policy.config.flags || 'i')
    } catch {
      return { ok: false, reason: 'invalid_policy' }
    }
    if (!regex.test(title)) return { ok: false, reason: 'title_mismatch' }
    return { ok: true, meetingUrl: url }
  }

  if (policy.kind === 'external_only') {
    if (!event.external) return { ok: false, reason: 'not_external' }
    return { ok: true, meetingUrl: url }
  }

  return { ok: true, meetingUrl: url }
}

function keywordList(config) {
  const raw = config && config.keywords
  if (!Array.isArray(raw)) return []
  return raw.map((word) => String(word || '').trim().toLowerCase()).filter(Boolean)
}

export const POLICY_KINDS = ['all', 'external_only', 'title_regex', 'skip_keywords']
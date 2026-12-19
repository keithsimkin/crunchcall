/**
 * Local automations (this PC). Rules mirror the cloud rule schema
 * (supabase/functions/automations) so the same shape can sync when signed in.
 * webhook/slack destinations are posted directly; notion/linear/hubspot need
 * a connected account credential and report `needs-connection` honestly
 * instead of pretending to deliver.
 */

export type AutomationConnector = 'slack' | 'notion' | 'linear' | 'hubspot' | 'webhook'

export type LocalAutomationRule = {
  id: string
  name: string
  enabled: boolean
  connector: AutomationConnector
  /** Webhook URL for webhook/slack; channel/page/team hint for the others. */
  destination: string
  /** Optional case-insensitive keyword that must appear in title/summary. */
  keyword: string
  createdAt: number
}

export type AutomationRunResult = {
  ruleId: string
  ruleName: string
  connector: AutomationConnector
  status: 'ok' | 'failed' | 'skipped' | 'needs-connection'
  message: string
  at: number
}

export type AutomationMeeting = {
  id: string
  title: string
  summary: string
  actions: { text: string; owner: string | null; due: string | null }[]
}

const RULES_KEY = 'crunchcall.automations.v1'
const RUNS_KEY = 'crunchcall.automationRuns.v1'

export const AUTOMATION_PRESETS: Omit<LocalAutomationRule, 'id' | 'createdAt'>[] = [
  {
    name: 'Send every summary to Slack',
    enabled: true,
    connector: 'slack',
    destination: '',
    keyword: '',
  },
  {
    name: 'Send customer calls to a webhook',
    enabled: true,
    connector: 'webhook',
    destination: '',
    keyword: 'customer',
  },
  {
    name: 'Summaries into Notion',
    enabled: false,
    connector: 'notion',
    destination: '',
    keyword: '',
  },
]

export function readAutomationRules(): LocalAutomationRule[] {
  try {
    const raw = localStorage.getItem(RULES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (row): row is LocalAutomationRule =>
        Boolean(row) && typeof row === 'object' && typeof (row as LocalAutomationRule).id === 'string',
    )
  } catch {
    return []
  }
}

export function saveAutomationRules(rules: LocalAutomationRule[]): void {
  try {
    localStorage.setItem(RULES_KEY, JSON.stringify(rules))
  } catch {
    /* storage unavailable */
  }
}

export function readAutomationRuns(): AutomationRunResult[] {
  try {
    const raw = localStorage.getItem(RUNS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as AutomationRunResult[]) : []
  } catch {
    return []
  }
}

export function recordAutomationRuns(results: AutomationRunResult[]): AutomationRunResult[] {
  const runs = [...results.reverse(), ...readAutomationRuns()].slice(0, 50)
  try {
    localStorage.setItem(RUNS_KEY, JSON.stringify(runs))
  } catch {
    /* storage unavailable */
  }
  return runs
}

export function ruleMatches(rule: LocalAutomationRule, meeting: AutomationMeeting): boolean {
  if (!rule.enabled) return false
  const keyword = rule.keyword.trim().toLowerCase()
  if (!keyword) return true
  const blob = `${meeting.title} ${meeting.summary}`.toLowerCase()
  return blob.includes(keyword)
}

function summaryText(meeting: AutomationMeeting): string {
  const steps = meeting.actions.length
    ? meeting.actions.map((a) => `- ${a.text}${a.owner ? ` — ${a.owner}` : ''}${a.due ? ` (${a.due})` : ''}`).join('\n')
    : '- No next steps captured.'
  return `*${meeting.title}*\n${meeting.summary}\n\nNext steps:\n${steps}`
}

export async function runLocalAutomations(
  meeting: AutomationMeeting,
  rules: LocalAutomationRule[] = readAutomationRules(),
  fetchImpl: typeof fetch = fetch,
): Promise<AutomationRunResult[]> {
  const results: AutomationRunResult[] = []
  for (const rule of rules) {
    const at = Date.now()
    if (!rule.enabled) {
      results.push({ ruleId: rule.id, ruleName: rule.name, connector: rule.connector, status: 'skipped', message: 'Rule is off.', at })
      continue
    }
    if (!ruleMatches(rule, meeting)) {
      results.push({ ruleId: rule.id, ruleName: rule.name, connector: rule.connector, status: 'skipped', message: 'Conditions did not match.', at })
      continue
    }
    if (rule.connector === 'webhook' || rule.connector === 'slack') {
      const url = rule.destination.trim()
      if (!url) {
        results.push({ ruleId: rule.id, ruleName: rule.name, connector: rule.connector, status: 'needs-connection', message: 'Add a webhook URL first.', at })
        continue
      }
      try {
        const response = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(
            rule.connector === 'slack'
              ? { text: summaryText(meeting) }
              : { meetingId: meeting.id, title: meeting.title, summary: meeting.summary, actions: meeting.actions },
          ),
        })
        results.push({
          ruleId: rule.id,
          ruleName: rule.name,
          connector: rule.connector,
          status: response.ok ? 'ok' : 'failed',
          message: response.ok ? `Delivered (HTTP ${response.status}).` : `Destination returned HTTP ${response.status}.`,
          at,
        })
      } catch (error) {
        results.push({
          ruleId: rule.id,
          ruleName: rule.name,
          connector: rule.connector,
          status: 'failed',
          message: error instanceof Error ? error.message : 'Delivery failed.',
          at,
        })
      }
      continue
    }
    results.push({
      ruleId: rule.id,
      ruleName: rule.name,
      connector: rule.connector,
      status: 'needs-connection',
      message: `Connect ${rule.connector} under your account to deliver there. The cloud automation runner handles it once connected.`,
      at,
    })
  }
  if (results.length) recordAutomationRuns(results)
  return results
}

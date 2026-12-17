import { useEffect, useState } from 'react'
import {
  buildRule,
  emptyForm,
  formFromRemote,
  type AutomationForm,
  type AutomationTrigger,
} from '../features/automations/draft'
import { loadAutomations, saveIntegration, saveRule, startOAuth } from '../features/automations/client'
import { desktopAccessToken } from './desktopSiteAuth'

const REASONS: Record<string, string> = {
  actions: 'Add a Slack channel, Notion database, webhook URL, Linear team, or turn on HubSpot.',
  ssrf: 'That webhook URL is not allowed. Use a public https address.',
  invalid_url: 'Enter a public https webhook URL.',
  oauth_not_configured: 'OAuth is not configured for this connector yet. Paste an access token instead.',
  encryption_unconfigured: 'Token encryption is not configured on the server yet.',
  auth: 'Sign in again to save automations.',
  network: 'Could not reach annotated.click. Check your connection and try again.',
  unavailable: 'Automations could not be saved. Try again in a moment.',
}

function reasonText(reason: string) {
  return REASONS[reason] || 'Automations could not be saved. Try again in a moment.'
}

export function AutomationSettings() {
  const [form, setForm] = useState<AutomationForm>(emptyForm)
  const [ruleId, setRuleId] = useState<string | null>(null)
  const [tokens, setTokens] = useState({ slack: '', notion: '', linear: '', hubspot: '' })
  const [saved, setSaved] = useState({ slack: false, notion: false, linear: false, hubspot: false })
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    void (async () => {
      const session = await desktopAccessToken()
      if (!session?.ok || !live) return
      const loaded = await loadAutomations(session.access_token)
      if (!live || !loaded.ok) return
      const next = formFromRemote(loaded.rules, loaded.integrations)
      setForm(next.form)
      setRuleId(next.ruleId)
      setSaved({
        slack: Boolean(loaded.integrations.find((item) => item.provider === 'slack' && item.hasCredentials)),
        notion: Boolean(loaded.integrations.find((item) => item.provider === 'notion' && item.hasCredentials)),
        linear: Boolean(loaded.integrations.find((item) => item.provider === 'linear' && item.hasCredentials)),
        hubspot: Boolean(loaded.integrations.find((item) => item.provider === 'hubspot' && item.hasCredentials)),
      })
    })()
    return () => {
      live = false
    }
  }, [])

  function patch(next: Partial<AutomationForm>) {
    setForm((current) => ({ ...current, ...next }))
  }

  async function connect(provider: 'slack' | 'notion' | 'linear' | 'hubspot') {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const session = await desktopAccessToken()
      if (!session?.ok) {
        setError('Sign in to your annotated account first.')
        return
      }
      const started = await startOAuth(session.access_token, provider)
      if (!started.ok) {
        setError(reasonText(started.reason))
        return
      }
      const open = window.crunchcall?.openExternal
      if (open) await open(started.url)
      else window.open(started.url, '_blank', 'noopener,noreferrer')
      setMessage('Finish the connection in your browser, then save again if you still need to set a destination.')
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const session = await desktopAccessToken()
      if (!session?.ok) {
        setError('Sign in to your annotated account first.')
        return
      }
      const access = session.access_token
      const ids: { slack?: string; notion?: string; webhook?: string; linear?: string; hubspot?: string } = {}
      const writes: { provider: keyof typeof ids; config: Record<string, unknown>; token?: string }[] = []
      if (form.slackChannel.trim() || tokens.slack.trim() || saved.slack) {
        writes.push({
          provider: 'slack',
          config: { channel: form.slackChannel.trim().replace(/^#/, '') },
          ...(tokens.slack.trim() ? { token: tokens.slack.trim() } : {}),
        })
      }
      if (form.notionDatabaseId.trim() || tokens.notion.trim() || saved.notion) {
        writes.push({
          provider: 'notion',
          config: { databaseId: form.notionDatabaseId.trim() },
          ...(tokens.notion.trim() ? { token: tokens.notion.trim() } : {}),
        })
      }
      if (form.webhookUrl.trim()) {
        writes.push({ provider: 'webhook', config: { webhookUrl: form.webhookUrl.trim() } })
      }
      if (form.linearTeamId.trim() || tokens.linear.trim() || saved.linear) {
        writes.push({
          provider: 'linear',
          config: { teamId: form.linearTeamId.trim() },
          ...(tokens.linear.trim() ? { token: tokens.linear.trim() } : {}),
        })
      }
      if (form.logHubspot || form.hubspotEmail.trim() || tokens.hubspot.trim() || saved.hubspot) {
        writes.push({
          provider: 'hubspot',
          config: { email: form.hubspotEmail.trim(), logNotes: form.logHubspot },
          ...(tokens.hubspot.trim() ? { token: tokens.hubspot.trim() } : {}),
        })
      }
      for (const write of writes) {
        const savedRow = await saveIntegration(access, write)
        if (!savedRow.ok) {
          setError(reasonText(savedRow.reason))
          return
        }
        ids[write.provider] = savedRow.integration.id
        if (write.token && write.provider !== 'webhook') {
          setSaved((current) => ({ ...current, [write.provider]: true }))
        }
      }
      const draft = buildRule(form, ids)
      if (!draft.ok) {
        setError(reasonText(draft.reason))
        return
      }
      const stored = await saveRule(access, ruleId, { name: draft.name, enabled: draft.enabled, rule: draft.rule })
      if (!stored.ok) {
        setError(reasonText(stored.reason))
        return
      }
      setRuleId(stored.rule.id)
      setTokens({ slack: '', notion: '', linear: '', hubspot: '' })
      setMessage(draft.enabled ? 'Automation saved. It runs when the trigger fires.' : 'Automation saved and turned off.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="set-section">
      <div className="set-section-head">
        <p className="pop-group-label">Automations</p>
      </div>
      <div className="pop-group">
        <div className="pop-row">
          <div>
            <p className="set-label">Enable rule</p>
            <p className="help">Post the summary and action items when this rule matches.</p>
          </div>
          <div className="pop-control">
            <button
              type="button"
              role="switch"
              aria-checked={form.enabled}
              aria-label="Enable automation rule"
              className={form.enabled ? 'switch on' : 'switch'}
              disabled={busy}
              onClick={() => patch({ enabled: !form.enabled })}
            >
              <span />
            </button>
          </div>
        </div>
        <div className="pop-row stack">
          <div>
            <p className="set-label">Trigger</p>
            <p className="help">Meeting ready runs after notes exist. Action created runs for one new action item.</p>
          </div>
          <div className="pop-control">
            <div className="seg" role="radiogroup" aria-label="Automation trigger">
              {(
                [
                  ['meeting.ready', 'Meeting ready'],
                  ['action_item.created', 'Action created'],
                ] as [AutomationTrigger, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={form.trigger === id}
                  className={form.trigger === id ? 'on' : ''}
                  disabled={busy}
                  onClick={() => patch({ trigger: id })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <Field
          title="Slack channel"
          help="Channel name or ID. Connect Slack, or paste a bot token with chat:write."
          value={form.slackChannel}
          placeholder="#meetings"
          disabled={busy}
          onChange={(slackChannel) => patch({ slackChannel })}
        />
        <TokenRow
          title="Slack token"
          help={saved.slack ? 'A Slack token is already saved. Paste a new one to replace it.' : 'Optional until OAuth is configured.'}
          value={tokens.slack}
          placeholder={saved.slack ? 'Token saved' : 'xoxb-…'}
          disabled={busy}
          connectLabel="Connect Slack"
          onChange={(slack) => setTokens((current) => ({ ...current, slack }))}
          onConnect={() => void connect('slack')}
        />
        <Field
          title="Notion database"
          help="Database ID or a Notion URL that contains it. The title property should be Name, unless you set another on the integration."
          value={form.notionDatabaseId}
          placeholder="Database ID"
          disabled={busy}
          onChange={(notionDatabaseId) => patch({ notionDatabaseId })}
        />
        <TokenRow
          title="Notion token"
          help={saved.notion ? 'A Notion token is already saved.' : 'Paste an internal integration token, or connect OAuth.'}
          value={tokens.notion}
          placeholder={saved.notion ? 'Token saved' : 'ntn_…'}
          disabled={busy}
          connectLabel="Connect Notion"
          onChange={(notion) => setTokens((current) => ({ ...current, notion }))}
          onConnect={() => void connect('notion')}
        />
        <Field
          title="Webhook URL"
          help="Public https endpoint. Private addresses and cloud metadata hosts are rejected."
          value={form.webhookUrl}
          placeholder="https://example.com/hooks/annotated"
          disabled={busy}
          onChange={(webhookUrl) => patch({ webhookUrl })}
        />
        <Field
          title="Linear team"
          help="Team ID used when creating an issue for each action item."
          value={form.linearTeamId}
          placeholder="Team ID"
          disabled={busy}
          onChange={(linearTeamId) => patch({ linearTeamId })}
        />
        <TokenRow
          title="Linear token"
          help={saved.linear ? 'A Linear token is already saved.' : 'Personal API key or OAuth access token.'}
          value={tokens.linear}
          placeholder={saved.linear ? 'Token saved' : 'lin_api_…'}
          disabled={busy}
          connectLabel="Connect Linear"
          onChange={(linear) => setTokens((current) => ({ ...current, linear }))}
          onConnect={() => void connect('linear')}
        />
        <div className="pop-row">
          <div>
            <p className="set-label">HubSpot note</p>
            <p className="help">Log the summary on a contact when an email is known, or as an unlinked note.</p>
          </div>
          <div className="pop-control">
            <button
              type="button"
              role="switch"
              aria-checked={form.logHubspot}
              aria-label="Log meeting notes to HubSpot"
              className={form.logHubspot ? 'switch on' : 'switch'}
              disabled={busy}
              onClick={() => patch({ logHubspot: !form.logHubspot })}
            >
              <span />
            </button>
          </div>
        </div>
        <Field
          title="HubSpot email"
          help="Optional contact email. Meeting attendee emails are used when this is empty."
          value={form.hubspotEmail}
          placeholder="ada@example.com"
          disabled={busy}
          onChange={(hubspotEmail) => patch({ hubspotEmail })}
        />
        <TokenRow
          title="HubSpot token"
          help={saved.hubspot ? 'A HubSpot token is already saved.' : 'Private app token, or connect OAuth.'}
          value={tokens.hubspot}
          placeholder={saved.hubspot ? 'Token saved' : 'pat-…'}
          disabled={busy}
          connectLabel="Connect HubSpot"
          onChange={(hubspot) => setTokens((current) => ({ ...current, hubspot }))}
          onConnect={() => void connect('hubspot')}
        />
        <div className="pop-row">
          <div>
            <p className="set-label">Save</p>
            <p className="help">Stores the rule and destinations on your annotated account.</p>
          </div>
          <div className="pop-control">
            <button type="button" className="btn small primary" disabled={busy} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save automation'}
            </button>
          </div>
        </div>
      </div>
      {message ? <p className="pop-note">{message}</p> : null}
      {error ? <p className="pop-alert">{error}</p> : null}
    </section>
  )
}

function Field({
  title,
  help,
  value,
  placeholder,
  disabled,
  onChange,
}: {
  title: string
  help: string
  value: string
  placeholder: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <div className="pop-row stack">
      <div>
        <p className="set-label">{title}</p>
        <p className="help">{help}</p>
      </div>
      <div className="pop-control">
        <input
          className="name-field"
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          spellCheck={false}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </div>
  )
}

function TokenRow({
  title,
  help,
  value,
  placeholder,
  disabled,
  connectLabel,
  onChange,
  onConnect,
}: {
  title: string
  help: string
  value: string
  placeholder: string
  disabled: boolean
  connectLabel: string
  onChange: (value: string) => void
  onConnect: () => void
}) {
  return (
    <div className="pop-row stack">
      <div>
        <p className="set-label">{title}</p>
        <p className="help">{help}</p>
      </div>
      <div className="pop-control">
        <input
          className="name-field"
          type="password"
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          spellCheck={false}
          onChange={(event) => onChange(event.target.value)}
        />
        <div className="head-actions">
          <button type="button" className="btn small ghost" disabled={disabled} onClick={onConnect}>
            {connectLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

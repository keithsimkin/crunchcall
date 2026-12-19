import { useEffect, useState } from 'react'
import {
  buildRule,
  emptyForm,
  formFromRemote,
  type AutomationForm,
  type AutomationIds,
  type ApiKeyProvider,
  type AutomationTrigger,
  type OAuthProvider,
} from '../features/automations/draft'
import { loadAutomations, saveIntegration, saveRule, startOAuth } from '../features/automations/client'
import { desktopAccessToken } from './desktopSiteAuth'

const REASONS: Record<string, string> = {
  actions:
    'Add a destination: Slack, Notion, a webhook, Linear, HubSpot, Salesforce, Attio, Gmail, Outlook, Asana, monday, Zoho, folk, Intercom, Plain, PostHog, or Ashby.',
  ssrf: 'That URL is not allowed. Use a public https address.',
  invalid_url: 'Enter a public https URL.',
  oauth_not_configured: 'OAuth is not configured for this connector yet. Paste an access token instead.',
  encryption_unconfigured: 'Token encryption is not configured on the server yet.',
  auth: 'Sign in again to save automations.',
  network: 'Could not reach annotated.click. Check your connection and try again.',
  unavailable: 'Automations could not be saved. Try again in a moment.',
}

function reasonText(reason: string) {
  return REASONS[reason] || 'Automations could not be saved. Try again in a moment.'
}

const TOKEN_PROVIDERS = [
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
  'folk',
  'intercom',
  'plain',
  'posthog',
  'ashby',
] as const satisfies readonly (OAuthProvider | ApiKeyProvider)[]

type TokenProvider = (typeof TOKEN_PROVIDERS)[number]

function emptyTokens() {
  return Object.fromEntries(TOKEN_PROVIDERS.map((provider) => [provider, ''])) as Record<TokenProvider, string>
}

function credentialFlags(integrations: { provider: string; hasCredentials?: boolean }[]) {
  const flags = Object.fromEntries(TOKEN_PROVIDERS.map((provider) => [provider, false])) as Record<TokenProvider, boolean>
  for (const item of integrations) {
    if (!item.hasCredentials) continue
    if (TOKEN_PROVIDERS.includes(item.provider as TokenProvider)) flags[item.provider as TokenProvider] = true
  }
  return flags
}

export function AutomationSettings() {
  const [form, setForm] = useState<AutomationForm>(emptyForm)
  const [ruleId, setRuleId] = useState<string | null>(null)
  const [tokens, setTokens] = useState(emptyTokens)
  const [saved, setSaved] = useState(() => credentialFlags([]))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    void (async () => {
      const session = await desktopAccessToken()
      if (!session || !live) return
      const loaded = await loadAutomations(session.access_token)
      if (!live || !loaded.ok) return
      const next = formFromRemote(loaded.rules, loaded.integrations)
      setForm(next.form)
      setRuleId(next.ruleId)
      setSaved(credentialFlags(loaded.integrations))
    })()
    return () => {
      live = false
    }
  }, [])

  function patch(next: Partial<AutomationForm>) {
    setForm((current) => ({ ...current, ...next }))
  }

  async function connect(provider: OAuthProvider) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const session = await desktopAccessToken()
      if (!session) {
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
      if (!session) {
        setError('Sign in to your annotated account first.')
        return
      }
      const access = session.access_token
      const ids: AutomationIds = {}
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
      if (form.logSalesforce || form.salesforceEmail.trim() || form.salesforceInstanceUrl.trim() || tokens.salesforce.trim() || saved.salesforce) {
        writes.push({
          provider: 'salesforce',
          config: {
            email: form.salesforceEmail.trim(),
            instanceUrl: form.salesforceInstanceUrl.trim(),
            logNotes: form.logSalesforce,
          },
          ...(tokens.salesforce.trim() ? { token: tokens.salesforce.trim() } : {}),
        })
      }
      if (form.logAttio || form.attioEmail.trim() || tokens.attio.trim() || saved.attio) {
        writes.push({
          provider: 'attio',
          config: { email: form.attioEmail.trim(), logNotes: form.logAttio },
          ...(tokens.attio.trim() ? { token: tokens.attio.trim() } : {}),
        })
      }
      if (form.saveGmail || form.gmailTo.trim() || tokens.gmail.trim() || saved.gmail) {
        writes.push({
          provider: 'gmail',
          config: { to: form.gmailTo.trim() },
          ...(tokens.gmail.trim() ? { token: tokens.gmail.trim() } : {}),
        })
      }
      if (form.saveOutlook || form.outlookTo.trim() || tokens.outlook.trim() || saved.outlook) {
        writes.push({
          provider: 'outlook',
          config: { to: form.outlookTo.trim() },
          ...(tokens.outlook.trim() ? { token: tokens.outlook.trim() } : {}),
        })
      }
      if (form.asanaProjectId.trim() || tokens.asana.trim() || saved.asana) {
        writes.push({
          provider: 'asana',
          config: { projectId: form.asanaProjectId.trim() },
          ...(tokens.asana.trim() ? { token: tokens.asana.trim() } : {}),
        })
      }
      if (form.mondayBoardId.trim() || form.mondayGroupId.trim() || tokens.monday.trim() || saved.monday) {
        writes.push({
          provider: 'monday',
          config: { boardId: form.mondayBoardId.trim(), groupId: form.mondayGroupId.trim() },
          ...(tokens.monday.trim() ? { token: tokens.monday.trim() } : {}),
        })
      }
      if (form.logZoho || form.zohoEmail.trim() || form.zohoApiDomain.trim() || tokens.zoho.trim() || saved.zoho) {
        writes.push({
          provider: 'zoho',
          config: {
            email: form.zohoEmail.trim(),
            apiDomain: form.zohoApiDomain.trim(),
            logNotes: form.logZoho,
          },
          ...(tokens.zoho.trim() ? { token: tokens.zoho.trim() } : {}),
        })
      }
      if (form.logFolk || form.folkEmail.trim() || tokens.folk.trim() || saved.folk) {
        writes.push({
          provider: 'folk',
          config: { email: form.folkEmail.trim(), logFolk: form.logFolk },
          ...(tokens.folk.trim() ? { token: tokens.folk.trim() } : {}),
        })
      }
      if (form.logIntercom || form.intercomEmail.trim() || tokens.intercom.trim() || saved.intercom) {
        writes.push({
          provider: 'intercom',
          config: { email: form.intercomEmail.trim(), region: form.intercomRegion, logIntercom: form.logIntercom },
          ...(tokens.intercom.trim() ? { token: tokens.intercom.trim() } : {}),
        })
      }
      if (form.logPlain || form.plainEmail.trim() || tokens.plain.trim() || saved.plain) {
        writes.push({
          provider: 'plain',
          config: { email: form.plainEmail.trim(), logPlain: form.logPlain },
          ...(tokens.plain.trim() ? { token: tokens.plain.trim() } : {}),
        })
      }
      if (form.logPosthog || form.posthogHost.trim() || form.posthogDistinctId.trim() || tokens.posthog.trim() || saved.posthog) {
        writes.push({
          provider: 'posthog',
          config: {
            host: form.posthogHost.trim(),
            distinctId: form.posthogDistinctId.trim(),
            logPosthog: form.logPosthog,
          },
          ...(tokens.posthog.trim() ? { token: tokens.posthog.trim() } : {}),
        })
      }
      if (form.logAshby || form.ashbyEmail.trim() || tokens.ashby.trim() || saved.ashby) {
        writes.push({
          provider: 'ashby',
          config: { email: form.ashbyEmail.trim(), logAshby: form.logAshby },
          ...(tokens.ashby.trim() ? { token: tokens.ashby.trim() } : {}),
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
      setTokens(emptyTokens())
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
        <SwitchRow
          title="Salesforce note"
          help="Find a Contact or Lead by email and add a note plus a completed task."
          checked={form.logSalesforce}
          label="Log meeting notes to Salesforce"
          disabled={busy}
          onClick={() => patch({ logSalesforce: !form.logSalesforce })}
        />
        <Field
          title="Salesforce email"
          help="Optional. Attendee emails are used when this is empty."
          value={form.salesforceEmail}
          placeholder="ada@example.com"
          disabled={busy}
          onChange={(salesforceEmail) => patch({ salesforceEmail })}
        />
        <Field
          title="Salesforce instance"
          help="Required for a pasted token, for example https://yourcompany.my.salesforce.com. OAuth stores this for you."
          value={form.salesforceInstanceUrl}
          placeholder="https://yourcompany.my.salesforce.com"
          disabled={busy}
          onChange={(salesforceInstanceUrl) => patch({ salesforceInstanceUrl })}
        />
        <TokenRow
          title="Salesforce token"
          help={saved.salesforce ? 'A Salesforce token is already saved.' : 'Paste an access token, or connect OAuth.'}
          value={tokens.salesforce}
          placeholder={saved.salesforce ? 'Token saved' : 'Access token'}
          disabled={busy}
          connectLabel="Connect Salesforce"
          onChange={(salesforce) => setTokens((current) => ({ ...current, salesforce }))}
          onConnect={() => void connect('salesforce')}
        />
        <SwitchRow
          title="Attio note"
          help="Add a note on the person with this email. Creates the person when they are not in Attio yet."
          checked={form.logAttio}
          label="Log meeting notes to Attio"
          disabled={busy}
          onClick={() => patch({ logAttio: !form.logAttio })}
        />
        <Field
          title="Attio email"
          help="Optional person email. Attendee emails are used when this is empty."
          value={form.attioEmail}
          placeholder="ada@example.com"
          disabled={busy}
          onChange={(attioEmail) => patch({ attioEmail })}
        />
        <TokenRow
          title="Attio token"
          help={saved.attio ? 'An Attio token is already saved.' : 'Paste an access token, or connect OAuth.'}
          value={tokens.attio}
          placeholder={saved.attio ? 'Token saved' : 'Access token'}
          disabled={busy}
          connectLabel="Connect Attio"
          onChange={(attio) => setTokens((current) => ({ ...current, attio }))}
          onConnect={() => void connect('attio')}
        />
        <SwitchRow
          title="Gmail draft"
          help="Save the summary as a Gmail draft. Sending stays off unless the rule sets send."
          checked={form.saveGmail}
          label="Save a Gmail draft"
          disabled={busy}
          onClick={() => patch({ saveGmail: !form.saveGmail })}
        />
        <Field
          title="Gmail to"
          help="Optional recipients. Attendee emails are used when this is empty."
          value={form.gmailTo}
          placeholder="ada@example.com"
          disabled={busy}
          onChange={(gmailTo) => patch({ gmailTo })}
        />
        <TokenRow
          title="Gmail token"
          help={saved.gmail ? 'A Gmail token is already saved.' : 'Paste an access token with gmail.compose, or connect OAuth.'}
          value={tokens.gmail}
          placeholder={saved.gmail ? 'Token saved' : 'ya29…'}
          disabled={busy}
          connectLabel="Connect Gmail"
          onChange={(gmail) => setTokens((current) => ({ ...current, gmail }))}
          onConnect={() => void connect('gmail')}
        />
        <SwitchRow
          title="Outlook draft"
          help="Save the summary as an Outlook draft. Sending stays off unless the rule sets send."
          checked={form.saveOutlook}
          label="Save an Outlook draft"
          disabled={busy}
          onClick={() => patch({ saveOutlook: !form.saveOutlook })}
        />
        <Field
          title="Outlook to"
          help="Optional recipients. Attendee emails are used when this is empty."
          value={form.outlookTo}
          placeholder="ada@example.com"
          disabled={busy}
          onChange={(outlookTo) => patch({ outlookTo })}
        />
        <TokenRow
          title="Outlook token"
          help={saved.outlook ? 'An Outlook token is already saved.' : 'Paste a Graph access token, or connect OAuth.'}
          value={tokens.outlook}
          placeholder={saved.outlook ? 'Token saved' : 'Access token'}
          disabled={busy}
          connectLabel="Connect Outlook"
          onChange={(outlook) => setTokens((current) => ({ ...current, outlook }))}
          onConnect={() => void connect('outlook')}
        />
        <Field
          title="Asana project"
          help="Project ID or an Asana URL. One task is created for each action item."
          value={form.asanaProjectId}
          placeholder="Project ID"
          disabled={busy}
          onChange={(asanaProjectId) => patch({ asanaProjectId })}
        />
        <TokenRow
          title="Asana token"
          help={saved.asana ? 'An Asana token is already saved.' : 'Personal access token or OAuth access token.'}
          value={tokens.asana}
          placeholder={saved.asana ? 'Token saved' : 'Access token'}
          disabled={busy}
          connectLabel="Connect Asana"
          onChange={(asana) => setTokens((current) => ({ ...current, asana }))}
          onConnect={() => void connect('asana')}
        />
        <Field
          title="monday board"
          help="Board ID or a monday.com board URL. One item is created for each action item."
          value={form.mondayBoardId}
          placeholder="Board ID"
          disabled={busy}
          onChange={(mondayBoardId) => patch({ mondayBoardId })}
        />
        <Field
          title="monday group"
          help="Optional group ID. Items land in the board default group when this is empty."
          value={form.mondayGroupId}
          placeholder="topics"
          disabled={busy}
          onChange={(mondayGroupId) => patch({ mondayGroupId })}
        />
        <TokenRow
          title="monday token"
          help={saved.monday ? 'A monday token is already saved.' : 'Paste a personal API token, or connect OAuth.'}
          value={tokens.monday}
          placeholder={saved.monday ? 'Token saved' : 'API token'}
          disabled={busy}
          connectLabel="Connect monday"
          onChange={(monday) => setTokens((current) => ({ ...current, monday }))}
          onConnect={() => void connect('monday')}
        />
        <SwitchRow
          title="Zoho note"
          help="Find a contact by email and add a CRM note."
          checked={form.logZoho}
          label="Log meeting notes to Zoho CRM"
          disabled={busy}
          onClick={() => patch({ logZoho: !form.logZoho })}
        />
        <Field
          title="Zoho email"
          help="Optional contact email. Attendee emails are used when this is empty."
          value={form.zohoEmail}
          placeholder="ada@example.com"
          disabled={busy}
          onChange={(zohoEmail) => patch({ zohoEmail })}
        />
        <Field
          title="Zoho API domain"
          help="Optional. Use https://www.zohoapis.eu or another data-center host. OAuth stores this when Zoho returns it."
          value={form.zohoApiDomain}
          placeholder="https://www.zohoapis.com"
          disabled={busy}
          onChange={(zohoApiDomain) => patch({ zohoApiDomain })}
        />
        <TokenRow
          title="Zoho token"
          help={saved.zoho ? 'A Zoho token is already saved.' : 'Paste an OAuth access token, or connect Zoho.'}
          value={tokens.zoho}
          placeholder={saved.zoho ? 'Token saved' : 'Access token'}
          disabled={busy}
          connectLabel="Connect Zoho"
          onChange={(zoho) => setTokens((current) => ({ ...current, zoho }))}
          onConnect={() => void connect('zoho')}
        />
        <div className="pop-row">
          <div>
            <p className="set-label">folk note</p>
            <p className="help">Add a public CRM note on the person whose email matches.</p>
          </div>
          <div className="pop-control">
            <button
              type="button"
              role="switch"
              aria-checked={form.logFolk}
              aria-label="Log meeting notes to folk"
              className={form.logFolk ? 'switch on' : 'switch'}
              disabled={busy}
              onClick={() => patch({ logFolk: !form.logFolk })}
            >
              <span />
            </button>
          </div>
        </div>
        <Field
          title="folk email"
          help="Optional. Meeting attendee emails are used when this is empty. Skips when no person matches."
          value={form.folkEmail}
          placeholder="ada@example.com"
          disabled={busy}
          onChange={(folkEmail) => patch({ folkEmail })}
        />
        <TokenRow
          title="folk API key"
          help={saved.folk ? 'A folk API key is already saved.' : 'Bearer key from folk settings.'}
          value={tokens.folk}
          placeholder={saved.folk ? 'Key saved' : 'folk API key'}
          disabled={busy}
          onChange={(folk) => setTokens((current) => ({ ...current, folk }))}
        />
        <div className="pop-row">
          <div>
            <p className="set-label">Intercom note</p>
            <p className="help">Note the open conversation when one exists, otherwise note the contact.</p>
          </div>
          <div className="pop-control">
            <button
              type="button"
              role="switch"
              aria-checked={form.logIntercom}
              aria-label="Log meeting notes to Intercom"
              className={form.logIntercom ? 'switch on' : 'switch'}
              disabled={busy}
              onClick={() => patch({ logIntercom: !form.logIntercom })}
            >
              <span />
            </button>
          </div>
        </div>
        <Field
          title="Intercom email"
          help="Optional contact email. Skips when Intercom has no contact with that address."
          value={form.intercomEmail}
          placeholder="ada@example.com"
          disabled={busy}
          onChange={(intercomEmail) => patch({ intercomEmail })}
        />
        <div className="pop-row stack">
          <div>
            <p className="set-label">Intercom region</p>
            <p className="help">Workspace region for api.intercom.io, the EU host, or the AU host.</p>
          </div>
          <div className="pop-control">
            <div className="seg" role="radiogroup" aria-label="Intercom region">
              {(
                [
                  ['us', 'US'],
                  ['eu', 'EU'],
                  ['au', 'AU'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={form.intercomRegion === id}
                  className={form.intercomRegion === id ? 'on' : ''}
                  disabled={busy}
                  onClick={() => patch({ intercomRegion: id })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <TokenRow
          title="Intercom token"
          help={saved.intercom ? 'An Intercom token is already saved.' : 'Access token with contact and conversation write.'}
          value={tokens.intercom}
          placeholder={saved.intercom ? 'Token saved' : 'Intercom access token'}
          disabled={busy}
          onChange={(intercom) => setTokens((current) => ({ ...current, intercom }))}
        />
        <div className="pop-row">
          <div>
            <p className="set-label">Plain thread</p>
            <p className="help">Upsert the customer by email and open a thread with the summary.</p>
          </div>
          <div className="pop-control">
            <button
              type="button"
              role="switch"
              aria-checked={form.logPlain}
              aria-label="Log meeting notes to Plain"
              className={form.logPlain ? 'switch on' : 'switch'}
              disabled={busy}
              onClick={() => patch({ logPlain: !form.logPlain })}
            >
              <span />
            </button>
          </div>
        </div>
        <Field
          title="Plain email"
          help="Customer email. Creates the customer when Plain does not have one yet."
          value={form.plainEmail}
          placeholder="ada@example.com"
          disabled={busy}
          onChange={(plainEmail) => patch({ plainEmail })}
        />
        <TokenRow
          title="Plain API key"
          help={saved.plain ? 'A Plain API key is already saved.' : 'Key with customer and thread create.'}
          value={tokens.plain}
          placeholder={saved.plain ? 'Key saved' : 'plainApiKey_…'}
          disabled={busy}
          onChange={(plain) => setTokens((current) => ({ ...current, plain }))}
        />
        <div className="pop-row">
          <div>
            <p className="set-label">PostHog event</p>
            <p className="help">Capture meeting_ready with the title and summary on the project.</p>
          </div>
          <div className="pop-control">
            <button
              type="button"
              role="switch"
              aria-checked={form.logPosthog}
              aria-label="Send meeting_ready to PostHog"
              className={form.logPosthog ? 'switch on' : 'switch'}
              disabled={busy}
              onClick={() => patch({ logPosthog: !form.logPosthog })}
            >
              <span />
            </button>
          </div>
        </div>
        <Field
          title="PostHog host"
          help="Ingest host. Leave blank for https://us.i.posthog.com. EU is https://eu.i.posthog.com."
          value={form.posthogHost}
          placeholder="https://us.i.posthog.com"
          disabled={busy}
          onChange={(posthogHost) => patch({ posthogHost })}
        />
        <Field
          title="PostHog distinct id"
          help="Optional. Uses the attendee email, then the meeting id."
          value={form.posthogDistinctId}
          placeholder="ada@example.com"
          disabled={busy}
          onChange={(posthogDistinctId) => patch({ posthogDistinctId })}
        />
        <TokenRow
          title="PostHog project key"
          help={saved.posthog ? 'A PostHog project key is already saved.' : 'Project API key, not a personal key.'}
          value={tokens.posthog}
          placeholder={saved.posthog ? 'Key saved' : 'phc_…'}
          disabled={busy}
          onChange={(posthog) => setTokens((current) => ({ ...current, posthog }))}
        />
        <div className="pop-row">
          <div>
            <p className="set-label">Ashby note</p>
            <p className="help">Add a candidate note when the email matches. Skips when it does not.</p>
          </div>
          <div className="pop-control">
            <button
              type="button"
              role="switch"
              aria-checked={form.logAshby}
              aria-label="Log meeting notes to Ashby"
              className={form.logAshby ? 'switch on' : 'switch'}
              disabled={busy}
              onClick={() => patch({ logAshby: !form.logAshby })}
            >
              <span />
            </button>
          </div>
        </div>
        <Field
          title="Ashby email"
          help="Optional candidate email. A match with an application is noted on that candidate."
          value={form.ashbyEmail}
          placeholder="ada@example.com"
          disabled={busy}
          onChange={(ashbyEmail) => patch({ ashbyEmail })}
        />
        <TokenRow
          title="Ashby API key"
          help={saved.ashby ? 'An Ashby API key is already saved.' : 'Key with candidates read and write.'}
          value={tokens.ashby}
          placeholder={saved.ashby ? 'Key saved' : 'Ashby API key'}
          disabled={busy}
          onChange={(ashby) => setTokens((current) => ({ ...current, ashby }))}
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

function SwitchRow({
  title,
  help,
  checked,
  label,
  disabled,
  onClick,
}: {
  title: string
  help: string
  checked: boolean
  label: string
  disabled: boolean
  onClick: () => void
}) {
  return (
    <div className="pop-row">
      <div>
        <p className="set-label">{title}</p>
        <p className="help">{help}</p>
      </div>
      <div className="pop-control">
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={label}
          className={checked ? 'switch on' : 'switch'}
          disabled={disabled}
          onClick={onClick}
        >
          <span />
        </button>
      </div>
    </div>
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
  connectLabel?: string
  onChange: (value: string) => void
  onConnect?: () => void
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
        {onConnect && connectLabel ? (
          <div className="head-actions">
            <button type="button" className="btn small ghost" disabled={disabled} onClick={onConnect}>
              {connectLabel}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  )
}

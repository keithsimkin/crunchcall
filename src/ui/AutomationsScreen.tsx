import { useState } from 'react'
import {
  AUTOMATION_PRESETS,
  readAutomationRules,
  readAutomationRuns,
  runLocalAutomations,
  saveAutomationRules,
  type AutomationConnector,
  type AutomationRunResult,
  type LocalAutomationRule,
} from '../features/automations/local'

const CONNECTORS: { id: AutomationConnector; name: string; hint: string }[] = [
  { id: 'slack', name: 'Slack', hint: 'Paste a Slack incoming-webhook URL.' },
  { id: 'notion', name: 'Notion', hint: 'Connect Notion on your account; pick the destination page there.' },
  { id: 'linear', name: 'Linear', hint: 'Connect Linear on your account.' },
  { id: 'hubspot', name: 'HubSpot', hint: 'Connect HubSpot on your account.' },
  { id: 'webhook', name: 'Webhook', hint: 'Any HTTPS endpoint that accepts a JSON POST.' },
]

function Toggle({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={on ? 'switch on' : 'switch'} onClick={onClick}>
      <span />
    </button>
  )
}

export function AutomationsScreen() {
  const [rules, setRules] = useState<LocalAutomationRule[]>(() => readAutomationRules())
  const [runs, setRuns] = useState<AutomationRunResult[]>(() => readAutomationRuns())
  const [name, setName] = useState('')
  const [connector, setConnector] = useState<AutomationConnector>('slack')
  const [destination, setDestination] = useState('')
  const [keyword, setKeyword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const active = CONNECTORS.find((c) => c.id === connector) ?? CONNECTORS[0]

  function persist(next: LocalAutomationRule[]) {
    setRules(next)
    saveAutomationRules(next)
  }

  function addRule() {
    const label = name.trim() || `Send to ${active.name}`
    persist([
      ...rules,
      {
        id: `auto-${Date.now()}`,
        name: label,
        enabled: true,
        connector,
        destination: destination.trim(),
        keyword: keyword.trim(),
        createdAt: Date.now(),
      },
    ])
    setName('')
    setDestination('')
    setKeyword('')
    setMessage('Automation saved. It runs on this PC when a meeting finishes.')
  }

  function addPreset(preset: (typeof AUTOMATION_PRESETS)[number]) {
    persist([...rules, { ...preset, id: `auto-${Date.now()}-${rules.length}`, createdAt: Date.now() }])
  }

  async function runTest() {
    setBusy(true)
    setMessage(null)
    try {
      const results = await runLocalAutomations({
        id: 'test',
        title: 'Test meeting',
        summary: 'This is a sample summary sent by your annotation automation test.',
        actions: [{ text: 'Follow up on the test meeting', owner: 'You', due: 'Tomorrow' }],
      })
      setRuns(readAutomationRuns())
      const first = results[0]
      setMessage(first ? `${first.ruleName}: ${first.message}` : 'No rules to run yet.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="automations-title">
      <div className="page-head">
        <div>
          <h1 id="automations-title" className="page-title">
            Automations
          </h1>
          <p className="lede">
            When a meeting finishes, send the summary and next steps where your work already lives. Rules run on this
            PC; signed-in accounts also run them in the cloud.
          </p>
        </div>
      </div>

      {rules.length === 0 ? (
        <div className="set-card">
          <h2>Start from a template</h2>
          {AUTOMATION_PRESETS.map((preset) => (
            <div key={preset.name} className="set-row">
              <div>
                <p className="set-label">{preset.name}</p>
                <p className="help">
                  → {preset.connector}
                  {preset.keyword ? ` · only when title/summary mentions “${preset.keyword}”` : ''}
                </p>
              </div>
              <button type="button" className="btn ghost small" onClick={() => addPreset(preset)}>
                Add
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="set-card">
          <h2>Your automations</h2>
          {rules.map((rule) => (
            <div key={rule.id} className="set-row">
              <div>
                <p className="set-label">{rule.name}</p>
                <p className="help">
                  → {rule.connector}
                  {rule.keyword ? ` · mentions “${rule.keyword}”` : ' · every meeting'}
                  {rule.destination ? ` · ${rule.destination}` : ''}
                </p>
              </div>
              <Toggle
                on={rule.enabled}
                label={`Enable ${rule.name}`}
                onClick={() => persist(rules.map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r)))}
              />
              <button
                type="button"
                className="btn ghost small"
                onClick={() => persist(rules.filter((r) => r.id !== rule.id))}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="set-card">
        <h2>New automation</h2>
        <label className="field">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Customer calls to Slack" autoComplete="off" />
        </label>
        <label className="field">
          <span>Send to</span>
          <select value={connector} onChange={(e) => setConnector(e.target.value as AutomationConnector)}>
            {CONNECTORS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <p className="help">{active.hint}</p>
        <label className="field">
          <span>{connector === 'slack' || connector === 'webhook' ? 'Destination URL' : 'Destination note'}</span>
          <input
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            placeholder={connector === 'webhook' ? 'https://hooks.example.com/…' : ''}
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span>Only when title/summary mentions (optional)</span>
          <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="e.g. customer" autoComplete="off" />
        </label>
        <div className="head-actions">
          <button type="button" className="btn primary" onClick={addRule}>
            Add automation
          </button>
          <button type="button" className="btn ghost" disabled={busy || rules.length === 0} onClick={() => void runTest()}>
            {busy ? 'Sending…' : 'Send test'}
          </button>
        </div>
        {message ? <p className="help" role="status">{message}</p> : null}
      </div>

      {runs.length ? (
        <div className="set-card">
          <h2>Recent runs</h2>
          {runs.slice(0, 8).map((run, index) => (
            <div key={`${run.ruleId}-${run.at}-${index}`} className="set-row">
              <div>
                <p className="set-label">{run.ruleName}</p>
                <p className="help">
                  {run.message} · {new Date(run.at).toLocaleString()}
                </p>
              </div>
              <span className={`pill ${run.status === 'ok' ? 'pill-ready' : ''}`}>{run.status}</span>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  )
}

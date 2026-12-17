import { useEffect, useState, type ReactNode } from 'react'
import {
  contentTypeForUpload,
  describeBatch,
  IMPORT_PROVIDERS,
  importFailureMessage,
  parseBatchList,
  parseImportResponse,
  type ImportBatchRow,
  type ImportProviderId,
} from '../features/imports/client'

const HOSTED_MCP_URL = 'https://annotated.click/mcp-hosted/message'

type TokenSource = () => Promise<string | null>

function useCloudImport(getToken: TokenSource) {
  const [provider, setProvider] = useState<ImportProviderId>('fathom')
  const [paste, setPaste] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [fileKey, setFileKey] = useState(0)
  const [batches, setBatches] = useState<ImportBatchRow[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [mcpToken, setMcpToken] = useState('')

  async function refresh(token = '') {
    const access = token || (await getToken())
    if (!access || access === 'preview') return
    const response = await fetch('/api/imports/batches', { headers: { authorization: `Bearer ${access}` } })
    const payload = await response.json().catch(() => null)
    if (!response.ok) return
    setBatches(parseBatchList(payload))
  }

  useEffect(() => {
    void refresh()
  }, [])

  async function submit() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const token = await getToken()
      if (!token || token === 'preview') {
        setError('Sign in to save these meetings to your account.')
        return
      }
      if (!file && !paste.trim()) {
        setError('Choose a JSON or ZIP export, or paste JSON.')
        return
      }
      const headers = new Headers({ authorization: `Bearer ${token}` })
      let body: BodyInit
      if (file) {
        headers.set('content-type', contentTypeForUpload(file.name, ''))
        body = new Uint8Array(await file.arrayBuffer())
      } else {
        headers.set('content-type', contentTypeForUpload('', paste))
        body = paste
      }
      const response = await fetch(`/api/imports/${provider}`, { method: 'POST', headers, body })
      const payload = await response.json().catch(() => null)
      const parsed = parseImportResponse(payload, provider)
      if (!response.ok || !parsed.ok) {
        const reason = parsed.ok ? 'invalid' : parsed.reason
        setError(importFailureMessage(response.status, reason))
        return
      }
      const saved = parsed.meetings.filter((row) => row.source === 'import').length
      setMessage(saved ? `Saved ${saved} ${saved === 1 ? 'meeting' : 'meetings'} with source import.` : 'Staged the export. Sign-in is required to save meetings.')
      setPaste('')
      setFile(null)
      setFileKey((current) => current + 1)
      await refresh(token)
    } finally {
      setBusy(false)
    }
  }

  async function mintMcp() {
    setBusy(true)
    setError('')
    try {
      const token = await getToken()
      if (!token || token === 'preview') {
        setError('Sign in before creating a cloud MCP token.')
        return
      }
      const response = await fetch('/mcp-hosted/session', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
      })
      const payload = await response.json().catch(() => null)
      const issued = payload && typeof payload.token === 'string' ? payload.token : ''
      if (!response.ok || !issued) {
        setError('A cloud MCP token could not be created. Try again in a moment.')
        return
      }
      setMcpToken(issued)
      setMessage('Cloud MCP token ready. Paste it into Claude or ChatGPT as a bearer token.')
    } finally {
      setBusy(false)
    }
  }

  return {
    provider,
    setProvider,
    paste,
    setPaste,
    file,
    fileKey,
    setFile,
    batches,
    busy,
    error,
    message,
    mcpToken,
    submit,
    mintMcp,
  }
}

function BatchList({ batches }: { batches: ImportBatchRow[] }) {
  if (!batches.length) return <p className="import-empty">No imports yet.</p>
  return (
    <ul className="import-batch-list">
      {batches.map((row) => (
        <li key={row.id}>
          <span>
            {row.provider} · {describeBatch(row)}
          </span>
        </li>
      ))}
    </ul>
  )
}

export function SiteImportCard({ getToken }: { getToken: TokenSource }) {
  const state = useCloudImport(getToken)
  return (
    <>
      <section className="site-desk-card" aria-labelledby="import-title">
        <h2 id="import-title">Import meetings</h2>
        <p>Upload a Fathom, Fireflies, Granola, or Read.ai export. JSON, a ZIP of those files, or Granola markdown all work. Signed-in imports are saved as cloud meetings with source import.</p>
        <label htmlFor="import-provider">Notetaker</label>
        <select
          id="import-provider"
          value={state.provider}
          disabled={state.busy}
          onChange={(event) => state.setProvider(event.target.value as ImportProviderId)}
        >
          {IMPORT_PROVIDERS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
        <label htmlFor="import-file">Export file</label>
        <input
          id="import-file"
          key={state.fileKey}
          className="site-import-file"
          type="file"
          accept=".json,.zip,.md,.markdown,.txt,application/json,application/zip,text/plain"
          disabled={state.busy}
          onChange={(event) => state.setFile(event.target.files?.[0] ?? null)}
        />
        <label htmlFor="import-paste">Or paste JSON</label>
        <textarea
          id="import-paste"
          className="site-import-paste"
          value={state.paste}
          disabled={state.busy}
          placeholder='{"title":"Q4 pricing sync"}'
          onChange={(event) => state.setPaste(event.target.value)}
        />
        <div className="site-desk-actions">
          <button type="button" className="is-primary" disabled={state.busy} onClick={() => void state.submit()}>
            {state.busy ? 'Importing…' : 'Import'}
          </button>
        </div>
        <BatchList batches={state.batches} />
        {state.message ? <p className="site-desk-note">{state.message}</p> : null}
        {state.error ? <p className="site-desk-note">{state.error}</p> : null}
      </section>
      <section className="site-desk-card" aria-labelledby="hosted-mcp-title">
        <h2 id="hosted-mcp-title">Claude and ChatGPT</h2>
        <p>
          Cloud meetings, including imports, are readable at <code>{HOSTED_MCP_URL}</code>. Create a signed token here, or
          send the client through <code>/mcp-hosted/oauth/authorize</code>. Notes on this PC still use the local stdio
          server.
        </p>
        <div className="site-desk-actions">
          <button type="button" className="is-primary" disabled={state.busy} onClick={() => void state.mintMcp()}>
            Create cloud MCP token
          </button>
        </div>
        {state.mcpToken ? <textarea className="site-key" readOnly value={state.mcpToken} /> : null}
      </section>
    </>
  )
}

export function DeskImportSection({ getToken }: { getToken: TokenSource }) {
  const state = useCloudImport(getToken)
  return (
    <>
      <DeskSection label="Import">
        <DeskRow title="Notetaker" help="Fathom, Fireflies, Granola, or Read.ai. JSON, ZIP, or markdown notes.">
          <select className="name-field" value={state.provider} disabled={state.busy} onChange={(event) => state.setProvider(event.target.value as ImportProviderId)}>
            {IMPORT_PROVIDERS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </DeskRow>
        <DeskRow title="File" help="Export ZIP or JSON from the other notetaker." stack>
          <input
            key={state.fileKey}
            className="name-field"
            type="file"
            accept=".json,.zip,.md,.markdown,.txt,application/json,application/zip,text/plain"
            disabled={state.busy}
            onChange={(event) => state.setFile(event.target.files?.[0] ?? null)}
          />
        </DeskRow>
        <DeskRow title="Paste JSON" help="Used when no file is selected." stack>
          <textarea className="name-field" rows={4} value={state.paste} disabled={state.busy} onChange={(event) => state.setPaste(event.target.value)} />
        </DeskRow>
        <DeskRow title="Upload" help="Saves cloud meetings with source import.">
          <button type="button" className="btn small primary" disabled={state.busy} onClick={() => void state.submit()}>
            {state.busy ? 'Importing…' : 'Import'}
          </button>
        </DeskRow>
        <BatchList batches={state.batches} />
      </DeskSection>
      <DeskSection label="Hosted MCP">
        <DeskRow title="Cloud server" help="Claude and ChatGPT can read cloud meetings. The local stdio server is unchanged.">
          <span className="pop-value">annotated.click/mcp-hosted</span>
        </DeskRow>
        <DeskRow title="Signed token" help="Bearer token for the hosted MCP server. It expires in eight hours.">
          <button type="button" className="btn small ghost" disabled={state.busy} onClick={() => void state.mintMcp()}>
            Create token
          </button>
        </DeskRow>
        {state.mcpToken ? <textarea className="name-field" readOnly rows={3} value={state.mcpToken} /> : null}
      </DeskSection>
      {state.message ? <p className="pop-note">{state.message}</p> : null}
      {state.error ? <p className="pop-alert">{state.error}</p> : null}
    </>
  )
}

function DeskSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="set-section">
      <div className="set-section-head">
        <p className="pop-group-label">{label}</p>
      </div>
      <div className="pop-group">{children}</div>
    </section>
  )
}

function DeskRow({ title, help, stack, children }: { title: string; help: string; stack?: boolean; children: ReactNode }) {
  return (
    <div className={stack ? 'pop-row stack' : 'pop-row'}>
      <div>
        <p className="set-label">{title}</p>
        <p className="help">{help}</p>
      </div>
      <div className="pop-control">{children}</div>
    </div>
  )
}

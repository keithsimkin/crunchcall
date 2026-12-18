import { useEffect, useMemo, useState } from 'react'
import { whenOf } from '../features/desk/present'
import {
  deleteCloudMeeting,
  getCloudMeeting,
  listCloudMeetings,
  type CloudMeetingDetail,
  type CloudMeetingSummary,
} from '../features/sync/api'
import { desktopAccessToken, desktopSiteAuthAvailable, readSiteAuthStatus } from './desktopSiteAuth'
import type { MeetingStatus } from '../features/meetings/types'
import { statusLabel } from './fixtures'
import { SearchIcon } from './icons'

type CloudLibraryProps = {
  onOpenSettings: () => void
  onRemoveLocal: (id: string) => Promise<void> | void
}

function cloudStatus(status: string): MeetingStatus {
  if (status === 'live' || status === 'processing' || status === 'ready' || status === 'draft') return status
  return 'ready'
}

function whenLabel(iso: string) {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return 'Cloud'
  return whenOf(ms).when
}

export function CloudLibrary({ onOpenSettings, onRemoveLocal }: CloudLibraryProps) {
  const desktop = desktopSiteAuthAvailable()
  const [signedIn, setSignedIn] = useState<boolean | null>(desktop ? null : false)
  const [meetings, setMeetings] = useState<CloudMeetingSummary[]>([])
  const [detail, setDetail] = useState<CloudMeetingDetail | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  async function reload() {
    const session = await desktopAccessToken()
    setSignedIn(Boolean(session))
    if (!session) {
      setMeetings([])
      return
    }
    setLoading(true)
    setError('')
    const result = await listCloudMeetings(session.access_token)
    setLoading(false)
    if (!result.ok) {
      setError(result.message)
      setMeetings([])
      return
    }
    setMeetings(result.meetings)
  }

  useEffect(() => {
    if (!desktop) return
    let live = true
    void readSiteAuthStatus().then((status) => {
      if (!live) return
      setSignedIn(Boolean(status?.signedIn))
      if (status?.signedIn) void reload()
    })
    return () => {
      live = false
    }
  }, [desktop])

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return meetings
    return meetings.filter((meeting) =>
      [meeting.title, meeting.preview, meeting.people.join(' '), meeting.topics.join(' ')].join(' ').toLowerCase().includes(needle),
    )
  }, [meetings, query])

  async function openMeeting(id: string) {
    const session = await desktopAccessToken()
    if (!session) {
      setSignedIn(false)
      return
    }
    setBusy(true)
    setError('')
    const result = await getCloudMeeting(session.access_token, id)
    setBusy(false)
    if (!result.ok) {
      setError(result.message)
      return
    }
    setDetail(result.detail)
  }

  async function removeCloud(meeting: CloudMeetingSummary) {
    setBusy(true)
    setError('')
    try {
      if (meeting.client_id) {
        await onRemoveLocal(meeting.client_id)
      } else {
        const session = await desktopAccessToken()
        if (!session) {
          setSignedIn(false)
          return
        }
        const result = await deleteCloudMeeting(session.access_token, { meetingId: meeting.id })
        if (!result.ok) {
          setError(result.message)
          return
        }
      }
      setDetail(null)
      await reload()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not delete that meeting.')
    } finally {
      setBusy(false)
    }
  }

  if (!desktop) {
    return <p className="empty">Open the Windows app to sign in and see cloud meetings.</p>
  }

  if (signedIn === null) {
    return <p className="empty">Checking your account…</p>
  }

  if (signedIn === false) {
    return (
      <div className="state-card">
        <h2>Sign in to see cloud meetings</h2>
        <p>Use the same email as annotated.click. Finished meetings stay on this PC until you save them to the cloud.</p>
        <button type="button" className="btn primary" onClick={onOpenSettings}>
          Open Cloud settings
        </button>
      </div>
    )
  }

  if (detail) {
    const notes = detail.notes
    return (
      <section aria-labelledby="cloud-note-title">
        <div className="page-head">
          <div>
            <h1 id="cloud-note-title" className="page-title">
              {detail.meeting.title}
            </h1>
            <p className="lede">
              {whenLabel(detail.meeting.updated_at)}
              <span aria-hidden="true"> · </span>
              Cloud
            </p>
          </div>
          <div className="head-actions">
            <button type="button" className="btn ghost" onClick={() => setDetail(null)}>
              Cloud library
            </button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void removeCloud(detail.meeting)}>
              Delete everywhere
            </button>
          </div>
        </div>
        {error ? <p className="pop-alert">{error}</p> : null}
        {notes ? (
          <div className="notes-layout">
            <div className="panel notes-body">
              <div className="block">
                <h2>Summary</h2>
                <p className="summary">{notes.summary || 'No summary yet.'}</p>
              </div>
              {notes.takeaways.length ? (
                <div className="block">
                  <h2>Takeaways</h2>
                  <ul className="takeaways">
                    {notes.takeaways.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {detail.actionItems.length ? (
                <div className="block">
                  <h2>Next steps</h2>
                  <ul className="actions">
                    {detail.actionItems.map((action) => (
                      <li key={action.id} className="action">
                        <div>
                          <p className="action-text">{action.text}</p>
                          <p className="action-meta">
                            {action.owner ?? 'Unassigned'}
                            <span aria-hidden="true"> · </span>
                            {action.due ?? 'No date'}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {notes.markdown ? (
                <details className="md-preview">
                  <summary>Markdown</summary>
                  <pre>{notes.markdown}</pre>
                </details>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="empty">No cloud note for this meeting yet.</p>
        )}
        {detail.utterances.length ? (
          <section className="day-block">
            <h3>Transcript</h3>
            <ul className="history">
              {detail.utterances.map((line) => (
                <li key={line.id || `${line.seq}-${line.text}`}>
                  <time>{line.at_label || String(line.seq + 1)}</time>
                  <div className="hist">
                    <strong>{line.speaker || (line.you ? 'You' : 'Speaker')}</strong>
                    <span>{line.text}</span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </section>
    )
  }

  return (
    <section aria-labelledby="cloud-library-title">
      <div className="history-head">
        <h2 id="cloud-library-title">Cloud</h2>
        <div className="history-tools">
          <button type="button" className="btn small ghost" disabled={loading || busy} onClick={() => void reload()}>
            Refresh
          </button>
          <label className="search">
            <SearchIcon />
            <span className="sr">Search cloud meetings</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search…" autoComplete="off" />
          </label>
        </div>
      </div>
      {error ? <p className="pop-alert">{error}</p> : null}
      {loading && meetings.length === 0 ? <p className="empty">Loading cloud meetings…</p> : null}
      {!loading && visible.length === 0 ? (
        <p className="empty">{query ? 'No cloud meetings match that.' : 'No cloud meetings yet. Finish one on this PC with Save to cloud on, or upload the last meeting from Settings.'}</p>
      ) : (
        <ul className="history">
          {visible.map((meeting) => (
            <li key={meeting.id}>
              <time>{whenLabel(meeting.updated_at).replace(/^Today · /, '')}</time>
              <button type="button" className="hist" onClick={() => void openMeeting(meeting.id)}>
                <strong>{meeting.title}</strong>
                <span>{meeting.preview || 'Open the note'}</span>
                <span className="hist-meta">{meeting.people.join(', ') || 'No one named'}</span>
              </button>
              <span className={`pill pill-${cloudStatus(meeting.status)}`}>{statusLabel(cloudStatus(meeting.status))}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

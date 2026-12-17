import { useEffect, useState } from 'react'
import { meetingIdFromPath } from './licenseGate'
import { SiteShell } from './SiteShell'
import { accountRequest, clearSession, readSession, type AuthSession } from './siteAuth'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

type MeetingBundle = {
  meeting: {
    title?: string
    status?: string
    people?: string[]
    topics?: string[]
  }
  notes: { summary?: string; takeaways?: unknown; markdown?: string } | null
  utterances: { id?: string; speaker?: string; at_label?: string; text?: string }[]
  actionItems: { id?: string; text?: string; owner?: string | null; due?: string | null }[]
}

function asLines(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
}

export function MeetingPage() {
  const meetingId = meetingIdFromPath(window.location.pathname)
  const [session, setSession] = useState<AuthSession | null>(() => readSession())
  const [bundle, setBundle] = useState<MeetingBundle | null>(null)
  const [error, setError] = useState('')
  const [loadedFor, setLoadedFor] = useState('')
  const loadKey = session && meetingId && UUID_RE.test(meetingId) ? `${meetingId}:${session.access_token}` : ''
  const loading = Boolean(loadKey) && loadedFor !== loadKey

  useEffect(() => {
    if (!session || !meetingId || !UUID_RE.test(meetingId)) return
    const key = `${meetingId}:${session.access_token}`
    let cancelled = false
    void accountRequest(`/api/meetings/${meetingId}`, session).then(({ response, payload }) => {
      if (cancelled) return
      if (response.status === 401) {
        clearSession()
        setSession(null)
        setError('That sign-in expired. Sign in again, then reopen this meeting.')
        setLoadedFor(key)
        return
      }
      if (response.status === 403) {
        setError('This meeting is in a workspace you are not a member of.')
        setLoadedFor(key)
        return
      }
      if (response.status === 404 || !payload || payload.ok !== true) {
        setError('That meeting is not in your cloud library.')
        setLoadedFor(key)
        return
      }
      const row = payload as MeetingBundle & { ok?: boolean }
      setError('')
      setBundle({
        meeting: row.meeting || {},
        notes: row.notes || null,
        utterances: Array.isArray(row.utterances) ? row.utterances : [],
        actionItems: Array.isArray(row.actionItems) ? row.actionItems : [],
      })
      setLoadedFor(key)
    }).catch(() => {
      if (cancelled) return
      setError('Could not reach annotated.click. Check your connection and try again.')
      setLoadedFor(key)
    })
    return () => {
      cancelled = true
    }
  }, [session, meetingId])

  function signOut() {
    clearSession()
    setSession(null)
    setBundle(null)
  }

  const title = bundle?.meeting.title?.trim() || 'Meeting'
  const takeaways = asLines(bundle?.notes?.takeaways)
  const people = Array.isArray(bundle?.meeting.people) ? bundle.meeting.people : []

  return (
    <SiteShell tone="desk" onSignOut={session ? signOut : undefined}>
      <div className="site-meeting">
        {!meetingId ? (
          <header className="site-desk-head">
            <h1>Cloud meetings</h1>
            <p>Open a meeting from its link. Signed-in members of the workspace can read the notes.</p>
          </header>
        ) : !UUID_RE.test(meetingId) ? (
          <header className="site-desk-head">
            <h1>Meeting link</h1>
            <p>That address is not a cloud meeting id.</p>
          </header>
        ) : !session ? (
          <header className="site-desk-head">
            <h1>Sign in to read this meeting</h1>
            <p>Notes stay in your workspace. Sign in with the same email you use in the desktop app, then come back to this link.</p>
            <div className="site-desk-actions">
              <a className="is-primary" href="/account">
                Sign in
              </a>
            </div>
            {error ? <p className="site-desk-note">{error}</p> : null}
          </header>
        ) : loading ? (
          <header className="site-desk-head">
            <h1>Opening meeting…</h1>
          </header>
        ) : error ? (
          <header className="site-desk-head">
            <h1>Meeting</h1>
            <p>{error}</p>
          </header>
        ) : (
          <>
            <header className="site-desk-head">
              <h1>{title}</h1>
              <p>{people.length ? people.join(', ') : 'No people listed'}</p>
            </header>
            <section className="site-desk-card">
              <h2>Summary</h2>
              <p>{bundle?.notes?.summary?.trim() || 'No summary yet.'}</p>
            </section>
            <section className="site-desk-card">
              <h2>Takeaways</h2>
              {takeaways.length ? (
                <ul className="site-meeting-list">
                  {takeaways.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p>None yet.</p>
              )}
            </section>
            <section className="site-desk-card">
              <h2>Next steps</h2>
              {bundle && bundle.actionItems.length ? (
                <ul className="site-meeting-list">
                  {bundle.actionItems.map((item, index) => (
                    <li key={item.id || `${item.text}-${index}`}>
                      {item.text}
                      {item.owner ? ` — ${item.owner}` : ''}
                      {item.due ? ` — ${item.due}` : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>None yet.</p>
              )}
            </section>
            <section className="site-desk-card">
              <h2>Transcript</h2>
              {bundle && bundle.utterances.length ? (
                <ol className="site-meeting-transcript">
                  {bundle.utterances.map((line, index) => (
                    <li key={line.id || index}>
                      {line.at_label ? <time>{line.at_label}</time> : null}
                      <p>
                        <strong>{line.speaker || 'Speaker'}</strong> {line.text}
                      </p>
                    </li>
                  ))}
                </ol>
              ) : (
                <p>No transcript stored.</p>
              )}
            </section>
          </>
        )}
      </div>
    </SiteShell>
  )
}

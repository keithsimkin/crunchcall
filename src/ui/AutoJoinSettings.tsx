import { useEffect, useState } from 'react'
import { autoJoinAction } from '../features/calendar/autoJoin'
import type { CalendarAutoJoinStatus } from '../desktop'
import { useCalendarSignIn } from './useCalendar'

export function AutoJoinSettings() {
  const desktop = typeof window !== 'undefined' && Boolean(window.crunchcall?.enableCalendarAutoJoin)
  const { signIn } = useCalendarSignIn()
  const [status, setStatus] = useState<CalendarAutoJoinStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!desktop) return
    let live = true
    void window.crunchcall?.calendarAutoJoinStatus?.().then((next) => {
      if (live && next) setStatus(next)
    })
    return () => {
      live = false
    }
  }, [desktop, signIn?.connected.google])

  const googleConnected = Boolean(signIn?.connected.google)
  const registered = Boolean(status?.connected)
  const action = autoJoinAction({ desktop, googleConnected, registered })
  const account = status?.accountEmail || signIn?.connected.google

  async function enable() {
    const api = window.crunchcall
    if (!api?.connectCalendar || !api.enableCalendarAutoJoin) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (!googleConnected) {
        const connected = await api.connectCalendar('google')
        if (!connected.ok) {
          if (!connected.cancelled) setError(connected.error)
          return
        }
      }
      const result = await api.enableCalendarAutoJoin()
      if (!result.ok) {
        setError(result.error)
        return
      }
      setMessage(`Auto-join is on for ${result.accountEmail}.`)
      const next = await api.calendarAutoJoinStatus?.()
      if (next) setStatus(next)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="set-section">
      <div className="set-section-head">
        <p className="pop-group-label">Calendar auto-join</p>
      </div>
      <div className="pop-group">
        <div className="pop-row">
          <div>
            <p className="set-label">{registered && account ? account : 'Google Calendar'}</p>
            <p className="help">{action.detail}</p>
          </div>
          <div className="pop-control">
            {desktop && !registered ? (
              <button type="button" className="btn small primary" disabled={busy} onClick={() => void enable()}>
                {busy ? 'Waiting…' : action.label}
              </button>
            ) : (
              <span className="pop-value">{registered ? 'Auto-join on' : action.label}</span>
            )}
          </div>
        </div>
      </div>
      {message ? <p className="pop-note">{message}</p> : null}
      {error ? <p className="pop-alert">{error}</p> : null}
    </section>
  )
}

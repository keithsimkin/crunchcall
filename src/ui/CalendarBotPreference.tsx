import { useEffect, useState } from 'react'
import { AUTO_JOIN_CHOICES, googleEventIdFromUid, type AutoJoinChoice } from '../features/calendar/autoJoin'

const cache = new Map<string, AutoJoinChoice>()
let loading: Promise<void> | null = null

function loadPreferences() {
  if (loading) return loading
  const read = window.crunchcall?.calendarBotPreferences
  if (!read) {
    loading = Promise.resolve()
    return loading
  }
  loading = read()
    .then((result) => {
      if (!result?.ok) return
      for (const [eventId, preference] of Object.entries(result.preferences)) {
        if (preference === 'bot' || preference === 'desktop' || preference === 'skip') cache.set(eventId, preference)
      }
    })
    .catch(() => undefined)
  return loading
}

export function CalendarBotPreference({ uid }: { uid: string }) {
  const eventId = googleEventIdFromUid(uid)
  const api = typeof window !== 'undefined' ? window.crunchcall : undefined
  const [choice, setChoice] = useState<AutoJoinChoice>(cache.get(eventId) || 'policy')
  const [ready, setReady] = useState(cache.has(eventId) || !api?.setCalendarBotPreference)

  useEffect(() => {
    if (!eventId || !api?.setCalendarBotPreference) return
    let live = true
    void loadPreferences().then(() => {
      if (!live) return
      setChoice(cache.get(eventId) || 'policy')
      setReady(true)
    })
    return () => {
      live = false
    }
  }, [api, eventId])

  if (!eventId || !api?.setCalendarBotPreference) return null

  async function onChange(next: AutoJoinChoice) {
    const previous = choice
    setChoice(next)
    if (next === 'policy') cache.delete(eventId)
    else cache.set(eventId, next)
    const result = await api?.setCalendarBotPreference?.(eventId, next)
    if (!result?.ok) {
      setChoice(previous)
      if (previous === 'policy') cache.delete(eventId)
      else cache.set(eventId, previous)
    }
  }

  return (
    <select
      className="input-select cal-join-select"
      aria-label="Who joins this meeting"
      value={choice}
      disabled={!ready}
      onChange={(event) => void onChange(event.target.value as AutoJoinChoice)}
    >
      {AUTO_JOIN_CHOICES.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  )
}

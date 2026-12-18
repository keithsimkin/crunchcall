export const EVENT_PREFERENCES = ['bot', 'desktop', 'skip']

export function normalizeEventPreference(value) {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (!text || text === 'policy') return ''
  if (text === 'bot' || text === 'desktop' || text === 'skip') return text
  return null
}

export function preferenceDecision(event, preference) {
  if (preference === 'skip') return { ok: false, reason: 'preference_skip' }
  if (preference === 'desktop') return { ok: false, reason: 'preference_desktop' }
  if (preference === 'bot') {
    const url = event.meetingUrl || ''
    if (!url) return { ok: false, reason: 'no_meeting_url' }
    return { ok: true, meetingUrl: url }
  }
  return null
}

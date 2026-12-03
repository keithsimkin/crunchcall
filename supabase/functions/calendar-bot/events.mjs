const MEETING_URL =
  /https?:\/\/(?:[\w-]+\.)?(?:meet\.google\.com\/[\w-]+|zoom\.us\/j\/\d+|zoom\.com\/j\/\d+|teams\.microsoft\.com\/l\/meetup-join\/[^\s]+|teams\.live\.com\/meet\/[^\s]+|webex\.com\/[^\s]+)/gi

export function extractMeetingUrl(event) {
  const blob = [
    event && event.hangoutLink,
    event && event.location,
    event && event.description,
    event && event.conferenceUrl,
  ]
    .filter(Boolean)
    .join(' ')
  const match = blob.match(MEETING_URL)
  return match ? match[0] : ''
}

export function normalizeEvent(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = typeof raw.id === 'string' ? raw.id : typeof raw.uid === 'string' ? raw.uid : ''
  const title = typeof raw.title === 'string' ? raw.title : typeof raw.summary === 'string' ? raw.summary : ''
  if (!id || !title) return null
  const start = toEpoch(raw.start)
  const end = toEpoch(raw.end)
  if (start == null || end == null || end <= start) return null
  const attendees = Array.isArray(raw.attendees) ? raw.attendees.filter((row) => row && typeof row === 'object') : []
  return {
    id,
    title: title.trim(),
    start,
    end,
    location: typeof raw.location === 'string' ? raw.location : '',
    hangoutLink: typeof raw.hangoutLink === 'string' ? raw.hangoutLink : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    conferenceUrl: typeof raw.conferenceUrl === 'string' ? raw.conferenceUrl : '',
    attendees,
    organizer: raw.organizer && typeof raw.organizer === 'object' ? raw.organizer : null,
    external:
      raw.external === true ||
      (typeof raw.externalAttendees === 'boolean' ? raw.externalAttendees : hasExternalAttendees(attendees, raw.organizer)),
    meetingUrl: extractMeetingUrl(raw),
  }
}

function toEpoch(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.floor(value)
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value)
    return Number.isFinite(ms) ? ms : null
  }
  if (value && typeof value === 'object') {
    if (typeof value.dateTime === 'string') return toEpoch(value.dateTime)
    if (typeof value.date === 'string') return toEpoch(value.date)
  }
  return null
}

function emailDomain(email) {
  const match = /^[^@\s]+@([^@\s]+)$/.exec(String(email || '').trim().toLowerCase())
  return match ? match[1] : ''
}

export function hasExternalAttendees(attendees, organizer) {
  const host = emailDomain(organizer && organizer.email)
  if (!host) return attendees.some((row) => row && row.self !== true)
  return attendees.some((row) => {
    if (!row || row.self === true || row.resource === true) return false
    const domain = emailDomain(row.email)
    return domain && domain !== host
  })
}

export function upcomingEvents(events, nowMs, windowMs = 48 * 60 * 60 * 1000) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  const horizon = now + windowMs
  return events
    .filter((event) => event.start >= now - 5 * 60 * 1000 && event.start <= horizon)
    .sort((left, right) => left.start - right.start)
}
const DEFAULT_MEETINGS = [
  {
    id: 'hosted-demo-1',
    title: 'Hosted MCP demo — pricing sync',
    status: 'ready',
    people: ['Maya', 'Alex'],
    topics: ['pricing', 'annual billing'],
    source: 'import:fathom',
    summary: 'Aligned on tier changes for teams under 25 seats.',
    utterances: [
      { at: '00:00:12', speaker: 'Maya', text: "Let's confirm the list price for the starter tier." },
      { at: '00:00:48', speaker: 'Alex', text: 'We can keep annual billing at the current number.' },
    ],
  },
  {
    id: 'hosted-demo-2',
    title: 'Hosted MCP demo — security review',
    status: 'ready',
    people: ['Sam', 'Jordan'],
    topics: ['SOC2', 'vendor'],
    source: 'import:fireflies',
    summary: 'SOC2 artifacts still pending from the vendor.',
    utterances: [
      { at: '00:00:15', speaker: 'Sam', text: 'Do we have the latest penetration test report?' },
      { at: '00:00:45', speaker: 'Jordan', text: 'Legal asked for redlines before we share it.' },
    ],
  },
]

export function demoMeetings(env) {
  const raw = env && env.MCP_HOSTED_DEMO_MEETINGS
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length) return parsed
    } catch {
      /* fall through */
    }
  }
  return DEFAULT_MEETINGS
}

export function findMeeting(meetings, meetingId) {
  const needle = String(meetingId || '')
    .trim()
    .toLowerCase()
  if (!needle) return null
  return (
    meetings.find((row) => row.id.toLowerCase() === needle) ??
    meetings.find((row) => row.title.toLowerCase().includes(needle)) ??
    meetings.find((row) => row.id.toLowerCase().includes(needle)) ??
    null
  )
}

export function searchMeetings(meetings, query, limit = 10) {
  const terms = String(query || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (!terms.length) return meetings.slice(0, limit)
  const scored = meetings
    .map((meeting) => {
      const hay = [
        meeting.title,
        meeting.summary,
        ...(meeting.topics || []),
        ...(meeting.people || []),
        ...(meeting.utterances || []).map((line) => line.text),
      ]
        .join(' ')
        .toLowerCase()
      const score = terms.reduce((sum, term) => (hay.includes(term) ? sum + 1 : sum), 0)
      return { meeting, score }
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score)
  return scored.slice(0, limit).map((row) => row.meeting)
}
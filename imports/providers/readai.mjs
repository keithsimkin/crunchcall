import { normalizeMeetingImport } from '../normalize.mjs'

/**
 * Minimal Read.ai export: `meetingId`, `name`, `startTime`, `segments[]`, `summary`.
 * @param {unknown} raw
 */
export function parseReadAiExport(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid_payload')
  const meeting = data.meeting && typeof data.meeting === 'object' ? data.meeting : data
  const segments = segmentsOf(meeting, data)

  return normalizeMeetingImport({
    provider: 'readai',
    externalId: String(meeting.meetingId ?? meeting.sessionId ?? meeting.id ?? data.meetingId ?? data.sessionId ?? ''),
    title: typeof meeting.name === 'string' ? meeting.name : typeof meeting.title === 'string' ? meeting.title : 'Read.ai meeting',
    startedAt: typeof meeting.startTime === 'string' ? meeting.startTime : typeof meeting.startedAt === 'string' ? meeting.startedAt : null,
    endedAt: typeof meeting.endTime === 'string' ? meeting.endTime : null,
    participants: Array.isArray(meeting.participants)
      ? meeting.participants.map((person) => (typeof person === 'string' ? person : person && person.name)).filter(Boolean)
      : collectSpeakers(segments),
    sourceUrl: typeof meeting.reportUrl === 'string' ? meeting.reportUrl : null,
    utterances: segments.map((line, index) => ({
      id: `r${index + 1}`,
      speaker: line && typeof line.speaker === 'string' ? line.speaker : line && typeof line.participantName === 'string' ? line.participantName : 'Unknown',
      text: line && typeof line.text === 'string' ? line.text : line && typeof line.words === 'string' ? line.words : '',
      startMs: typeof line?.startMs === 'number' ? line.startMs : typeof line?.start === 'number' ? Math.round(line.start * 1000) : null,
      endMs: typeof line?.endMs === 'number' ? line.endMs : typeof line?.end === 'number' ? Math.round(line.end * 1000) : null,
    })),
    notes: {
      summary: typeof meeting.summary === 'string' ? meeting.summary : typeof data.summary === 'string' ? data.summary : null,
      takeaways: Array.isArray(meeting.keyPoints) ? meeting.keyPoints.filter((item) => typeof item === 'string') : [],
      actionItems: Array.isArray(meeting.actionItems)
        ? meeting.actionItems.map((item) => ({
            text: typeof item === 'string' ? item : item && typeof item.text === 'string' ? item.text : '',
            owner: item && typeof item.owner === 'string' ? item.owner : null,
          }))
        : [],
      rawMarkdown: typeof meeting.notes === 'string' ? meeting.notes : null,
    },
  })
}

/**
 * @param {Record<string, unknown>} meeting
 * @param {Record<string, unknown>} data
 */
function segmentsOf(meeting, data) {
  if (Array.isArray(meeting.segments)) return meeting.segments
  if (Array.isArray(meeting.turns)) return meeting.turns
  if (meeting.transcript && typeof meeting.transcript === 'object' && !Array.isArray(meeting.transcript)) {
    const turns = /** @type {{ turns?: unknown }} */ (meeting.transcript).turns
    if (Array.isArray(turns)) return turns
  }
  if (Array.isArray(meeting.transcript)) return meeting.transcript
  if (Array.isArray(data.segments)) return data.segments
  return []
}

/** @param {unknown[]} rows */
function collectSpeakers(rows) {
  const names = new Set()
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const speaker =
      typeof row.speaker === 'string' ? row.speaker : typeof row.participantName === 'string' ? row.participantName : ''
    if (speaker.trim()) names.add(speaker.trim())
  }
  return [...names]
}
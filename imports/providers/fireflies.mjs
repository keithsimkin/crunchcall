import { normalizeMeetingImport } from '../normalize.mjs'

/**
 * Minimal Fireflies export: `id`, `title`, `date`, `sentences[]` with `speaker_name`, `text`, `start_time`.
 * @param {unknown} raw
 */
export function parseFirefliesExport(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid_payload')
  const sentences = Array.isArray(data.sentences) ? data.sentences : Array.isArray(data.transcript) ? data.transcript : []

  return normalizeMeetingImport({
    provider: 'fireflies',
    externalId: String(data.id ?? data.meeting_id ?? data.transcript_id ?? ''),
    title: typeof data.title === 'string' ? data.title : 'Fireflies meeting',
    startedAt:
      typeof data.date === 'string'
        ? data.date
        : typeof data.dateString === 'string'
          ? data.dateString
          : typeof data.startTime === 'string'
            ? data.startTime
            : null,
    endedAt: typeof data.endTime === 'string' ? data.endTime : null,
    participants: [...new Set([...namedPeople(data.participants || data.meeting_attendees || data.speakers), ...collectSpeakers(sentences)])],
    sourceUrl: typeof data.meeting_link === 'string' ? data.meeting_link : null,
    utterances: sentences.map((line, index) => ({
      id: `ff${index + 1}`,
      speaker: line && typeof line.speaker_name === 'string' ? line.speaker_name : line && typeof line.speaker === 'string' ? line.speaker : 'Unknown',
      text: line && typeof line.text === 'string' ? line.text : line && typeof line.raw_text === 'string' ? line.raw_text : '',
      startMs: typeof line?.start_time === 'number' ? Math.round(line.start_time * 1000) : null,
      endMs: typeof line?.end_time === 'number' ? Math.round(line.end_time * 1000) : null,
    })),
    notes: {
      summary: typeof data.summary === 'string' ? data.summary : typeof data.short_summary === 'string' ? data.short_summary : null,
      takeaways: Array.isArray(data.outline) ? data.outline.filter((item) => typeof item === 'string') : [],
      actionItems: Array.isArray(data.action_items)
        ? data.action_items.map((item) => ({
            text: typeof item === 'string' ? item : item && typeof item.text === 'string' ? item.text : '',
            owner: item && typeof item.assignee === 'string' ? item.assignee : null,
          }))
        : [],
      rawMarkdown: typeof data.notes === 'string' ? data.notes : null,
    },
  })
}

/** @param {unknown} list */
function namedPeople(list) {
  if (!Array.isArray(list)) return []
  return list
    .map((person) => {
      if (typeof person === 'string') return person.trim()
      if (!person || typeof person !== 'object') return ''
      if (typeof person.name === 'string' && person.name.trim()) return person.name.trim()
      if (typeof person.displayName === 'string' && person.displayName.trim()) return person.displayName.trim()
      if (typeof person.email === 'string' && person.email.trim()) return person.email.trim()
      return ''
    })
    .filter(Boolean)
}

/** @param {unknown[]} rows */
function collectSpeakers(rows) {
  const names = new Set()
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const speaker = typeof row.speaker_name === 'string' ? row.speaker_name : typeof row.speaker === 'string' ? row.speaker : ''
    if (speaker.trim()) names.add(speaker.trim())
  }
  return [...names]
}
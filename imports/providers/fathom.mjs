import { normalizeMeetingImport } from '../normalize.mjs'

/**
 * Minimal Fathom export: `recording_id`, `title`, `created_at`, `share_url`, `transcript[]`.
 * @param {unknown} raw
 */
export function parseFathomExport(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid_payload')
  const transcript = Array.isArray(data.transcript) ? data.transcript : []
  const invited = namedPeople(data.calendar_invitees)

  return normalizeMeetingImport({
    provider: 'fathom',
    externalId: String(data.recording_id ?? data.id ?? ''),
    title: typeof data.title === 'string' ? data.title : 'Fathom recording',
    startedAt: typeof data.created_at === 'string' ? data.created_at : typeof data.recorded_at === 'string' ? data.recorded_at : null,
    endedAt: typeof data.ended_at === 'string' ? data.ended_at : null,
    participants: [...new Set([...invited, ...transcript.map(speakerName).filter((name) => name !== 'Unknown')])],
    sourceUrl: typeof data.share_url === 'string' ? data.share_url : typeof data.url === 'string' ? data.url : null,
    utterances: transcript.map((line, index) => ({
      id: `f${index + 1}`,
      speaker: speakerName(line),
      text: line && typeof line.text === 'string' ? line.text : '',
      startMs: secondsToMs(line && (line.timestamp ?? line.start_time)),
      endMs: null,
    })),
    notes: {
      summary: typeof data.summary === 'string' ? data.summary : typeof data.default_summary?.markdown === 'string' ? data.default_summary.markdown : null,
      takeaways: Array.isArray(data.highlights) ? data.highlights.filter((item) => typeof item === 'string') : [],
      actionItems: actionItems(data.action_items),
      rawMarkdown: null,
    },
  })
}

/** @param {unknown} line */
function speakerName(line) {
  if (!line || typeof line !== 'object') return 'Unknown'
  if (typeof line.speaker_name === 'string' && line.speaker_name.trim()) return line.speaker_name.trim()
  if (typeof line.speaker === 'string' && line.speaker.trim()) return line.speaker.trim()
  if (line.speaker && typeof line.speaker === 'object' && typeof line.speaker.display_name === 'string' && line.speaker.display_name.trim()) {
    return line.speaker.display_name.trim()
  }
  return 'Unknown'
}

/** @param {unknown} list */
function namedPeople(list) {
  if (!Array.isArray(list)) return []
  return list
    .map((person) => {
      if (typeof person === 'string') return person.trim()
      if (!person || typeof person !== 'object') return ''
      if (typeof person.name === 'string' && person.name.trim()) return person.name.trim()
      if (typeof person.email === 'string' && person.email.trim()) return person.email.trim()
      return ''
    })
    .filter(Boolean)
}

/** @param {unknown} list */
function actionItems(list) {
  if (!Array.isArray(list)) return []
  return list.map((item) => {
    if (typeof item === 'string') return { text: item, owner: null }
    if (!item || typeof item !== 'object') return { text: '', owner: null }
    const text = typeof item.description === 'string' ? item.description : typeof item.text === 'string' ? item.text : ''
    const owner = typeof item.assignee === 'string' ? item.assignee : typeof item.owner === 'string' ? item.owner : null
    return { text, owner }
  })
}

/** @param {unknown} value */
function secondsToMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value * 1000)
  if (typeof value === 'string' && value.trim()) {
    const parts = value.split(':').map((part) => Number(part))
    if (parts.every((part) => Number.isFinite(part))) {
      const [h, m, s] = parts.length === 3 ? parts : [0, parts[0], parts[1]]
      return Math.round(((h || 0) * 3600 + (m || 0) * 60 + (s || 0)) * 1000)
    }
  }
  return null
}
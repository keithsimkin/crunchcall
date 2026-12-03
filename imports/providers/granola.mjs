import { normalizeMeetingImport } from '../normalize.mjs'

/**
 * Minimal Granola export: `id`, `title`, `created_at`, `notes_markdown`, `lines[]` or `transcript`.
 * @param {unknown} raw
 */
export function parseGranolaExport(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw
  if (!data || typeof data !== 'object') throw new Error('invalid_payload')
  const lines = Array.isArray(data.lines)
    ? data.lines
    : Array.isArray(data.transcript)
      ? data.transcript
      : Array.isArray(data.utterances)
        ? data.utterances
        : []

  return normalizeMeetingImport({
    provider: 'granola',
    externalId: String(data.id ?? data.document_id ?? ''),
    title: typeof data.title === 'string' ? data.title : 'Granola notes',
    startedAt: typeof data.created_at === 'string' ? data.created_at : typeof data.started_at === 'string' ? data.started_at : null,
    endedAt: typeof data.ended_at === 'string' ? data.ended_at : null,
    participants: Array.isArray(data.attendees)
      ? data.attendees.filter((name) => typeof name === 'string')
      : collectSpeakers(lines),
    sourceUrl: typeof data.url === 'string' ? data.url : null,
    utterances: lines.map((line, index) => ({
      id: `g${index + 1}`,
      speaker: line && typeof line.speaker === 'string' ? line.speaker : line && typeof line.name === 'string' ? line.name : 'Unknown',
      text:
        line && typeof line.text === 'string'
          ? line.text
          : line && typeof line.content === 'string'
            ? line.content
            : typeof line === 'string'
              ? line
              : '',
      startMs: typeof line?.offset_ms === 'number' ? line.offset_ms : null,
      endMs: null,
    })),
    notes: {
      summary: typeof data.summary === 'string' ? data.summary : null,
      takeaways: Array.isArray(data.takeaways) ? data.takeaways.filter((item) => typeof item === 'string') : [],
      actionItems: Array.isArray(data.tasks)
        ? data.tasks.map((task) => ({
            text: typeof task === 'string' ? task : task && typeof task.title === 'string' ? task.title : '',
            owner: task && typeof task.owner === 'string' ? task.owner : null,
          }))
        : [],
      rawMarkdown: typeof data.notes_markdown === 'string' ? data.notes_markdown : typeof data.body === 'string' ? data.body : null,
    },
  })
}

/** @param {unknown[]} rows */
function collectSpeakers(rows) {
  const names = new Set()
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const speaker = typeof row.speaker === 'string' ? row.speaker : typeof row.name === 'string' ? row.name : ''
    if (speaker.trim()) names.add(speaker.trim())
  }
  return [...names]
}
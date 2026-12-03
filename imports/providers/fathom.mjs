import { normalizeMeetingImport } from '../normalize.mjs'

/**
 * Minimal Fathom export: `recording_id`, `title`, `created_at`, `share_url`, `transcript[]`.
 * @param {unknown} raw
 */
export function parseFathomExport(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw
  if (!data || typeof data !== 'object') throw new Error('invalid_payload')
  const transcript = Array.isArray(data.transcript) ? data.transcript : []

  return normalizeMeetingImport({
    provider: 'fathom',
    externalId: String(data.recording_id ?? data.id ?? ''),
    title: typeof data.title === 'string' ? data.title : 'Fathom recording',
    startedAt: typeof data.created_at === 'string' ? data.created_at : typeof data.recorded_at === 'string' ? data.recorded_at : null,
    endedAt: typeof data.ended_at === 'string' ? data.ended_at : null,
    participants: collectSpeakers(transcript, 'speaker_name'),
    sourceUrl: typeof data.share_url === 'string' ? data.share_url : null,
    utterances: transcript.map((line, index) => ({
      id: `f${index + 1}`,
      speaker: line && typeof line.speaker_name === 'string' ? line.speaker_name : 'Unknown',
      text: line && typeof line.text === 'string' ? line.text : '',
      startMs: secondsToMs(line && line.timestamp),
      endMs: null,
    })),
    notes: {
      summary: typeof data.summary === 'string' ? data.summary : null,
      takeaways: Array.isArray(data.action_items)
        ? data.action_items.map((item) => (typeof item === 'string' ? item : item && item.text)).filter(Boolean)
        : [],
      actionItems: [],
      rawMarkdown: null,
    },
  })
}

/** @param {unknown[]} rows @param {string} key */
function collectSpeakers(rows, key) {
  const names = new Set()
  for (const row of rows) {
    if (row && typeof row === 'object' && typeof row[key] === 'string' && row[key].trim()) names.add(row[key].trim())
  }
  return [...names]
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
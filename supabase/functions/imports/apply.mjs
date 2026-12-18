import crypto from 'node:crypto'

/** @param {string} provider @param {string} externalId */
export function importClientId(provider, externalId) {
  const raw = `import:${provider}:${externalId}`
  if (raw.length <= 128) return raw
  const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 40)
  return `import:${provider}:${hash}`
}

/** @param {number | null | undefined} ms */
function formatAt(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return ''
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':')
}

/**
 * Upsert a normalized import as a cloud meeting with source `import`.
 * @param {{ upsertByClient: Function, replaceChildren: Function }} meetings
 * @param {{ userId: string, workspaceId: string, normalized: import('../../../imports/types.mjs').NormalizedMeetingImport }} input
 */
export async function applyImport(meetings, input) {
  const normalized = input.normalized
  const clientId = importClientId(normalized.provider, normalized.externalId)
  const summary = normalized.notes && normalized.notes.summary ? normalized.notes.summary : ''
  const previewSource = summary || (normalized.utterances[0] && normalized.utterances[0].text) || ''
  const meetingId = await meetings.upsertByClient(input.workspaceId, clientId, {
    title: normalized.title,
    status: 'ready',
    started_at: normalized.startedAt,
    ended_at: normalized.endedAt,
    source: 'import',
    people: normalized.participants,
    topics: [],
    preview: previewSource.slice(0, 280),
    created_by: input.userId,
  })
  if (!meetingId) throw new Error('unavailable')
  await meetings.replaceChildren(meetingId, {
    notes: {
      summary,
      takeaways: normalized.notes.takeaways,
      markdown: normalized.notes.rawMarkdown || '',
    },
    utterances: normalized.utterances.map((line) => ({
      id: line.id,
      speaker: line.speaker,
      text: line.text,
      at: formatAt(line.startMs),
      startedAt: line.startMs,
      endedAt: line.endMs,
    })),
    actionItems: normalized.notes.actionItems.map((item, index) => ({
      id: `a${index + 1}`,
      text: item.text,
      owner: item.owner,
    })),
  })
  return { meetingId, clientId, source: 'import' }
}

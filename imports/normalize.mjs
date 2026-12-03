import { IMPORT_PROVIDERS } from './types.mjs'

/**
 * @param {string} provider
 * @returns {provider is import('./types.mjs').ImportProvider}
 */
export function isImportProvider(provider) {
  return IMPORT_PROVIDERS.includes(/** @type {import('./types.mjs').ImportProvider} */ (provider))
}

/**
 * @param {import('./types.mjs').NormalizedMeetingImport} draft
 * @returns {import('./types.mjs').NormalizedMeetingImport}
 */
export function normalizeMeetingImport(draft) {
  const title = typeof draft.title === 'string' && draft.title.trim() ? draft.title.trim() : 'Untitled meeting'
  const externalId = typeof draft.externalId === 'string' ? draft.externalId.trim() : ''
  if (!externalId) throw new Error('missing_external_id')

  const utterances = Array.isArray(draft.utterances)
    ? draft.utterances
        .map((row, index) => {
          const text = typeof row.text === 'string' ? row.text.trim() : ''
          if (!text) return null
          return {
            id: typeof row.id === 'string' && row.id ? row.id : `u${index + 1}`,
            speaker: typeof row.speaker === 'string' && row.speaker.trim() ? row.speaker.trim() : 'Unknown',
            text,
            startMs: ms(row.startMs),
            endMs: ms(row.endMs),
          }
        })
        .filter(Boolean)
    : []

  const notes = draft.notes && typeof draft.notes === 'object' ? draft.notes : {}
  const takeaways = Array.isArray(notes.takeaways)
    ? notes.takeaways.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
    : []
  const actionItems = Array.isArray(notes.actionItems)
    ? notes.actionItems
        .map((item) => {
          if (!item || typeof item !== 'object') return null
          const text = typeof item.text === 'string' ? item.text.trim() : ''
          if (!text) return null
          const owner = typeof item.owner === 'string' && item.owner.trim() ? item.owner.trim() : null
          return { text, owner }
        })
        .filter(Boolean)
    : []

  const participants = Array.isArray(draft.participants)
    ? [...new Set(draft.participants.filter((name) => typeof name === 'string' && name.trim()).map((name) => name.trim()))]
    : []

  return {
    provider: draft.provider,
    externalId,
    title,
    startedAt: iso(draft.startedAt),
    endedAt: iso(draft.endedAt),
    participants,
    utterances,
    notes: {
      summary: typeof notes.summary === 'string' && notes.summary.trim() ? notes.summary.trim() : null,
      takeaways,
      actionItems,
      rawMarkdown: typeof notes.rawMarkdown === 'string' && notes.rawMarkdown.trim() ? notes.rawMarkdown : null,
    },
    sourceUrl: typeof draft.sourceUrl === 'string' && draft.sourceUrl.trim() ? draft.sourceUrl.trim() : null,
  }
}

/** @param {unknown} value */
function ms(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.round(value))
  return null
}

/** @param {unknown} value */
function iso(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return null
  return new Date(parsed).toISOString()
}
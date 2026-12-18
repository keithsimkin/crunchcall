export const IMPORT_PROVIDERS = [
  { id: 'fathom', label: 'Fathom' },
  { id: 'fireflies', label: 'Fireflies' },
  { id: 'granola', label: 'Granola' },
  { id: 'readai', label: 'Read.ai' },
] as const

export type ImportProviderId = (typeof IMPORT_PROVIDERS)[number]['id']

export type ImportBatchRow = {
  id: string
  provider: string
  externalId: string
  title: string
  status: string
  meetingId: string | null
  utteranceCount: number
  source: string | null
}

type ImportMeetingPayload = {
  batchId?: unknown
  externalId?: unknown
  title?: unknown
  utteranceCount?: unknown
  status?: unknown
  meetingId?: unknown
  source?: unknown
}

function asRow(row: ImportMeetingPayload, provider: string, index: number): ImportBatchRow {
  return {
    id: typeof row.batchId === 'string' && row.batchId ? row.batchId : `pending-${index}`,
    provider,
    externalId: typeof row.externalId === 'string' ? row.externalId : '',
    title: typeof row.title === 'string' ? row.title : 'Untitled meeting',
    status: typeof row.status === 'string' ? row.status : 'staged',
    meetingId: typeof row.meetingId === 'string' ? row.meetingId : null,
    utteranceCount: typeof row.utteranceCount === 'number' ? row.utteranceCount : 0,
    source: row.source === 'import' || row.meetingId ? 'import' : null,
  }
}

export function describeBatch(row: ImportBatchRow) {
  const where = row.source === 'import' ? 'Saved as import' : row.status
  return `${row.title} · ${row.utteranceCount} lines · ${where}`
}

export function parseImportResponse(payload: unknown, provider: string) {
  if (!payload || typeof payload !== 'object') return { ok: false as const, reason: 'invalid' }
  const body = payload as { ok?: unknown; reason?: unknown; meetings?: unknown; provider?: unknown }
  if (body.ok !== true) return { ok: false as const, reason: typeof body.reason === 'string' ? body.reason : 'invalid' }
  const list = Array.isArray(body.meetings) ? body.meetings : []
  const resolved = typeof body.provider === 'string' ? body.provider : provider
  return {
    ok: true as const,
    meetings: list.map((row, index) => asRow(row as ImportMeetingPayload, resolved, index)),
  }
}

export function parseBatchList(payload: unknown): ImportBatchRow[] {
  if (!payload || typeof payload !== 'object') return []
  const batches = (payload as { batches?: unknown }).batches
  if (!Array.isArray(batches)) return []
  return batches.map((row, index) => {
    const item = row as {
      id?: unknown
      provider?: unknown
      externalId?: unknown
      title?: unknown
      status?: unknown
      meetingId?: unknown
      utteranceCount?: unknown
      source?: unknown
    }
    return {
      id: typeof item.id === 'string' ? item.id : `batch-${index}`,
      provider: typeof item.provider === 'string' ? item.provider : '',
      externalId: typeof item.externalId === 'string' ? item.externalId : '',
      title: typeof item.title === 'string' ? item.title : 'Untitled meeting',
      status: typeof item.status === 'string' ? item.status : 'staged',
      meetingId: typeof item.meetingId === 'string' ? item.meetingId : null,
      utteranceCount: typeof item.utteranceCount === 'number' ? item.utteranceCount : 0,
      source: item.source === 'import' || item.meetingId ? 'import' : null,
    }
  })
}

export function importFailureMessage(status: number, reason: string) {
  if (status === 401 || reason === 'auth') return 'Sign in to save these meetings to your account.'
  if (reason === 'too_large') return 'That export is larger than 8 MB.'
  if (reason === 'invalid_json' || reason === 'invalid_payload') {
    return 'That file is not a JSON, ZIP, or notes export this importer understands.'
  }
  if (reason === 'unavailable') return 'The import could not be saved. Try again in a moment.'
  return 'The import did not finish.'
}

export function contentTypeForUpload(filename: string, paste: string) {
  const name = filename.toLowerCase()
  if (name.endsWith('.zip')) return 'application/zip'
  if (name.endsWith('.json')) return 'application/json'
  if (name.endsWith('.md') || name.endsWith('.markdown') || name.endsWith('.txt')) return 'text/plain; charset=utf-8'
  const trimmed = paste.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'application/json'
  return 'text/plain; charset=utf-8'
}

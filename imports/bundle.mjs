import crypto from 'node:crypto'
import { isImportProvider } from './normalize.mjs'
import { parseProviderExport } from './providers/index.mjs'
import { isZip, unzipTextFiles } from './zip.mjs'

const LIST_KEYS = ['meetings', 'items', 'recordings', 'transcripts', 'sessions', 'results']

/**
 * Parse one export body into one or more normalized meetings.
 * Accepts a JSON object, a JSON array, a notes markdown string, a ZIP of those files, or `{ zipBase64 }`.
 * @param {string} provider
 * @param {unknown} input
 */
export function parseImportBundle(provider, input) {
  if (!isImportProvider(provider)) throw new Error('unknown_provider')
  /** @type {string[]} */
  const warnings = []
  const payloads = payloadsFrom(provider, input, warnings)
  /** @type {import('./types.mjs').NormalizedMeetingImport[]} */
  const meetings = []
  for (const payload of payloads) {
    try {
      meetings.push(parseProviderExport(provider, payload))
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : 'invalid_payload')
    }
  }
  if (!meetings.length) throw new Error('invalid_payload')
  return { meetings, warnings }
}

/**
 * @param {string} provider
 * @param {unknown} input
 * @param {string[]} warnings
 */
function payloadsFrom(provider, input, warnings) {
  if (input instanceof Uint8Array || Buffer.isBuffer(input)) {
    const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input)
    if (isZip(bytes)) return payloadsFromZip(provider, bytes, warnings)
    return payloadsFrom(provider, bytes.toString('utf8'), warnings)
  }
  if (typeof input === 'string') {
    const trimmed = input.trim()
    if (!trimmed) return []
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return unwrap(JSON.parse(trimmed))
      } catch {
        warnings.push('invalid_json')
        return []
      }
    }
    return [notesOnly(provider, trimmed, 'notes.md')]
  }
  if (input && typeof input === 'object' && typeof /** @type {{ zipBase64?: unknown }} */ (input).zipBase64 === 'string') {
    const decoded = Buffer.from(/** @type {{ zipBase64: string }} */ (input).zipBase64, 'base64')
    if (!isZip(decoded)) {
      warnings.push('invalid_zip')
      return []
    }
    return payloadsFromZip(provider, decoded, warnings)
  }
  return unwrap(input)
}

/**
 * @param {string} provider
 * @param {Buffer} bytes
 * @param {string[]} warnings
 */
function payloadsFromZip(provider, bytes, warnings) {
  let files
  try {
    files = unzipTextFiles(bytes)
  } catch {
    warnings.push('invalid_zip')
    return []
  }
  /** @type {unknown[]} */
  const payloads = []
  for (const file of files) {
    const base = file.name.split('/').pop() || file.name
    if (base.startsWith('.') || file.name.includes('__MACOSX/')) continue
    if (/\.json$/i.test(base)) {
      try {
        payloads.push(...unwrap(JSON.parse(file.text)))
      } catch {
        warnings.push(`skip:${base}`)
      }
      continue
    }
    if (/\.(md|markdown|txt)$/i.test(base)) {
      payloads.push(notesOnly(provider, file.text, base))
    }
  }
  return payloads
}

/** @param {unknown} value */
function unwrap(value) {
  if (Array.isArray(value)) return value
  if (!value || typeof value !== 'object') return []
  const record = /** @type {Record<string, unknown>} */ (value)
  for (const key of LIST_KEYS) {
    if (Array.isArray(record[key]) && record[key].length) return record[key]
  }
  const data = record.data
  if (Array.isArray(data)) return data
  if (data && typeof data === 'object') {
    const nested = /** @type {Record<string, unknown>} */ (data)
    for (const key of LIST_KEYS) {
      if (Array.isArray(nested[key]) && nested[key].length) return nested[key]
    }
    if (nested.transcript && typeof nested.transcript === 'object') return [nested.transcript]
  }
  return [value]
}

/**
 * @param {string} provider
 * @param {string} text
 * @param {string} filename
 */
function notesOnly(provider, text, filename) {
  const heading = text.match(/^#\s+(.+)$/m)
  const title = (heading && heading[1].trim()) || filename.replace(/\.(md|markdown|txt)$/i, '') || 'Imported notes'
  const id = `md-${crypto.createHash('sha256').update(text).digest('hex').slice(0, 20)}`
  if (provider === 'fathom') return { recording_id: id, title, summary: text, transcript: [] }
  if (provider === 'fireflies') return { id, title, notes: text, sentences: [] }
  if (provider === 'readai') return { meetingId: id, name: title, notes: text, segments: [] }
  return { id, title, notes_markdown: text }
}

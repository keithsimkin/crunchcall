import { expect, test } from 'bun:test'
import { contentTypeForUpload, describeBatch, importFailureMessage, parseBatchList, parseImportResponse } from './client.ts'

test('import responses become batch rows with source import', () => {
  const parsed = parseImportResponse(
    {
      ok: true,
      provider: 'fathom',
      meetings: [
        {
          batchId: 'batch-1',
          externalId: 'rec-1',
          title: 'Q4 pricing sync',
          utteranceCount: 2,
          status: 'applied',
          meetingId: 'meet_1',
          source: 'import',
        },
      ],
    },
    'fathom',
  )
  expect(parsed.ok).toBe(true)
  if (!parsed.ok) return
  expect(describeBatch(parsed.meetings[0])).toBe('Q4 pricing sync · 2 lines · Saved as import')
  expect(parseBatchList({ batches: [{ id: 'batch-1', provider: 'fathom', title: 'Q4 pricing sync', status: 'applied', meetingId: 'meet_1', utteranceCount: 2, source: 'import' }] })[0].source).toBe(
    'import',
  )
})

test('upload content type follows the file, and auth failures stay readable', () => {
  expect(contentTypeForUpload('export.zip', '')).toBe('application/zip')
  expect(contentTypeForUpload('', '{"title":"Notes"}')).toBe('application/json')
  expect(contentTypeForUpload('notes.md', '')).toContain('text/plain')
  expect(importFailureMessage(401, 'auth')).toContain('Sign in')
  expect(importFailureMessage(400, 'invalid_payload')).toContain('JSON')
})

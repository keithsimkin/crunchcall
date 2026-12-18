import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'bun:test'
import { zipStore } from '../../../imports/zip.mjs'
import { handleImports, importsPath } from './worker.mjs'
import { parseProviderExport } from '../../../imports/providers/index.mjs'
import { createMemoryMeetings } from '../meetings/worker.mjs'
import { createMemoryBatches } from './store.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const fixtures = join(root, 'fixtures/imports')

function fixture(name) {
  return JSON.parse(readFileSync(join(fixtures, name), 'utf8'))
}

test('importsPath strips function prefix', () => {
  expect(importsPath('https://annotated.click/api/imports/fathom')).toBe('/api/imports/fathom')
  expect(importsPath('https://x.supabase.co/functions/v1/imports/api/imports/fireflies')).toBe('/api/imports/fireflies')
})

for (const provider of ['fathom', 'fireflies', 'granola', 'readai']) {
  test(`${provider} fixture parses to normalized meeting`, () => {
    const normalized = parseProviderExport(provider, fixture(`${provider}.sample.json`))
    expect(normalized.provider).toBe(provider)
    expect(normalized.externalId).not.toBe('')
    expect(normalized.utterances.length).toBeGreaterThan(0)
    expect(normalized.title).not.toBe('')
  })
}

test('POST stores batch in memory store', async () => {
  const batches = createMemoryBatches()
  const body = fixture('fathom.sample.json')
  const response = await handleImports(
    new Request('https://annotated.click/api/imports/fathom', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    {},
    { batches },
  )
  expect(response.status).toBe(200)
  const payload = await response.json()
  expect(payload.ok).toBe(true)
  expect(payload.batchId).toBeTruthy()
  const stored = await batches.getBatch('fathom', payload.externalId)
  expect(stored).toBeTruthy()
  expect(stored.normalized.title).toBe(payload.title)
})

test('signed-in ZIP import writes source=import meetings and batch status', async () => {
  const batches = createMemoryBatches()
  const meetings = createMemoryMeetings({ userId: 'user_1', workspaceId: 'ws_1' })
  const first = fixture('granola.sample.json')
  const notes = '# Design critique\n\nShorter first-run copy.'
  const zip = zipStore([
    { name: 'granola.json', data: JSON.stringify(first) },
    { name: 'extra.md', data: notes },
  ])
  const response = await handleImports(
    new Request('https://annotated.click/api/imports/granola', {
      method: 'POST',
      headers: {
        'content-type': 'application/zip',
        authorization: 'Bearer sync-token',
      },
      body: zip,
    }),
    {},
    { batches, meetings },
  )
  expect(response.status).toBe(200)
  const payload = await response.json()
  expect(payload.source).toBe('import')
  expect(payload.applied).toBe(2)
  const saved = await meetings.listMeetings(['ws_1'])
  expect(saved).toHaveLength(2)
  expect(saved.every((row) => row.source === 'import')).toBe(true)

  const listed = await handleImports(
    new Request('https://annotated.click/api/imports/batches', {
      headers: { authorization: 'Bearer sync-token' },
    }),
    {},
    { batches, meetings },
  )
  const body = await listed.json()
  expect(body.batches).toHaveLength(2)
  expect(body.batches.every((row) => row.status === 'applied' && row.meetingId)).toBe(true)
})
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'bun:test'
import { parseImportBundle } from './bundle.mjs'
import { parseProviderExport } from './providers/index.mjs'
import { zipDeflate } from './zip.mjs'

const fixtures = join(dirname(fileURLToPath(import.meta.url)), '../fixtures/imports')

function fixture(name) {
  return JSON.parse(readFileSync(join(fixtures, name), 'utf8'))
}

test('all provider fixtures round-trip', () => {
  for (const provider of ['fathom', 'fireflies', 'granola', 'readai']) {
    const raw = fixture(`${provider}.sample.json`)
    const normalized = parseProviderExport(provider, raw)
    expect(normalized.provider).toBe(provider)
    expect(normalized.externalId).not.toBe('')
    expect(normalized.notes).toBeTruthy()
  }
})

test('fathom action items and display names', () => {
  const normalized = parseProviderExport('fathom', {
    recording_id: 'rec-9',
    calendar_invitees: [{ name: 'Maya' }],
    transcript: [{ speaker: { display_name: 'Alex' }, text: 'Hello', timestamp: 3 }],
    action_items: [{ description: 'Send the sheet', assignee: 'Maya' }],
  })
  expect(normalized.participants).toContain('Maya')
  expect(normalized.utterances[0].speaker).toBe('Alex')
  expect(normalized.notes.actionItems[0]).toEqual({ text: 'Send the sheet', owner: 'Maya' })
})

test('zip of two meetings and granola markdown', () => {
  const first = fixture('fathom.sample.json')
  const second = { ...first, recording_id: 'fathom-2', title: 'Second call' }
  const zip = zipDeflate([
    { name: 'export/one.json', data: JSON.stringify(first) },
    { name: 'export/two.json', data: JSON.stringify(second) },
  ])
  const parsed = parseImportBundle('fathom', zip)
  expect(parsed.meetings.map((meeting) => meeting.title)).toEqual(['Q4 pricing sync', 'Second call'])

  const notes = parseImportBundle('granola', '# Design critique\n\nTrim the license prompt.')
  expect(notes.meetings[0].title).toBe('Design critique')
  expect(notes.meetings[0].notes.rawMarkdown).toContain('Trim the license prompt')
})

test('wrapped fireflies and readai session id', () => {
  const sample = fixture('fireflies.sample.json')
  const wrapped = parseImportBundle('fireflies', { transcripts: [sample, { ...sample, id: 'ff-2', title: 'Follow-up' }] })
  expect(wrapped.meetings).toHaveLength(2)
  const read = parseProviderExport('readai', {
    sessionId: 'session-7',
    title: 'Retro',
    transcript: { turns: [{ speaker: 'Keiko', text: 'FAQ shipped', start: 1.5 }] },
  })
  expect(read.externalId).toBe('session-7')
  expect(read.utterances[0].text).toBe('FAQ shipped')
  expect(read.utterances[0].startMs).toBe(1500)
})
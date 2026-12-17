import { expect, test } from 'bun:test'
import { completeAsk } from './complete'
import { askRoute } from './route'

const base = {
  question: 'What did Priya decide about the overlay?',
  writerId: 'writer.openai',
  hasWriterKey: false,
  rows: [],
  folders: [],
  upcoming: [],
}

test('Ask stays local until a meeting has been uploaded', () => {
  expect(askRoute({ signedIn: false, syncedIds: ['a'], focus: { page: 'list' } })).toBe('local')
  expect(askRoute({ signedIn: true, syncedIds: [], focus: { page: 'list' } })).toBe('local')
  expect(askRoute({ signedIn: true, syncedIds: ['a'], focus: { page: 'live' } })).toBe('local')
  expect(askRoute({ signedIn: true, syncedIds: ['a'], focus: { page: 'dictate' } })).toBe('local')
  expect(
    askRoute({ signedIn: true, syncedIds: ['a'], focus: { page: 'notes', meetingId: 'local-only' } }),
  ).toBe('local')
  expect(
    askRoute({
      signedIn: true,
      syncedIds: ['a'],
      focus: { page: 'list' },
      taggedMeetingIds: ['local-only'],
    }),
  ).toBe('local')
  expect(askRoute({ signedIn: true, syncedIds: ['a'], focus: { page: 'list' } })).toBe('cloud')
  expect(askRoute({ signedIn: true, syncedIds: ['a'], focus: { page: 'notes', meetingId: 'a' } })).toBe('cloud')
  expect(askRoute({ signedIn: true, syncedIds: ['a'], focus: { page: 'projects' } })).toBe('cloud')
})

test('a synced meeting asks the cloud and keeps citations', async () => {
  let scoped: string | undefined
  const result = await completeAsk({
    ...base,
    focus: { page: 'notes', meetingId: 'desktop-1' },
    cloud: {
      accessToken: 'token',
      syncedIds: ['desktop-1'],
      ask: async (_token, body) => {
        scoped = body.meetingId
        return {
          ok: true,
          text: 'Ship the overlay on Friday.',
          source: 'writer',
          citations: [
            {
              meetingId: '00000000-0000-4000-8000-000000000001',
              clientId: 'desktop-1',
              title: 'Product sync',
              utteranceId: 'u1',
              speaker: 'Priya',
              at: '9:01',
              text: 'We decided to ship the overlay on Friday.',
              kind: 'utterance',
            },
          ],
        }
      },
    },
  })
  expect(scoped).toBe('desktop-1')
  expect(result.ok).toBe(true)
  if (!result.ok) return
  expect(result.text).toBe('Ship the overlay on Friday.')
  expect(result.source).toBe('writer')
  expect(result.pulls[0]).toMatchObject({
    meetingId: 'desktop-1',
    meetingTitle: 'Product sync',
    kind: 'transcript',
    speaker: 'Priya',
    utteranceId: 'u1',
  })
})

test('a local-only note does not call cloud Ask', async () => {
  let called = false
  const result = await completeAsk({
    ...base,
    focus: { page: 'notes', meetingId: 'local-only' },
    cloud: {
      accessToken: 'token',
      syncedIds: ['desktop-1'],
      ask: async () => {
        called = true
        return { ok: false, message: 'should not run' }
      },
    },
  })
  expect(called).toBe(false)
  expect(result.ok).toBe(true)
})

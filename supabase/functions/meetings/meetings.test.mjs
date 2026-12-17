import { expect, test } from 'bun:test'
import { ASK_SYSTEM } from '../../../src/features/ask/system.ts'
import { NOTES_WRITER_SYSTEM } from '../../../src/features/notes/writerPrompt.ts'
import { productSyncTranscript, writerNotesJson } from './fixtures.mjs'
import { CLOUD_ASK_SYSTEM, NOTES_WRITER_SYSTEM as EDGE_NOTES_PROMPT } from './writer.mjs'
import { createMemoryMeetings, handleMeetings, meetingsPath, noteIsNewer } from './worker.mjs'

const WORKSPACE = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'
const USER = 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'
const SECRET = 'sk-test-secret'

function env(extra = {}) {
  return { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service', ...extra }
}

function authRequest(url, body) {
  return new Request(url, {
    method: 'POST',
    headers: { authorization: 'Bearer sync-token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function writerFetch(content, seen) {
  return async (url, init) => {
    seen.url = url
    seen.auth = init.headers.Authorization
    seen.body = JSON.parse(init.body)
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
}

test('meetingsPath strips only the Supabase function mount', () => {
  expect(meetingsPath('https://project.supabase.co/functions/v1/meetings/api/meetings')).toBe('/api/meetings')
  expect(meetingsPath('https://annotated.click/api/meetings/sync/upload')).toBe('/api/meetings/sync/upload')
  expect(meetingsPath('https://annotated.click/api/meetings')).toBe('/api/meetings')
})

test('sync upload stores meeting notes and utterances', async () => {
  const store = createMemoryMeetings({ workspaceId: WORKSPACE, userId: USER })
  const response = await handleMeetings(
    new Request('https://annotated.click/api/meetings/sync/upload', {
      method: 'POST',
      headers: { authorization: 'Bearer sync-token', 'content-type': 'application/json' },
      body: JSON.stringify({
        workspaceId: WORKSPACE,
        meeting: { id: 'desktop-1', title: 'Product sync', status: 'ready' },
        notes: { summary: 'Ship overlay', takeaways: ['QA Teams'] },
        utterances: [{ id: 'u1', speaker: 'Priya', text: 'Overlay looks good', at: '9:01' }],
        actions: [{ id: 'a1', text: 'Jon tests Teams', owner: 'Jon' }],
      }),
    }),
    env(),
    { store },
  )
  expect(response.status).toBe(200)
  const payload = await response.json()
  expect(payload.ok).toBe(true)
  const bundle = await store.getMeeting(payload.meetingId)
  expect(bundle.meeting.title).toBe('Product sync')
  expect(bundle.notes.summary).toBe('Ship overlay')
  expect(bundle.utterances[0].text).toBe('Overlay looks good')
  expect(bundle.actionItems[0].owner).toBe('Jon')
})

test('list and create require auth', async () => {
  const store = createMemoryMeetings({ workspaceId: WORKSPACE, userId: USER })
  const denied = await handleMeetings(new Request('https://annotated.click/api/meetings'), env(), { store })
  expect(denied.status).toBe(401)

  const created = await handleMeetings(
    new Request('https://annotated.click/api/meetings', {
      method: 'POST',
      headers: { authorization: 'Bearer sync-token', 'content-type': 'application/json' },
      body: JSON.stringify({ workspaceId: WORKSPACE, title: 'Standup', status: 'draft' }),
    }),
    env(),
    { store },
  )
  expect(created.status).toBe(201)
  const listed = await handleMeetings(
    new Request(`https://annotated.click/api/meetings?workspaceId=${WORKSPACE}`, {
      headers: { authorization: 'Bearer sync-token' },
    }),
    env(),
    { store },
  )
  const list = await listed.json()
  expect(list.meetings.some((row) => row.title === 'Standup')).toBe(true)
})

test('cloud prompts match the desktop writer and Ask instructions', () => {
  expect(EDGE_NOTES_PROMPT).toBe(NOTES_WRITER_SYSTEM)
  expect(CLOUD_ASK_SYSTEM.startsWith(ASK_SYSTEM)).toBe(true)
})

test('a ready upload without notes fills summary, takeaways, and actions', async () => {
  const store = createMemoryMeetings({ workspaceId: WORKSPACE, userId: USER })
  const response = await handleMeetings(
    authRequest('https://annotated.click/api/meetings/sync/upload', {
      workspaceId: WORKSPACE,
      meeting: { id: 'desktop-1', title: 'Product sync', status: 'ready' },
      utterances: productSyncTranscript,
    }),
    env(),
    { store },
  )
  expect(response.status).toBe(200)
  const payload = await response.json()
  expect(payload.notesGenerated).toBe(true)
  expect(payload.writer).toBe('extractive')
  const bundle = await store.getMeeting(payload.meetingId)
  expect(bundle.notes.summary.toLowerCase()).toContain('overlay')
  expect(bundle.notes.takeaways.some((item) => /overlay/i.test(item))).toBe(true)
  expect(bundle.actionItems[0].owner).toBe('Jon')
  expect(bundle.actionItems[0].due).toBe('tomorrow')
  expect(bundle.utterances).toHaveLength(2)
})

test('a ready upload that already has a summary does not call the writer', async () => {
  const store = createMemoryMeetings({ workspaceId: WORKSPACE, userId: USER })
  const response = await handleMeetings(
    authRequest('https://annotated.click/api/meetings/sync/upload', {
      workspaceId: WORKSPACE,
      meeting: { id: 'desktop-1', title: 'Product sync', status: 'ready' },
      notes: { summary: 'Keep me', takeaways: ['Stay'] },
      utterances: productSyncTranscript,
    }),
    env({ ANNOTATED_WRITER_API_KEY: SECRET }),
    {
      store,
      fetchImpl: () => {
        throw new Error('writer should not run')
      },
    },
  )
  expect(response.status).toBe(200)
  const payload = await response.json()
  expect(payload.notesGenerated).toBe(false)
  expect(JSON.stringify(payload)).not.toContain(SECRET)
  const bundle = await store.getMeeting(payload.meetingId)
  expect(bundle.notes.summary).toBe('Keep me')
})

test('generate on a ready meeting prefers a request BYOK key and keeps it out of the response', async () => {
  const store = createMemoryMeetings({ workspaceId: WORKSPACE, userId: USER })
  const uploaded = await handleMeetings(
    authRequest('https://annotated.click/api/meetings/sync/upload', {
      workspaceId: WORKSPACE,
      meeting: { id: 'desktop-1', title: 'Product sync', status: 'ready' },
      notes: { summary: 'Placeholder', takeaways: [] },
      utterances: productSyncTranscript,
    }),
    env(),
    { store },
  )
  const { meetingId } = await uploaded.json()
  const seen = {}
  const response = await handleMeetings(
    authRequest(`https://annotated.click/api/meetings/${meetingId}/generate`, { apiKey: SECRET }),
    env({ ANNOTATED_WRITER_API_KEY: 'hosted-key' }),
    { store, fetchImpl: writerFetch(writerNotesJson, seen) },
  )
  expect(response.status).toBe(200)
  const payload = await response.json()
  expect(payload.mode).toBe('byok')
  expect(payload.summary).toBe('Ship the overlay on Friday.')
  expect(seen.url).toBe('https://api.openai.com/v1/chat/completions')
  expect(seen.url).not.toContain(SECRET)
  expect(seen.auth).toBe(`Bearer ${SECRET}`)
  expect(seen.body.messages[0].content).toBe(NOTES_WRITER_SYSTEM)
  expect(JSON.stringify(payload)).not.toContain(SECRET)
  const bundle = await store.getMeeting(meetingId)
  expect(bundle.actionItems[0].text).toBe('Test Teams')
})

test('ask cites the matching meeting and can answer with the hosted writer', async () => {
  const store = createMemoryMeetings({ workspaceId: WORKSPACE, userId: USER })
  await handleMeetings(
    authRequest('https://annotated.click/api/meetings/sync/upload', {
      workspaceId: WORKSPACE,
      meeting: { id: 'desktop-1', title: 'Product sync', status: 'ready' },
      notes: { summary: 'Ship the overlay Friday.', takeaways: ['Overlay ships Friday'] },
      utterances: productSyncTranscript,
    }),
    env(),
    { store },
  )
  await handleMeetings(
    authRequest('https://annotated.click/api/meetings/sync/upload', {
      workspaceId: WORKSPACE,
      meeting: { id: 'desktop-2', title: 'Budget', status: 'ready' },
      notes: { summary: 'Numbers look fine.', takeaways: [] },
      utterances: [{ id: 'u9', speaker: 'Mina', text: 'The numbers look fine.', at: '10:00' }],
    }),
    env(),
    { store },
  )

  const extractive = await handleMeetings(
    authRequest('https://annotated.click/api/meetings/ask', {
      workspaceId: WORKSPACE,
      question: 'What did Priya say about the overlay?',
    }),
    env(),
    { store },
  )
  expect(extractive.status).toBe(200)
  const local = await extractive.json()
  expect(local.mode).toBe('extractive')
  expect(local.text).toContain('Product sync')
  expect(local.citations.some((hit) => hit.speaker === 'Priya' && hit.clientId === 'desktop-1')).toBe(true)

  const missed = await handleMeetings(
    authRequest('https://annotated.click/api/meetings/ask', {
      workspaceId: WORKSPACE,
      meetingId: 'desktop-1',
      question: 'What about the numbers?',
    }),
    env(),
    { store },
  )
  const miss = await missed.json()
  expect(miss.text).toBe('I do not see that in your cloud meetings yet.')

  const seen = {}
  const answered = await handleMeetings(
    authRequest('https://annotated.click/api/meetings/ask', {
      workspaceId: WORKSPACE,
      question: 'What did Priya say about the overlay?',
    }),
    env({ ANNOTATED_WRITER_API_KEY: SECRET, ANNOTATED_WRITER_MODEL: 'gpt-4.1-mini' }),
    { store, fetchImpl: writerFetch('Priya said to ship the overlay on Friday.', seen) },
  )
  const cloud = await answered.json()
  expect(cloud.source).toBe('writer')
  expect(cloud.mode).toBe('hosted')
  expect(cloud.model).toBe('gpt-4.1-mini')
  expect(cloud.text).toContain('Priya')
  expect(seen.body.messages[0].content).toBe(CLOUD_ASK_SYSTEM)
  expect(seen.url).not.toContain(SECRET)
  expect(JSON.stringify(cloud)).not.toContain(SECRET)
})

test('ask and generate reject missing auth, other workspaces, and meetings that are not ready', async () => {
  const store = createMemoryMeetings({ workspaceId: WORKSPACE, userId: USER })
  const denied = await handleMeetings(
    new Request('https://annotated.click/api/meetings/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: 'overlay' }),
    }),
    env(),
    { store },
  )
  expect(denied.status).toBe(401)

  const forbidden = await handleMeetings(
    authRequest('https://annotated.click/api/meetings/ask', {
      workspaceId: 'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
      question: 'overlay',
    }),
    env(),
    { store },
  )
  expect(forbidden.status).toBe(403)

  const created = await handleMeetings(
    authRequest('https://annotated.click/api/meetings', {
      workspaceId: WORKSPACE,
      title: 'Draft',
      status: 'draft',
    }),
    env(),
    { store },
  )
  const { meeting } = await created.json()
  const early = await handleMeetings(
    authRequest(`https://annotated.click/api/meetings/${meeting.id}/generate`, {}),
    env(),
    { store },
  )
  expect(early.status).toBe(409)

  const hidden = await store.upsertByClient('c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22', 'secret', {
    title: 'Secret',
    status: 'ready',
  })
  const blocked = await handleMeetings(
    authRequest(`https://annotated.click/api/meetings/${hidden}/generate`, {}),
    env(),
    { store },
  )
  expect(blocked.status).toBe(403)
})

test('noteIsNewer keeps the newer note and treats a tie as a write', () => {
  expect(noteIsNewer(null, 1)).toBe(true)
  expect(noteIsNewer('2020-01-02T00:00:00.000Z', Date.parse('2020-01-01T00:00:00.000Z'))).toBe(false)
  expect(noteIsNewer('2020-01-01T00:00:00.000Z', Date.parse('2020-01-01T00:00:00.000Z'))).toBe(true)
  expect(noteIsNewer('2020-01-01T00:00:00.000Z', Date.parse('2020-01-02T00:00:00.000Z'))).toBe(true)
})

function upload(store, notes, utterances, actions) {
  return handleMeetings(
    new Request('https://annotated.click/api/meetings/sync/upload', {
      method: 'POST',
      headers: { authorization: 'Bearer sync-token', 'content-type': 'application/json' },
      body: JSON.stringify({
        workspaceId: WORKSPACE,
        meeting: { id: 'desktop-1', title: 'Product sync', status: 'ready' },
        notes,
        utterances,
        actions,
      }),
    }),
    env(),
    { store },
  )
}

test('notes use last-write-wins and utterances are append-only', async () => {
  const store = createMemoryMeetings({ workspaceId: WORKSPACE, userId: USER })
  const first = await upload(
    store,
    { summary: 'First', updatedAt: 2_000 },
    [{ id: 'u1', speaker: 'Priya', text: 'One', at: '9:01' }],
    [{ id: 'a1', text: 'Ship', owner: 'Jon' }],
  )
  const created = await first.json()
  await upload(
    store,
    { summary: 'Stale', updatedAt: 1_000 },
    [{ id: 'u1', text: 'replaced' }, { id: 'u2', speaker: 'Alex', text: 'Two' }],
    [{ id: 'a2', text: 'Ignore', owner: 'Pat' }],
  )
  const stale = await store.getMeeting(created.meetingId)
  expect(stale.notes.summary).toBe('First')
  expect(stale.utterances.map((line) => line.id)).toEqual(['u1', 'u2'])
  expect(stale.utterances[0].text).toBe('One')
  expect(stale.actionItems[0].owner).toBe('Jon')

  await upload(
    store,
    { summary: 'Newer', updatedAt: 3_000 },
    [{ id: 'u2', text: 'still two' }],
    [{ id: 'a3', text: 'Follow up', owner: 'Ada' }],
  )
  const fresh = await store.getMeeting(created.meetingId)
  expect(fresh.notes.summary).toBe('Newer')
  expect(fresh.utterances).toHaveLength(2)
  expect(fresh.actionItems[0].owner).toBe('Ada')
})

test('delete removes the cloud meeting and a second client delete is a no-op', async () => {
  const store = createMemoryMeetings({ workspaceId: WORKSPACE, userId: USER })
  const uploaded = await upload(
    store,
    { summary: 'Gone', updatedAt: 5_000 },
    [{ id: 'u1', text: 'Bye' }],
    [],
  )
  const created = await uploaded.json()
  const byClient = await handleMeetings(
    new Request('https://annotated.click/api/meetings/sync/delete', {
      method: 'POST',
      headers: { authorization: 'Bearer sync-token', 'content-type': 'application/json' },
      body: JSON.stringify({ workspaceId: WORKSPACE, clientId: 'desktop-1' }),
    }),
    env(),
    { store },
  )
  expect(byClient.status).toBe(200)
  expect((await byClient.json()).deleted).toBe(true)
  expect(await store.getMeeting(created.meetingId)).toBeNull()

  const again = await handleMeetings(
    new Request('https://annotated.click/api/meetings/sync/delete', {
      method: 'POST',
      headers: { authorization: 'Bearer sync-token', 'content-type': 'application/json' },
      body: JSON.stringify({ workspaceId: WORKSPACE, clientId: 'desktop-1' }),
    }),
    env(),
    { store },
  )
  expect((await again.json()).deleted).toBe(false)

  const second = await upload(store, { summary: 'Again', updatedAt: 6_000 }, [{ id: 'u9', text: 'Back' }], [])
  const created2 = await second.json()
  const removed = await handleMeetings(
    new Request(`https://annotated.click/api/meetings/${created2.meetingId}`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer sync-token' },
    }),
    env(),
    { store },
  )
  expect(removed.status).toBe(200)
  expect(await store.getMeeting(created2.meetingId)).toBeNull()
})
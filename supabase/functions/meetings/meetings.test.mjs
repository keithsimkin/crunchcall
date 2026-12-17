import { expect, test } from 'bun:test'
import { createMemoryMeetings, handleMeetings, meetingsPath, noteIsNewer } from './worker.mjs'

const WORKSPACE = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'
const USER = 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'

function env() {
  return { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service' }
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
import { expect, test } from 'bun:test'
import { createMemoryMeetings, handleMeetings, meetingsPath } from './worker.mjs'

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
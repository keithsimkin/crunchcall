import { describe, expect, test } from 'bun:test'
import { deleteCloudMeeting, listCloudMeetings, meetingsRequest } from './api'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('meetings client', () => {
  test('list sends the user token and reads meetings', async () => {
    let auth = ''
    const fetchImpl: typeof fetch = async (_input, init) => {
      const headers = init && init.headers && !(init.headers instanceof Headers) ? init.headers : null
      auth = headers ? String(headers.Authorization) : ''
      return jsonResponse({
        ok: true,
        meetings: [{ id: '11111111-1111-4111-8111-111111111111', title: 'Sync', status: 'ready', people: ['Ada'], topics: [], preview: 'Hi' }],
      })
    }
    const result = await listCloudMeetings('token-1', fetchImpl)
    expect(auth).toBe('Bearer token-1')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.meetings[0]?.title).toBe('Sync')
  })

  test('a missing route stays a clear 404', async () => {
    const fetchImpl: typeof fetch = async () => new Response('missing', { status: 404 })
    const result = await meetingsRequest('token-1', '/api/meetings/sync/upload', { method: 'POST', body: '{}' }, fetchImpl)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toContain('404')
  })

  test('delete by desktop id posts the client id', async () => {
    let body = ''
    const fetchImpl: typeof fetch = async (_input, init) => {
      body = String(init?.body)
      return jsonResponse({ ok: true, deleted: false })
    }
    const result = await deleteCloudMeeting('token-1', { clientId: 'm-1' }, fetchImpl)
    expect(body).toContain('m-1')
    expect(result).toEqual({ ok: true, deleted: false })
  })

  test('an empty token does not call the network', async () => {
    const result = await listCloudMeetings('  ', async () => {
      throw new Error('should not fetch')
    })
    expect(result).toEqual({ ok: false, message: 'Sign in to your annotated account first.' })
  })
})
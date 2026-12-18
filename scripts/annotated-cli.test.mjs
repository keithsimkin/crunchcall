import { expect, test } from 'bun:test'
import { run } from './annotated-cli.mjs'

function io() {
  const out = []
  const err = []
  return {
    out,
    err,
    log: (line) => out.push(line),
    error: (line) => err.push(line),
  }
}

test('meetings list prints titles from the hosted API', async () => {
  const streams = io()
  const code = await run(['meetings', 'list'], { ANNOTATED_TOKEN: 'token', ANNOTATED_API_BASE: 'https://annotated.click' }, async (url, init) => {
    expect(url).toBe('https://annotated.click/api/meetings')
    expect(init.headers.authorization).toBe('Bearer token')
    return Response.json({
      ok: true,
      meetings: [{ id: 'meet_1', title: 'Product sync', status: 'ready' }],
    })
  }, streams)
  expect(code).toBe(0)
  expect(streams.out.join('\n')).toContain('Product sync')
})

test('ask prints the cloud answer', async () => {
  const streams = io()
  const code = await run(['ask', 'overlay'], { ANNOTATED_TOKEN: 'token', ANNOTATED_API_BASE: 'https://annotated.click/' }, async (url, init) => {
    expect(url).toBe('https://annotated.click/api/meetings/ask')
    expect(JSON.parse(init.body).question).toBe('overlay')
    return Response.json({ ok: true, text: 'Priya said to ship the overlay.', citations: [] })
  }, streams)
  expect(code).toBe(0)
  expect(streams.out[0]).toContain('ship the overlay')
})

test('missing token fails before a request', async () => {
  const streams = io()
  let called = false
  const code = await run(['meetings', 'list'], {}, async () => {
    called = true
    return Response.json({ ok: true, meetings: [] })
  }, streams)
  expect(code).toBe(1)
  expect(called).toBe(false)
  expect(streams.err[0]).toContain('ANNOTATED_TOKEN')
})

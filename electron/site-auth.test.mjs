import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSiteAuth } from './site-auth.cjs'

function token(email) {
  const payload = Buffer.from(JSON.stringify({ email })).toString('base64')
  return `hdr.${payload}.sig`
}

function authWith(fetchImpl) {
  const dir = mkdtempSync(join(tmpdir(), 'site-auth-'))
  const auth = createSiteAuth({
    file: join(dir, 'site-auth.json'),
    env: { VITE_SUPABASE_URL: 'https://project.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon-key' },
    siteUrl: 'https://annotated.click',
    fetch: fetchImpl,
  })
  return { auth, dir }
}

test('desktop sign-in uses the annotated magic link and verifies token_hash', async () => {
  const calls = []
  const { auth, dir } = authWith(async (url, init) => {
    const href = String(url)
    calls.push(href)
    if (href.includes('/api/auth/magic-link')) {
      const sent = JSON.parse(init.body)
      expect(sent.email).toBe('ada@annotated.click')
      expect(sent.redirectTo).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/)
      const finish = sent.redirectTo.replace(/\/callback$/, '/finish')
      queueMicrotask(() => {
        void fetch(finish, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token_hash: 'hashed', type: 'magiclink' }),
        })
      })
      return { ok: true, json: async () => ({ ok: true }) }
    }
    if (href.includes('/auth/v1/verify')) {
      const sent = JSON.parse(init.body)
      expect(sent).toEqual({ type: 'magiclink', token_hash: 'hashed' })
      expect(init.headers.apikey).toBe('anon-key')
      return {
        ok: true,
        json: async () => ({
          access_token: token('ada@annotated.click'),
          refresh_token: 'refresh',
          expires_in: 3600,
        }),
      }
    }
    return { ok: false, json: async () => ({}) }
  })

  try {
    const result = await auth.signIn('ada@annotated.click')
    expect(result).toEqual({ ok: true, email: 'ada@annotated.click' })
    expect(calls[0]).toBe('https://annotated.click/api/auth/magic-link')
    expect(auth.status().signedIn).toBe(true)
    expect(auth.status().email).toBe('ada@annotated.click')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a failed magic link returns without waiting for the browser', async () => {
  const { auth, dir } = authWith(async () => ({ ok: false, json: async () => ({}) }))
  try {
    const result = await auth.signIn('ada@annotated.click')
    expect(result.ok).toBe(false)
    expect(auth.status().signedIn).toBe(false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

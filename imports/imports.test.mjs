import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'bun:test'
import { parseProviderExport } from './providers/index.mjs'

const fixtures = join(dirname(fileURLToPath(import.meta.url)), '../fixtures/imports')

test('all provider fixtures round-trip', () => {
  for (const provider of ['fathom', 'fireflies', 'granola', 'readai']) {
    const raw = JSON.parse(readFileSync(join(fixtures, `${provider}.sample.json`), 'utf8'))
    const normalized = parseProviderExport(provider, raw)
    expect(normalized.provider).toBe(provider)
    expect(normalized.notes).toBeTruthy()
  }
})
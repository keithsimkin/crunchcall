import { expect, test } from 'bun:test'
import { hashPath, isAppHash, isEmbedDemo } from './appSurface'

test('treats #app query variants as the product surface', () => {
  expect(hashPath('#app')).toBe('#app')
  expect(hashPath('#app?demo=1')).toBe('#app')
  expect(isAppHash('#app')).toBe(true)
  expect(isAppHash('#app?embed=1')).toBe(true)
  expect(isAppHash('#overlay')).toBe(false)
})

test('detects embed demo from path or query', () => {
  expect(isEmbedDemo('/embed/demo', '')).toBe(true)
  expect(isEmbedDemo('/', '?embed=1')).toBe(true)
  expect(isEmbedDemo('/', '?embed=demo')).toBe(true)
  expect(isEmbedDemo('/', '')).toBe(false)
})

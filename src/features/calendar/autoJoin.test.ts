import { expect, test } from 'bun:test'
import { autoJoinAction, googleEventIdFromUid } from './autoJoin'

test('google event ids come from the desktop calendar uid', () => {
  expect(googleEventIdFromUid('google:you@annotated.click:evt_123')).toBe('evt_123')
  expect(googleEventIdFromUid('https://example.com/calendar.ics:1')).toBe('')
})

test('auto-join asks to connect Google only when it is missing', () => {
  expect(autoJoinAction({ desktop: false, googleConnected: false, registered: false }).label).toBe('Desktop app')
  expect(autoJoinAction({ desktop: true, googleConnected: false, registered: false }).label).toBe(
    'Connect Google for auto-join',
  )
  expect(autoJoinAction({ desktop: true, googleConnected: true, registered: false }).label).toBe('Enable auto-join')
  expect(autoJoinAction({ desktop: true, googleConnected: true, registered: true }).label).toBe('Auto-join on')
})

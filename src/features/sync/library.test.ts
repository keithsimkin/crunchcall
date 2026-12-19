import { expect, test } from 'bun:test'
import { readSyncedMeetingIds, rememberSyncedMeeting } from './library'

test('rememberSyncedMeeting keeps the newest upload first and drops duplicates', () => {
  const mem = new Map<string, string>()
  const store = {
    getItem: (key: string) => mem.get(key) ?? null,
    setItem: (key: string, value: string) => {
      mem.set(key, value)
    },
  }
  rememberSyncedMeeting('a', store)
  rememberSyncedMeeting('a', store)
  rememberSyncedMeeting('b', store)
  expect(readSyncedMeetingIds(store)).toEqual(['b', 'a'])
})

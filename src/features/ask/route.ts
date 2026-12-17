import type { AskFocus } from './context'

/** Cloud Ask covers the synced library. A local-only desk stays on the on-device writer. */
export function askRoute(input: {
  signedIn: boolean
  syncedIds: string[]
  focus: AskFocus
  taggedMeetingIds?: string[]
}): 'cloud' | 'local' {
  if (!input.signedIn) return 'local'
  const synced = new Set(input.syncedIds.filter(Boolean))
  if (!synced.size) return 'local'
  if (input.focus.page === 'live' || input.focus.page === 'dictate') return 'local'
  const tagged = (input.taggedMeetingIds ?? []).filter(Boolean)
  if (tagged.length && tagged.every((id) => !synced.has(id))) return 'local'
  if (input.focus.page === 'notes' && !synced.has(input.focus.meetingId) && !tagged.some((id) => synced.has(id))) {
    return 'local'
  }
  return 'cloud'
}

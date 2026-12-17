const KEY = 'annotated-synced-meetings'
const MAX = 500

type Store = Pick<Storage, 'getItem' | 'setItem'>

function browserStore(): Store | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage
  } catch {
    return null
  }
}

export function readSyncedMeetingIds(store: Store | null = browserStore()): string[] {
  if (!store) return []
  try {
    const parsed = JSON.parse(store.getItem(KEY) || '[]') as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(0, MAX)
  } catch {
    return []
  }
}

/** Remember a desktop meeting id after a successful cloud upload. Newest first. */
export function rememberSyncedMeeting(id: string, store: Store | null = browserStore()): void {
  const trimmed = id.trim()
  if (!trimmed || !store) return
  const next = [trimmed, ...readSyncedMeetingIds(store).filter((item) => item !== trimmed)].slice(0, MAX)
  store.setItem(KEY, JSON.stringify(next))
}

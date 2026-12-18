import type { AskPull } from './pulls'
import { desktopAccessToken } from '../../ui/desktopSiteAuth'
import { readSyncedMeetingIds } from '../sync/library'

const CLOUD_ASK_URL = 'https://annotated.click/api/meetings/ask'

export type CloudCitation = {
  meetingId: string
  clientId?: string | null
  title: string
  utteranceId?: string | null
  speaker?: string
  at?: string
  text: string
  kind: 'utterance' | 'notes' | 'meeting'
}

export type CloudAskResult =
  | { ok: true; text: string; citations: CloudCitation[]; source: string }
  | { ok: false; message: string }

export async function askCloudMeetings(
  accessToken: string,
  body: { question: string; meetingId?: string },
): Promise<CloudAskResult> {
  const token = accessToken.trim()
  if (!token) return { ok: false, message: 'Sign in to ask across your cloud meetings.' }
  let response: Response
  try {
    response = await fetch(CLOUD_ASK_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        question: body.question,
        ...(body.meetingId ? { meetingId: body.meetingId } : {}),
      }),
    })
  } catch {
    return { ok: false, message: 'Could not reach annotated.click. Check your connection and try again.' }
  }

  const payload = (await response.json().catch(() => null)) as {
    ok?: boolean
    text?: string
    source?: string
    citations?: CloudCitation[]
    reason?: string
  } | null

  if (!response.ok || !payload || payload.ok !== true || typeof payload.text !== 'string') {
    if (response.status === 401) return { ok: false, message: 'Sign in again to ask across your cloud meetings.' }
    if (response.status === 404) return { ok: false, message: 'Cloud Ask is not available yet.' }
    const reason = payload && typeof payload.reason === 'string' ? payload.reason : ''
    return { ok: false, message: reason ? `Cloud Ask failed (${reason}).` : `Cloud Ask failed (${response.status}).` }
  }

  return {
    ok: true,
    text: payload.text,
    source: typeof payload.source === 'string' ? payload.source : 'extractive',
    citations: Array.isArray(payload.citations) ? payload.citations : [],
  }
}

export function citationsToPulls(citations: CloudCitation[]): AskPull[] {
  return citations.map((item, index) => ({
    id: item.utteranceId || `${item.clientId || item.meetingId}-${index}`,
    meetingId: item.clientId || item.meetingId,
    meetingTitle: item.title,
    kind: item.kind === 'utterance' ? 'transcript' : 'notes',
    utteranceId: item.utteranceId || undefined,
    at: item.at || undefined,
    speaker: item.speaker || undefined,
    text: item.text,
  }))
}

/** Signed-in desktop session, or null when Ask should stay on this PC. */
export async function cloudAskContext(): Promise<{ accessToken: string; syncedIds: string[] } | null> {
  try {
    const token = await desktopAccessToken()
    if (!token?.ok || !token.access_token.trim()) return null
    return { accessToken: token.access_token, syncedIds: readSyncedMeetingIds() }
  } catch {
    return null
  }
}

import { SITE_URL } from '../../ui/useLicense'
import type { MeetingSyncPayload } from './types'

export const MEETING_SYNC_UPLOAD_PATH = '/api/meetings/sync/upload'

export const MEETING_SYNC_UPLOAD_URL = `${SITE_URL}${MEETING_SYNC_UPLOAD_PATH}`

export type UploadResult = { ok: true; meetingId?: string } | { ok: false; message: string }

export async function uploadMeetingSync(accessToken: string, payload: MeetingSyncPayload): Promise<UploadResult> {
  const token = accessToken.trim()
  if (!token) return { ok: false, message: 'Sign in to your annotated account first.' }

  let response: Response
  try {
    response = await fetch(MEETING_SYNC_UPLOAD_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
  } catch {
    return { ok: false, message: 'Could not reach annotated.click. Check your connection and try again.' }
  }

  if (response.status === 404) {
    return {
      ok: false,
      message: 'Cloud upload is not available yet — the server returned 404 for /api/meetings/sync/upload.',
    }
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    const trimmed = detail.trim().slice(0, 200)
    return {
      ok: false,
      message: trimmed
        ? `Upload failed (${response.status}): ${trimmed}`
        : `Upload failed (${response.status}). Try again later.`,
    }
  }

  const body = (await response.json().catch(() => null)) as { meetingId?: unknown } | null
  const meetingId = body && typeof body.meetingId === 'string' ? body.meetingId : undefined
  return { ok: true, meetingId }
}
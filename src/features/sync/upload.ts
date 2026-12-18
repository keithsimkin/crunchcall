import { readMeetingBundle } from '../desk/store'
import { desktopAccessToken } from '../../ui/desktopSiteAuth'
import { meetingsRequest } from './api'
import { buildMeetingSyncPayload } from './buildPayload'
import { rememberSyncedMeeting } from './library'
import type { MeetingSyncPayload } from './types'

export const MEETING_SYNC_UPLOAD_PATH = '/api/meetings/sync/upload'

export type UploadResult = { ok: true; meetingId?: string } | { ok: false; message: string }

export async function uploadMeetingSync(accessToken: string, payload: MeetingSyncPayload): Promise<UploadResult> {
  const result = await meetingsRequest(accessToken, MEETING_SYNC_UPLOAD_PATH, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  if (!result.ok) {
    if (result.message.includes('404')) {
      return {
        ok: false,
        message: 'Cloud upload is not available yet — the server returned 404 for /api/meetings/sync/upload.',
      }
    }
    return result
  }
  const body = result.body as { meetingId?: unknown } | null
  if (payload.meeting.id) rememberSyncedMeeting(payload.meeting.id)
  return { ok: true, meetingId: typeof body?.meetingId === 'string' ? body.meetingId : undefined }
}

/** Upload one finished local meeting when “save to cloud” is on. */
export async function uploadFinishedMeeting(meetingId: string): Promise<UploadResult> {
  const session = await desktopAccessToken()
  if (!session) return { ok: false, message: 'Sign in to your annotated account first.' }
  const bundle = await readMeetingBundle(meetingId)
  if (!bundle || bundle.meeting.status === 'live' || bundle.meeting.status === 'processing') {
    return { ok: false, message: 'No finished meeting on this PC yet.' }
  }
  return uploadMeetingSync(
    session.access_token,
    buildMeetingSyncPayload(bundle.meeting, bundle.notes, bundle.utterances, bundle.actions),
  )
}
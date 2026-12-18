const SITE_URL = 'https://annotated.click'

export const BOT_SCHEDULE_PATH = '/api/bot/schedule'

export const BOT_SCHEDULE_URL = `${SITE_URL}${BOT_SCHEDULE_PATH}`

export type MeetingPlatform = 'meet' | 'zoom' | 'teams'

export type ScheduleBotResult =
  | { ok: true; jobId: string; recallBotId: string; meetingId: string; status: string }
  | { ok: false; message: string }

/** Keep host rules aligned with `meetingPlatform` in supabase/functions/bot/recall.mjs. */
export function meetingLinkPlatform(url: string): MeetingPlatform | '' {
  const trimmed = url.trim()
  if (!trimmed || trimmed.length > 4096) return ''
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return ''
  }
  if (parsed.protocol !== 'https:') return ''
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '')
  if (host === 'meet.google.com') return 'meet'
  if (
    host === 'zoom.us' ||
    host.endsWith('.zoom.us') ||
    host === 'zoom.com' ||
    host.endsWith('.zoom.com') ||
    host === 'zoomgov.com' ||
    host.endsWith('.zoomgov.com')
  ) {
    return 'zoom'
  }
  if (
    host === 'teams.microsoft.com' ||
    host.endsWith('.teams.microsoft.com') ||
    host === 'teams.live.com' ||
    host.endsWith('.teams.live.com')
  ) {
    return 'teams'
  }
  return ''
}

function messageForStatus(status: number, reason: string) {
  if (status === 401) return 'Sign in to your annotated account first.'
  if (status === 403) return 'A Pro subscription is required to send a meeting bot.'
  if (status === 400) return 'Paste a Google Meet, Zoom, or Teams link.'
  if (status === 503 && reason === 'unconfigured') return 'Meeting bot is not configured yet.'
  if (status === 503 && reason === 'pool_exhausted') return 'Meeting bots are busy. Try again in a minute.'
  if (status === 502) return 'Could not schedule the meeting bot. Try again.'
  return `Could not schedule the meeting bot (${status}). Try again later.`
}

export async function scheduleMeetingBot(accessToken: string, meetingUrl: string): Promise<ScheduleBotResult> {
  const token = accessToken.trim()
  if (!token) return { ok: false, message: 'Sign in to your annotated account first.' }
  const link = meetingUrl.trim()
  if (!meetingLinkPlatform(link)) return { ok: false, message: 'Paste a Google Meet, Zoom, or Teams link.' }

  let response: Response
  try {
    response = await fetch(BOT_SCHEDULE_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ meetingUrl: link }),
    })
  } catch {
    return { ok: false, message: 'Could not reach annotated.click. Check your connection and try again.' }
  }

  const payload = await response.json().catch(() => null)
  const reason = payload && typeof payload.reason === 'string' ? payload.reason : ''
  if (!response.ok || !payload || payload.ok !== true) {
    return { ok: false, message: messageForStatus(response.status, reason) }
  }

  return {
    ok: true,
    jobId: typeof payload.jobId === 'string' ? payload.jobId : '',
    recallBotId: typeof payload.recallBotId === 'string' ? payload.recallBotId : '',
    meetingId: typeof payload.meetingId === 'string' ? payload.meetingId : '',
    status: typeof payload.status === 'string' ? payload.status : 'scheduled',
  }
}

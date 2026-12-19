import { authConfig, readSession } from '../../ui/siteAuth'
import { addLocalBotJob, updateLocalBotJob } from '../desk/localExtras'

export type CloudScheduleBotResult =
  | { ok: true; botId?: string; localId: string; message: string }
  | { ok: false; localId: string; message: string }

/**
 * Schedule the optional cloud bot for a meeting URL.
 * Posts to the Supabase `bot` function when a session/config is available;
 * otherwise records a pending local job so the intent is not lost and the
 * user sees exactly what is missing.
 */
export async function scheduleCloudBot(meetingUrl: string, title: string): Promise<CloudScheduleBotResult> {
  const url = meetingUrl.trim()
  const jobs = addLocalBotJob({ url, title: title.trim(), status: 'pending' })
  const localId = jobs[0]?.id ?? ''
  if (!/^https:\/\//i.test(url) && !/^http:\/\//i.test(url)) {
    return { ok: false, localId, message: 'Paste a full meeting link (https://…).' }
  }
  const { url: base, anonKey } = authConfig()
  let token = readSession()?.access_token ?? ''
  if (!token && typeof window !== 'undefined' && window.crunchcall?.siteAuthToken) {
    try {
      const status = await window.crunchcall.siteAuthToken()
      if (status.ok) token = status.access_token
    } catch {
      token = ''
    }
  }
  if (!base || !anonKey) {
    updateLocalBotJob(localId, { status: 'needs-account' })
    return {
      ok: false,
      localId,
      message: 'Cloud bot needs an annotated account. Sign in on the web (annotated.click/account), then schedule again.',
    }
  }
  try {
    const response = await fetch(`${base}/functions/v1/bot/api/bot/schedule`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: anonKey,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ meetingUrl: url, title: title.trim() || undefined }),
    })
    const payload = (await response.json().catch(() => null)) as { ok?: boolean; jobId?: string; reason?: string; message?: string } | null
    if (!response.ok || !payload?.ok) {
      updateLocalBotJob(localId, { status: 'failed' })
      return {
        ok: false,
        localId,
        message:
          payload?.reason === 'unconfigured'
            ? 'The meeting bot is not configured on the server yet (RECALL_API_KEY). Desktop capture still works.'
            : (payload?.message ?? `Bot scheduling failed (HTTP ${response.status}).`),
      }
    }
    updateLocalBotJob(localId, { status: 'scheduled', botId: payload.jobId })
    return { ok: true, botId: payload.jobId, localId, message: 'Bot scheduled. It will join at the meeting time and notes will appear in your synced library.' }
  } catch (error) {
    updateLocalBotJob(localId, { status: 'failed' })
    return { ok: false, localId, message: error instanceof Error ? error.message : 'Could not reach the bot service.' }
  }
}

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

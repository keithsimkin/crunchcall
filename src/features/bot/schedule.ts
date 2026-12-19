import { authConfig, readSession } from '../../ui/siteAuth'
import { addLocalBotJob, updateLocalBotJob } from '../desk/localExtras'

export type ScheduleBotResult =
  | { ok: true; botId?: string; localId: string; message: string }
  | { ok: false; localId: string; message: string }

/**
 * Schedule the optional cloud bot for a meeting URL.
 * Posts to the Supabase `bot` function when a session/config is available;
 * otherwise records a pending local job so the intent is not lost and the
 * user sees exactly what is missing.
 */
export async function scheduleCloudBot(meetingUrl: string, title: string): Promise<ScheduleBotResult> {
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

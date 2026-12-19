import { verifyDodoSignature } from '../../../licensing/dodo.mjs'

const DEFAULT_API_BASE = 'https://api.recall.ai/api/v1'
const MAX_UTTERANCES = 5000
const MAX_UTTERANCE_CHARS = 8000

export function recallApiRoot(baseUrl) {
  const trimmed = String(baseUrl || DEFAULT_API_BASE).replace(/\/+$/, '')
  return trimmed || DEFAULT_API_BASE
}

export function validMeetingUrl(url) {
  if (typeof url !== 'string' || url.length > 4096) return false
  try {
    const parsed = new URL(url.trim())
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

/** Google Meet, Zoom, or Teams. Empty when the link is not one of those. */
export function meetingPlatform(url) {
  if (!validMeetingUrl(url)) return ''
  let parsed
  try {
    parsed = new URL(url.trim())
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

export function meetingTitle(platform) {
  if (platform === 'meet') return 'Google Meet'
  if (platform === 'zoom') return 'Zoom'
  if (platform === 'teams') return 'Teams'
  return 'Meeting'
}

function bareCode(code) {
  return String(code || '')
    .trim()
    .toLowerCase()
    .replace(/^bot\./, '')
}

/** Cloud meeting status for a Recall bot status code. Empty when the meeting row should stay as-is. */
export function meetingStatusForBotCode(code) {
  const value = bareCode(code)
  if (!value || value === 'bot.status_change') return ''
  if (value === 'fatal' || value.endsWith('.fatal')) return 'failed'
  if (value === 'done' || value === 'analysis_done' || value === 'transcript.done' || value === 'call_ended') {
    return 'processing'
  }
  if (value === 'in_call' || value.startsWith('in_call')) return 'live'
  if (value === 'joining' || value.startsWith('joining') || value === 'in_waiting_room') return 'live'
  return ''
}

/** True when the recording is finished and a transcript should be pulled or requested. */
export function shouldPullTranscript(code, eventName) {
  const values = [code, eventName].map(bareCode)
  return values.some((value) => value === 'done' || value === 'analysis_done' || value === 'transcript.done')
}

function isRecallHost(url) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return host === 'recall.ai' || host.endsWith('.recall.ai')
  } catch {
    return false
  }
}

function transcriptRows(payload) {
  if (Array.isArray(payload)) return payload
  if (!payload || typeof payload !== 'object') return []
  if (Array.isArray(payload.results)) return payload.results
  if (Array.isArray(payload.utterances)) return payload.utterances
  if (Array.isArray(payload.transcript)) return payload.transcript
  return null
}

function speakerName(row) {
  if (typeof row.speaker === 'string' && row.speaker.trim()) return row.speaker.trim().slice(0, 200)
  const participant = row.participant
  if (participant && typeof participant.name === 'string' && participant.name.trim()) {
    return participant.name.trim().slice(0, 200)
  }
  if (typeof row.speaker_name === 'string' && row.speaker_name.trim()) return row.speaker_name.trim().slice(0, 200)
  return 'Speaker'
}

function timestampMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value >= 1e11 ? Math.round(value) : Math.round(value * 1000)
  }
  if (value && typeof value === 'object') {
    if (typeof value.relative === 'number' && Number.isFinite(value.relative)) return Math.round(value.relative * 1000)
    if (typeof value.absolute === 'string') {
      const parsed = Date.parse(value.absolute)
      return Number.isNaN(parsed) ? null : parsed
    }
  }
  return null
}

function utteranceText(row) {
  if (Array.isArray(row.words)) {
    const parts = row.words
      .map((word) => {
        if (typeof word === 'string') return word
        if (word && typeof word.text === 'string') return word.text
        return ''
      })
      .filter(Boolean)
    if (!parts.length) return { text: '', startedAt: null, endedAt: null }
    const joined = parts.some((part) => /^\s/.test(part)) ? parts.join('') : parts.join(' ')
    const first = row.words[0]
    const last = row.words[row.words.length - 1]
    return {
      text: joined.replace(/\s+/g, ' ').trim().slice(0, MAX_UTTERANCE_CHARS),
      startedAt: timestampMs(first && (first.start_timestamp ?? first.start)),
      endedAt: timestampMs(last && (last.end_timestamp ?? last.end)),
    }
  }
  if (typeof row.text === 'string') {
    return {
      text: row.text.replace(/\s+/g, ' ').trim().slice(0, MAX_UTTERANCE_CHARS),
      startedAt: timestampMs(row.start_timestamp ?? row.started_at ?? row.start),
      endedAt: timestampMs(row.end_timestamp ?? row.ended_at ?? row.end),
    }
  }
  return { text: '', startedAt: null, endedAt: null }
}

export function normalizeRecallTranscript(payload) {
  const rows = transcriptRows(payload)
  if (!rows) return []
  const utterances = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const spoken = utteranceText(row)
    if (!spoken.text) continue
    utterances.push({
      speaker: speakerName(row),
      text: spoken.text,
      startedAt: spoken.startedAt,
      endedAt: spoken.endedAt,
      seq: utterances.length,
      clientId: `recall-${String(utterances.length).padStart(4, '0')}`,
    })
    if (utterances.length >= MAX_UTTERANCES) break
  }
  return utterances
}

export function transcriptDownloadUrl(bot) {
  const recordings = bot && Array.isArray(bot.recordings) ? bot.recordings : []
  for (const recording of recordings) {
    const shortcut = recording && recording.media_shortcuts && recording.media_shortcuts.transcript
    if (!shortcut || !shortcut.data || typeof shortcut.data.download_url !== 'string') continue
    const status = shortcut.status && typeof shortcut.status.code === 'string' ? shortcut.status.code : ''
    if (status && status !== 'done') continue
    return shortcut.data.download_url
  }
  return ''
}

export function recordingIdFromBot(bot) {
  const recordings = bot && Array.isArray(bot.recordings) ? bot.recordings : []
  const row = recordings.find((item) => item && typeof item.id === 'string' && item.id)
  return row ? row.id : ''
}

async function recallJson(fetchFn, url, { apiKey, method, body }) {
  const headers = { Accept: 'application/json' }
  if (apiKey && isRecallHost(url)) headers.Authorization = `Token ${apiKey}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetchFn(url, {
    method: method || 'GET',
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const payload = await response.json().catch(() => null)
  return { ok: response.ok, status: response.status, payload }
}

export function createRecallClient({ apiKey, baseUrl, fetchImpl }) {
  const root = recallApiRoot(baseUrl)
  const fetchFn = fetchImpl || fetch

  async function request(path, init) {
    return recallJson(fetchFn, `${root}${path}`, {
      apiKey,
      method: init && init.method,
      body: init && init.body,
    })
  }

  return {
    async scheduleBot({ meetingUrl, metadata }) {
      const response = await request('/bot/', {
        method: 'POST',
        body: {
          meeting_url: meetingUrl,
          bot_name: 'Annotated',
          metadata: metadata && typeof metadata === 'object' ? metadata : {},
          recording_config: {
            transcript: {
              provider: {
                recallai_streaming: {
                  mode: 'prioritize_accuracy',
                  language_code: 'en',
                },
              },
            },
          },
        },
      })
      if (!response.ok) {
        const error = new Error('recall')
        error.status = response.status
        error.payload = response.payload
        throw error
      }
      const botId = response.payload && typeof response.payload.id === 'string' ? response.payload.id : ''
      if (!botId) {
        const error = new Error('recall')
        error.reason = 'invalid'
        throw error
      }
      return { botId, raw: response.payload }
    },

    async fetchTranscript(botId) {
      const id = encodeURIComponent(botId)
      const direct = await request(`/bot/${id}/transcript/`)
      if (direct.ok && transcriptRows(direct.payload)) {
        return { ready: true, utterances: normalizeRecallTranscript(direct.payload), recordingId: '' }
      }
      if (!direct.ok && direct.status !== 404 && direct.status !== 405) {
        const error = new Error('recall')
        error.status = direct.status
        throw error
      }
      const bot = await request(`/bot/${id}/`)
      if (!bot.ok) {
        const error = new Error('recall')
        error.status = bot.status
        throw error
      }
      const recordingId = recordingIdFromBot(bot.payload)
      const download = transcriptDownloadUrl(bot.payload)
      if (!download) return { ready: false, utterances: [], recordingId }
      const file = await recallJson(fetchFn, download, { apiKey, method: 'GET' })
      if (!file.ok) {
        const error = new Error('recall')
        error.status = file.status
        throw error
      }
      if (!transcriptRows(file.payload)) return { ready: false, utterances: [], recordingId }
      return { ready: true, utterances: normalizeRecallTranscript(file.payload), recordingId }
    },

    async createAsyncTranscript(recordingId) {
      const response = await request(`/recording/${encodeURIComponent(recordingId)}/create_transcript/`, {
        method: 'POST',
        body: {
          provider: { recallai_async: { language_code: 'auto' } },
          diarization: { use_separate_streams_when_available: true },
        },
      })
      if (response.ok || response.status === 400 || response.status === 409) return { ok: true, pending: true }
      const error = new Error('recall')
      error.status = response.status
      throw error
    },

    async getBot(botId) {
      const response = await fetchFn(`${root}/bot/${encodeURIComponent(botId)}/`, {
        headers: {
          Authorization: `Token ${apiKey}`,
          Accept: 'application/json',
        },
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        const error = new Error('recall')
        error.status = response.status
        error.payload = payload
        throw error
      }
      return payload
    },

    async getTranscript(botId) {
      const response = await fetchFn(`${root}/bot/${encodeURIComponent(botId)}/transcript/`, {
        headers: {
          Authorization: `Token ${apiKey}`,
          Accept: 'application/json',
        },
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        const error = new Error('recall')
        error.status = response.status
        error.payload = payload
        throw error
      }
      return payload
    },
  }
}

/** Recall lifecycle codes that mean the recording/transcript is final. */
export function isTerminalBotCode(code) {
  const value = String(code || '').toLowerCase()
  return value.includes('done') || value.includes('complete')
}

function toMs(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  // Relative seconds for any realistic meeting; epoch-ms values pass through.
  return value >= 1_000_000 ? Math.round(value) : Math.round(value * 1000)
}

function speakerOf(segment) {
  if (!segment || typeof segment !== 'object') return 'Unknown'
  const direct =
    segment.speaker_name || segment.speaker || segment.participant_name || null
  if (typeof direct === 'string' && direct.trim()) return direct.trim()
  const participant = segment.participant
  if (participant && typeof participant === 'object' && typeof participant.name === 'string' && participant.name.trim()) {
    return participant.name.trim()
  }
  const id = segment.speaker_id ?? segment.participant_id ?? null
  if (id != null && String(id).trim()) return `Speaker ${id}`
  return 'Unknown'
}

function segmentText(segment) {
  if (!segment || typeof segment !== 'object') return ''
  if (typeof segment.text === 'string' && segment.text.trim()) return segment.text.trim()
  if (Array.isArray(segment.words) && segment.words.length) {
    return segment.words
      .map((word) => (word && typeof word.text === 'string' ? word.text : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
  }
  return ''
}

function segmentTimes(segment) {
  const startRaw =
    segment.start_time ??
    segment.startTime ??
    segment.start ??
    (segment.timestamp && typeof segment.timestamp === 'object' ? segment.timestamp.relative : null) ??
    segment.startMs
  const endRaw = segment.end_time ?? segment.endTime ?? segment.end ?? segment.endMs
  const startMs = typeof segment.startMs === 'number' ? Math.round(segment.startMs) : toMs(startRaw)
  const endMs = typeof segment.endMs === 'number' ? Math.round(segment.endMs) : toMs(endRaw)
  return { startMs, endMs }
}

/**
 * Parse a Recall transcript payload into utterances, tolerating the shapes
 * Recall and its transcription providers return (segments, utterances, or a
 * flat word stream grouped by speaker).
 * @returns {{ speaker: string, text: string, startMs: number|null, endMs: number|null }[]}
 */
export function parseRecallTranscript(payload) {
  if (!payload || typeof payload !== 'object') return []
  const candidates = [
    payload.transcript && Array.isArray(payload.transcript.segments) ? payload.transcript.segments : null,
    Array.isArray(payload.segments) ? payload.segments : null,
    Array.isArray(payload.transcript) ? payload.transcript : null,
    Array.isArray(payload.utterances) ? payload.utterances : null,
    payload.transcript && Array.isArray(payload.transcript.utterances) ? payload.transcript.utterances : null,
  ].filter(Boolean)

  if (candidates.length) {
    return candidates[0]
      .map((segment) => {
        const text = segmentText(segment)
        if (!text) return null
        const { startMs, endMs } = segmentTimes(segment || {})
        return { speaker: speakerOf(segment), text, startMs, endMs }
      })
      .filter(Boolean)
  }

  const words = Array.isArray(payload.words)
    ? payload.words
    : payload.transcript && Array.isArray(payload.transcript.words)
      ? payload.transcript.words
      : null
  if (words && words.length) {
    const out = []
    for (const word of words) {
      if (!word || typeof word.text !== 'string' || !word.text.trim()) continue
      const speaker = speakerOf(word)
      const last = out[out.length - 1]
      if (last && last.speaker === speaker) {
        last.text += ` ${word.text.trim()}`
        const endMs = segmentTimes(word).endMs
        if (endMs != null) last.endMs = endMs
      } else {
        const { startMs, endMs } = segmentTimes(word)
        out.push({ speaker, text: word.text.trim(), startMs, endMs })
      }
    }
    return out
  }

  return []
}

export async function verifyRecallWebhook(rawBody, request, secret, nowSeconds) {
  const headers = {
    id: request.headers.get('svix-id') || '',
    timestamp: request.headers.get('svix-timestamp') || '',
    signature: request.headers.get('svix-signature') || '',
  }
  return verifyDodoSignature(rawBody, headers, secret, nowSeconds)
}

export function parseRecallStatusWebhook(rawBody) {
  if (typeof rawBody !== 'string' || !rawBody) return { ok: false, reason: 'body' }
  let event
  try {
    event = JSON.parse(rawBody)
  } catch {
    return { ok: false, reason: 'body' }
  }
  if (!event || typeof event !== 'object') return { ok: false, reason: 'body' }
  const name = typeof event.event === 'string' ? event.event : ''
  const data = event.data && typeof event.data === 'object' ? event.data : null
  if (!data) return { ok: false, reason: 'bot' }
  const nestedBot = data.bot && typeof data.bot === 'object' ? data.bot : null
  const botId =
    nestedBot && typeof nestedBot.id === 'string'
      ? nestedBot.id
      : typeof data.bot_id === 'string'
        ? data.bot_id
        : ''
  const status =
    data.data && typeof data.data === 'object'
      ? data.data
      : data.status && typeof data.status === 'object'
        ? data.status
        : null
  const code = status && typeof status.code === 'string' ? status.code : name && name !== 'bot.status_change' ? name : ''
  const subCode =
    status && (status.sub_code === null || typeof status.sub_code === 'string') ? status.sub_code : null
  const updatedAt =
    status && typeof status.updated_at === 'string'
      ? status.updated_at
      : status && typeof status.created_at === 'string'
        ? status.created_at
        : ''
  if (!botId || !code) return { ok: false, reason: 'bot' }
  return { ok: true, botId, code, subCode, updatedAt, event: name }
}

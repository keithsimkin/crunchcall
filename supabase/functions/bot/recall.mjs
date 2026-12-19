import { verifyDodoSignature } from '../../../licensing/dodo.mjs'

const DEFAULT_API_BASE = 'https://api.recall.ai/api/v1'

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

export function createRecallClient({ apiKey, baseUrl, fetchImpl }) {
  const root = recallApiRoot(baseUrl)
  const fetchFn = fetchImpl || fetch

  return {
    async scheduleBot({ meetingUrl, metadata }) {
      const response = await fetchFn(`${root}/bot/`, {
        method: 'POST',
        headers: {
          Authorization: `Token ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          meeting_url: meetingUrl,
          bot_name: 'Annotated',
          metadata: metadata && typeof metadata === 'object' ? metadata : {},
        }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        const error = new Error('recall')
        error.status = response.status
        error.payload = payload
        throw error
      }
      const botId = payload && typeof payload.id === 'string' ? payload.id : ''
      if (!botId) {
        const error = new Error('recall')
        error.reason = 'invalid'
        throw error
      }
      return { botId, raw: payload }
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
  const bot = event.data && event.data.bot
  const status = event.data && event.data.data
  const botId = bot && typeof bot.id === 'string' ? bot.id : ''
  const code = status && typeof status.code === 'string' ? status.code : name || 'unknown'
  const subCode =
    status && (status.sub_code === null || typeof status.sub_code === 'string') ? status.sub_code : null
  const updatedAt = status && typeof status.updated_at === 'string' ? status.updated_at : ''
  if (!botId) return { ok: false, reason: 'bot' }
  return { ok: true, botId, code, subCode, updatedAt, event: name }
}
/**
 * Cloud notes + Ask.
 * NOTES_WRITER_SYSTEM matches src/features/notes/writerPrompt.ts.
 * CLOUD_ASK_SYSTEM starts with src/features/ask/system.ts (ASK_SYSTEM).
 */

export const NOTES_WRITER_SYSTEM =
  'You write meeting notes. Return only JSON with keys summary, takeaways, actions, markdown. actions items have text, owner, due. Use null when owner or due is unknown. Do not invent facts.'

export const CLOUD_ASK_SYSTEM = [
  'You are annotated’s in-app assistant.',
  'Answer only from the CONTEXT the user already has in the app (meetings, notes, actions, projects, calendar, dictations).',
  'When SKILL, TAGGED MEETINGS, TAGGED PROJECTS, or TAGGED PEOPLE is present, answer from that scope first and follow the skill.',
  'Otherwise prefer the FOCUS section; use RELATED and CORPUS only when needed.',
  'Be concise. Name the meeting or project when you cite a fact.',
  'If the context does not contain the answer, say you do not see it in their notes.',
  'Do not invent owners, dates, or quotes.',
  'Cite the meeting title for every fact you use. The CONTEXT block is the only source.',
].join(' ')

const ACTION = /\b(i will|i'll|we'll|we will|will|action|next step|own(?:s|er)?)\b/i
const TAKE = /\b(decided|agree|agreed|ship|send|deadline|next|lock|move)\b/i
const DUE = /\b(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{1,2}\/\d{1,2})\b/i

const STOP = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'what', 'who', 'how', 'when', 'where', 'from', 'your',
  'about', 'into', 'are', 'was', 'were', 'did', 'does', 'have', 'has', 'you', 'our', 'not', 'but',
  'can', 'could', 'would', 'should', 'just', 'like', 'any', 'all', 'its', 'their', 'them', 'then',
  'than', 'out', 'get', 'got', 'let', 'ask', 'say', 'said', 'tell', 'told', 'meeting', 'meetings',
  'notes', 'note',
])

function clip(text, max) {
  const trimmed = String(text || '').trim()
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 1).trimEnd()}…`
}

function unique(values) {
  const seen = new Set()
  const out = []
  for (const value of values) {
    const key = value.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(value)
  }
  return out
}

export function renderMarkdown(title, summary, takeaways, actions, lines) {
  const take = takeaways.length ? takeaways.map((item) => `- ${item}`).join('\n') : '- None yet.'
  const next = actions.length
    ? actions.map((action) => `- [ ] ${action.text} — ${action.owner ?? 'Unassigned'} — ${action.due ?? 'No date'}`).join('\n')
    : '- None yet.'
  const transcript = lines.length ? lines.map((line) => `- ${line.speaker}: ${line.text}`).join('\n') : '- None yet.'
  return `# ${title}

${summary}

## Takeaways

${take}

## Next steps

${next}

## Transcript

${transcript}`
}

/** Extractive notes, same cues as src/features/notes/draft.ts. */
export function draftFromLines(lines, title = 'Meeting') {
  const cleaned = (lines || [])
    .map((line) => ({ speaker: String(line.speaker || '').trim() || 'Speaker', text: String(line.text || '').trim() }))
    .filter((line) => line.text)
  if (!cleaned.length) {
    return {
      summary: 'Nothing was captured.',
      takeaways: [],
      actions: [],
      markdown: `# ${title}\n\nNothing was captured.`,
    }
  }
  const summary = clip(cleaned.map((line) => line.text).join(' '), 420)
  const takeaways = unique(cleaned.filter((line) => TAKE.test(line.text)).map((line) => line.text)).slice(0, 5)
  const seen = new Set()
  const actions = []
  for (const line of cleaned) {
    if (!ACTION.test(line.text)) continue
    const key = line.text.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    actions.push({
      text: line.text,
      owner: line.speaker.toLowerCase() === 'room' ? null : line.speaker,
      due: DUE.exec(line.text)?.[0] ?? null,
    })
    if (actions.length >= 8) break
  }
  return { summary, takeaways, actions, markdown: renderMarkdown(title, summary, takeaways, actions, cleaned) }
}

export function parseWriterNotes(text, fallback, title = 'Meeting') {
  const start = String(text || '').indexOf('{')
  const end = String(text || '').lastIndexOf('}')
  if (start < 0 || end <= start) return fallback
  try {
    const parsed = JSON.parse(text.slice(start, end + 1))
    const summary = typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim() : fallback.summary
    const takeaways = Array.isArray(parsed.takeaways)
      ? parsed.takeaways.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
      : fallback.takeaways
    const actions = Array.isArray(parsed.actions)
      ? parsed.actions
          .map((item) => {
            if (!item || typeof item !== 'object') return null
            const actionText = typeof item.text === 'string' ? item.text.trim() : ''
            if (!actionText) return null
            return {
              text: actionText,
              owner: typeof item.owner === 'string' && item.owner.trim() ? item.owner.trim() : null,
              due: typeof item.due === 'string' && item.due.trim() ? item.due.trim() : null,
            }
          })
          .filter(Boolean)
      : fallback.actions
    const markdown =
      typeof parsed.markdown === 'string' && parsed.markdown.trim()
        ? parsed.markdown.trim()
        : renderMarkdown(title, summary, takeaways, actions, [])
    return { summary, takeaways, actions, markdown }
  } catch {
    return fallback
  }
}

export function linesFromUtterances(utterances) {
  return (Array.isArray(utterances) ? utterances : [])
    .map((line) => ({
      id: line && (line.id || line.client_id) ? String(line.id || line.client_id) : '',
      speaker: line && line.speaker ? String(line.speaker) : 'Speaker',
      text: line && line.text ? String(line.text) : '',
      at: line && (line.at || line.at_label) ? String(line.at || line.at_label) : '',
    }))
    .filter((line) => line.text.trim())
}

function envString(env, name) {
  const value = env && typeof env[name] === 'string' ? env[name].trim() : ''
  return value
}

/**
 * Request `apiKey` (per-call BYOK, not stored) wins, then org `WRITER_API_KEY`, then hosted `ANNOTATED_WRITER_API_KEY`.
 * Returns null when no key is configured (callers use the extractive draft).
 */
export function resolveWriter(env, requestKey) {
  const byok = typeof requestKey === 'string' ? requestKey.trim() : ''
  const orgKey = envString(env, 'WRITER_API_KEY')
  const hostedKey = envString(env, 'ANNOTATED_WRITER_API_KEY')
  const key = byok || orgKey || hostedKey
  if (!key) return null
  const mode = byok || orgKey ? 'byok' : 'hosted'
  const baseUrl =
    (mode === 'hosted' ? envString(env, 'ANNOTATED_WRITER_BASE_URL') : envString(env, 'WRITER_BASE_URL')) ||
    envString(env, 'ANNOTATED_WRITER_BASE_URL') ||
    'https://api.openai.com/v1'
  const model =
    (mode === 'hosted' ? envString(env, 'ANNOTATED_WRITER_MODEL') : envString(env, 'WRITER_MODEL')) ||
    envString(env, 'ANNOTATED_WRITER_MODEL') ||
    'gpt-4.1-mini'
  return { mode, apiKey: key, baseUrl: baseUrl.replace(/\/$/, ''), model }
}

export async function completeChat({ fetchImpl, config, system, prompt }) {
  const fetchFn = fetchImpl || fetch
  const url = `${config.baseUrl}/chat/completions`
  let response
  try {
    response = await fetchFn(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: String(prompt || '').slice(0, 24000) },
        ],
      }),
    })
  } catch {
    return { ok: false, reason: 'network' }
  }
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload) return { ok: false, reason: 'writer' }
  const text = payload.choices && payload.choices[0] && payload.choices[0].message && payload.choices[0].message.content
  if (typeof text !== 'string' || !text.trim()) return { ok: false, reason: 'empty' }
  return { ok: true, text }
}

export function shouldGenerateNotes(payload) {
  const meeting = payload && payload.meeting && typeof payload.meeting === 'object' ? payload.meeting : {}
  if (meeting.status !== 'ready') return false
  if (payload && payload.generateNotes === true) return true
  const notes = payload && payload.notes
  if (!notes || typeof notes !== 'object') return true
  const summary = typeof notes.summary === 'string' ? notes.summary.trim() : ''
  return summary.length === 0
}

export async function generateMeetingNotes(store, meetingId, env, body, fetchImpl) {
  const bundle = await store.getMeeting(meetingId)
  if (!bundle) return { ok: false, reason: 'not_found' }
  if (!bundle.meeting || bundle.meeting.status !== 'ready') return { ok: false, reason: 'not_ready' }
  const lines = linesFromUtterances(bundle.utterances)
  if (!lines.length) return { ok: false, reason: 'empty' }
  const title = (bundle.meeting.title || 'Meeting').trim() || 'Meeting'
  const fallback = draftFromLines(lines, title)
  const config = resolveWriter(env, body && body.apiKey)
  let draft = fallback
  let mode = 'extractive'
  let model = 'extractive'
  if (config) {
    const spoken = lines.map((line) => `${line.speaker}: ${line.text}`).join('\n')
    const result = await completeChat({
      fetchImpl,
      config,
      system: NOTES_WRITER_SYSTEM,
      prompt: spoken,
    })
    if (result.ok) {
      draft = parseWriterNotes(result.text, fallback, title)
      mode = config.mode
      model = config.model
    }
  }
  await store.replaceChildren(meetingId, {
    notes: {
      summary: draft.summary,
      takeaways: draft.takeaways,
      markdown: draft.markdown,
      ask: [],
    },
    actionItems: draft.actions.map((action) => ({
      text: action.text,
      owner: action.owner,
      due: action.due,
    })),
  })
  return { ok: true, mode, model, summary: draft.summary }
}

function tokenize(query) {
  return [
    ...new Set(
      String(query || '')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .map((token) => token.trim())
        .filter((token) => token.length > 2 && !STOP.has(token)),
    ),
  ]
}

function scoreText(text, words) {
  const hay = text.toLowerCase()
  let score = 0
  for (const word of words) {
    if (hay.includes(word)) score += 1
  }
  return score
}

/** In-memory stand-in for Postgres FTS. `records` are { meeting, notes, utterances }. */
export function searchCorpus(records, query, limit = 8) {
  const words = tokenize(query)
  if (!words.length) return []
  const hits = []
  for (const record of records || []) {
    const meeting = record.meeting || {}
    for (const line of record.utterances || []) {
      const text = String(line.text || '')
      const speaker = String(line.speaker || '')
      const score = scoreText(`${speaker} ${text}`, words)
      if (!score) continue
      hits.push({
        meetingId: meeting.id,
        clientId: meeting.client_id || null,
        title: meeting.title || '',
        utteranceId: line.id || null,
        speaker,
        at: line.at || line.at_label || '',
        text: clip(text, 500),
        kind: 'utterance',
        rank: score + (words.some((word) => speaker.toLowerCase().includes(word)) ? 0.5 : 0),
      })
    }
    const summary = record.notes && typeof record.notes.summary === 'string' ? record.notes.summary : ''
    if (summary && scoreText(summary, words)) {
      hits.push({
        meetingId: meeting.id,
        clientId: meeting.client_id || null,
        title: meeting.title || '',
        utteranceId: null,
        speaker: '',
        at: '',
        text: clip(summary, 500),
        kind: 'notes',
        rank: scoreText(summary, words),
      })
    }
    const title = `${meeting.title || ''} ${meeting.preview || ''}`
    if (scoreText(title, words)) {
      hits.push({
        meetingId: meeting.id,
        clientId: meeting.client_id || null,
        title: meeting.title || '',
        utteranceId: null,
        speaker: '',
        at: '',
        text: clip(meeting.title || '', 500),
        kind: 'meeting',
        rank: scoreText(title, words) * 0.6,
      })
    }
  }
  hits.sort((a, b) => b.rank - a.rank)
  return hits.slice(0, limit).map((hit) => ({
    meetingId: hit.meetingId,
    clientId: hit.clientId,
    title: hit.title,
    utteranceId: hit.utteranceId,
    speaker: hit.speaker,
    at: hit.at,
    text: hit.text,
    kind: hit.kind,
  }))
}

export function mapCitation(row) {
  return {
    meetingId: row.meeting_id || row.meetingId,
    clientId: row.client_id || row.clientId || null,
    title: row.title || '',
    utteranceId: row.utterance_id || row.utteranceId || null,
    speaker: row.speaker || '',
    at: row.at_label || row.at || '',
    text: row.snippet || row.text || '',
    kind: row.kind === 'notes' || row.kind === 'meeting' ? row.kind : 'utterance',
  }
}

export function buildAskPrompt(question, citations) {
  const lines = (citations || []).map((hit, index) => {
    const who = hit.speaker ? `${hit.speaker}: ` : ''
    const at = hit.at ? ` ${hit.at}` : ''
    return `[${index + 1}] ${hit.title || 'Meeting'}${at} (${hit.kind}) ${who}${clip(hit.text, 500)}`
  })
  return `CONTEXT\n${lines.join('\n') || 'No matching notes.'}\n\nQUESTION\n${String(question || '').trim()}`
}

export function extractiveAsk(citations) {
  if (!citations || !citations.length) return 'I do not see that in your cloud meetings yet.'
  const lines = citations.slice(0, 4).map((hit) => {
    const who = hit.speaker ? `${hit.speaker}: ` : ''
    return `• ${hit.title || 'Meeting'} — ${who}${clip(hit.text, 180)}`
  })
  return `From your cloud meetings:\n\n${lines.join('\n')}`
}

export async function answerQuestion({ fetchImpl, env, apiKey, question, citations }) {
  if (!citations || !citations.length) {
    return {
      text: 'I do not see that in your cloud meetings yet.',
      source: 'extractive',
      mode: 'extractive',
      model: 'extractive',
    }
  }
  const config = resolveWriter(env, apiKey)
  if (!config) {
    return {
      text: extractiveAsk(citations),
      source: 'extractive',
      mode: 'extractive',
      model: 'extractive',
    }
  }
  const result = await completeChat({
    fetchImpl,
    config,
    system: CLOUD_ASK_SYSTEM,
    prompt: buildAskPrompt(question, citations),
  })
  if (!result.ok) {
    return {
      text: extractiveAsk(citations),
      source: 'extractive',
      mode: 'extractive',
      model: 'extractive',
    }
  }
  return { text: result.text.trim(), source: 'writer', mode: config.mode, model: config.model }
}

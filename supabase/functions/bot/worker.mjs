import { draftBotNotes } from './draft.mjs'
import {
  createRecallClient,
  isTerminalBotCode,
  parseRecallStatusWebhook,
  parseRecallTranscript,
  validMeetingUrl,
  verifyRecallWebhook,
} from './recall.mjs'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function log(event, fields) {
  console.log(JSON.stringify({ event, ...fields }))
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

function text(body, status = 200) {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  })
}

export function botPath(url) {
  const path = new URL(url).pathname.replace(/\/+$/, '') || '/'
  const fn = path.match(/\/functions\/v1\/bot(\/.*)?$/)
  if (fn) return fn[1] || '/'
  return path
}

function serviceHeaders(serviceKey, extra) {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    ...(extra || {}),
  }
}

export function createSupabaseBotJobs({ url, serviceKey, fetchImpl }) {
  const root = String(url || '').replace(/\/$/, '')
  const fetchFn = fetchImpl || fetch

  async function rest(path, init) {
    const response = await fetchFn(`${root}/rest/v1/${path}`, {
      method: init && init.method ? init.method : 'GET',
      body: init && init.body,
      headers: serviceHeaders(serviceKey, init && init.headers),
    })
    const payload = await response.json().catch(() => null)
    if (!response.ok) {
      const error = new Error('supabase')
      error.reason = 'unavailable'
      throw error
    }
    return payload
  }

  return {
    kind: 'supabase',
    async insertJob(record) {
      const rows = await rest('bot_jobs', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          recall_bot_id: record.recallBotId,
          meeting_url: record.meetingUrl,
          meeting_id: record.meetingId || null,
          workspace_id: record.workspaceId || null,
          status_code: record.statusCode || 'scheduled',
        }),
      })
      const row = Array.isArray(rows) ? rows[0] : null
      if (!row || typeof row.id !== 'string') {
        const error = new Error('supabase')
        error.reason = 'unavailable'
        throw error
      }
      return {
        id: row.id,
        recallBotId: row.recall_bot_id,
        meetingUrl: row.meeting_url,
        meetingId: row.meeting_id || '',
        workspaceId: row.workspace_id || '',
        statusCode: row.status_code,
      }
    },
    async updateStatus({ recallBotId, statusCode, subCode, updatedAt }) {
      const rows = await rest(
        `bot_jobs?recall_bot_id=eq.${encodeURIComponent(recallBotId)}&select=id,recall_bot_id,status_code`,
        { method: 'GET' },
      )
      const row = Array.isArray(rows) ? rows[0] : null
      if (!row) return { ok: false, reason: 'unknown' }
      await rest(`bot_jobs?id=eq.${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          status_code: statusCode,
          status_sub_code: subCode,
          status_updated_at: updatedAt || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }),
      })
      return { ok: true, id: row.id }
    },
    async getJob(recallBotId) {
      const rows = await rest(
        `bot_jobs?recall_bot_id=eq.${encodeURIComponent(recallBotId)}&select=id,recall_bot_id,meeting_url,meeting_id,workspace_id,status_code&limit=1`,
      )
      const row = Array.isArray(rows) ? rows[0] : null
      if (!row) return null
      return {
        id: row.id,
        recallBotId: row.recall_bot_id,
        meetingUrl: row.meeting_url,
        meetingId: row.meeting_id || '',
        workspaceId: row.workspace_id || '',
        statusCode: row.status_code,
        title: row.title || null,
      }
    },
    async markIngested(recallBotId, meetingId) {
      await rest(`bot_jobs?recall_bot_id=eq.${encodeURIComponent(recallBotId)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          status_code: 'ingested',
          updated_at: new Date().toISOString(),
        }),
      }).catch(() => null)
      return { meetingId }
    },
    async createMeetingFromBot({ workspaceId, existingMeetingId, clientId, title, utterances, notes, actionItems }) {
      let meetingId = existingMeetingId || ''
      if (!meetingId) {
        const found = await rest(
          `meetings?workspace_id=eq.${encodeURIComponent(workspaceId)}&client_id=eq.${encodeURIComponent(clientId)}&select=id&limit=1`,
        )
        if (Array.isArray(found) && found[0]) {
          meetingId = found[0].id
        } else {
          const created = await rest('meetings', {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify({
              workspace_id: workspaceId,
              client_id: clientId,
              title: title || 'Untitled meeting',
              status: 'ready',
              source: 'Cloud bot',
              preview: String(notes.summary || '').slice(0, 2000),
              people: [...new Set(utterances.map((line) => line.speaker).filter((name) => name && name !== 'Unknown'))],
              updated_at: new Date().toISOString(),
            }),
          })
          const row = Array.isArray(created) ? created[0] : null
          if (!row || typeof row.id !== 'string') throw new Error('meeting_create_failed')
          meetingId = row.id
        }
      }
      await rest('notes?on_conflict=meeting_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          meeting_id: meetingId,
          summary: notes.summary,
          takeaways: notes.takeaways,
          markdown: notes.markdown,
          updated_at: new Date().toISOString(),
        }),
      })
      await rest(`utterances?meeting_id=eq.${encodeURIComponent(meetingId)}`, { method: 'DELETE' })
      if (utterances.length) {
        await rest('utterances', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify(
            utterances.slice(0, 5000).map((line, index) => ({
              meeting_id: meetingId,
              client_id: `u${index + 1}`,
              speaker: line.speaker,
              you: false,
              at_label: line.startMs != null ? new Date(line.startMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '',
              text: line.text,
              started_at: line.startMs,
              ended_at: line.endMs,
              seq: index,
            })),
          ),
        })
      }
      await rest(`action_items?meeting_id=eq.${encodeURIComponent(meetingId)}`, { method: 'DELETE' })
      if (actionItems.length) {
        await rest('action_items', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify(
            actionItems.map((item, index) => ({
              meeting_id: meetingId,
              client_id: `a${index + 1}`,
              text: item.text,
              owner: item.owner || null,
              due: item.due || null,
              position: index,
            })),
          ),
        })
      }
      return { meetingId }
    },
  }
}

export function createMemoryBotJobs(seed = []) {
  const jobs = new Map()
  const imported = new Map()
  for (const row of seed) {
    jobs.set(row.recallBotId, { ...row })
  }
  let seq = 1
  let meetingSeq = 1
  return {
    kind: 'memory',
    async insertJob(record) {
      const saved = {
        id: `job_${seq++}`,
        recallBotId: record.recallBotId,
        meetingUrl: record.meetingUrl,
        meetingId: record.meetingId || '',
        workspaceId: record.workspaceId || '',
        statusCode: record.statusCode || 'scheduled',
        statusSubCode: null,
        title: record.title || null,
      }
      jobs.set(saved.recallBotId, saved)
      return saved
    },
    async updateStatus({ recallBotId, statusCode, subCode, updatedAt }) {
      const row = jobs.get(recallBotId)
      if (!row) return { ok: false, reason: 'unknown' }
      row.statusCode = statusCode
      row.statusSubCode = subCode
      row.statusUpdatedAt = updatedAt
      return { ok: true, id: row.id }
    },
    async getJob(recallBotId) {
      return jobs.get(recallBotId) || null
    },
    async markIngested(recallBotId, meetingId) {
      const row = jobs.get(recallBotId)
      if (row) row.statusCode = 'ingested'
      return { meetingId }
    },
    async createMeetingFromBot({ existingMeetingId, clientId, title, utterances, notes, actionItems }) {
      let meetingId = existingMeetingId || ''
      if (!meetingId) {
        const prior = [...imported.values()].find((entry) => entry.clientId === clientId)
        meetingId = prior ? prior.meetingId : `bot_meeting_${meetingSeq++}`
      }
      imported.set(clientId, {
        meetingId,
        clientId,
        title,
        utterances,
        notes,
        actionItems,
      })
      return { meetingId }
    },
    get(recallBotId) {
      return jobs.get(recallBotId) || null
    },
    getImportedMeeting(recallBotId) {
      return imported.get(`recall:${recallBotId}`) || null
    },
  }
}

/**
 * Fetch a finished bot's transcript from Recall and write it into the cloud
 * library as a ready meeting with notes + action items. Idempotent per bot:
 * re-ingesting replaces the meeting's lines instead of duplicating them.
 */
export async function ingestBotTranscript({ recallBotId, store, recall }) {
  if (!recall || typeof recall.getTranscript !== 'function') return { ok: false, reason: 'unavailable' }
  if (!store || typeof store.getJob !== 'function') return { ok: false, reason: 'unavailable' }
  const job = await store.getJob(recallBotId)
  if (!job) return { ok: false, reason: 'unknown_bot' }
  const payload = await recall.getTranscript(recallBotId)
  const utterances = parseRecallTranscript(payload)
  if (!utterances.length) return { ok: false, reason: 'empty_transcript', utteranceCount: 0 }
  const clientId = `recall:${recallBotId}`.slice(0, 128)
  const title = job.title || `Bot meeting · ${new Date().toLocaleDateString([], { month: 'short', day: 'numeric' })}`
  const notes = draftBotNotes(utterances, title)
  const existingMeetingId =
    job.meetingId && UUID_RE.test(job.meetingId) && store.kind === 'supabase' ? job.meetingId : ''
  if (store.kind === 'supabase' && !existingMeetingId && !UUID_RE.test(job.workspaceId || '')) {
    return { ok: false, reason: 'no_workspace', utteranceCount: utterances.length }
  }
  const bundle = await store.createMeetingFromBot({
    workspaceId: job.workspaceId || '',
    existingMeetingId,
    clientId,
    title,
    utterances,
    notes,
    actionItems: notes.actionItems,
  })
  if (typeof store.markIngested === 'function') {
    await store.markIngested(recallBotId, bundle.meetingId).catch(() => null)
  }
  log('ingest', { ok: true, recallBotId, meetingId: bundle.meetingId, utterances: utterances.length })
  return { ok: true, meetingId: bundle.meetingId, utteranceCount: utterances.length }
}

async function readJson(request) {
  const raw = await request.text()
  if (raw.length > 50_000) return { error: 'invalid' }
  try {
    const value = JSON.parse(raw)
    return { value: value && typeof value === 'object' ? value : {}, raw }
  } catch {
    return { error: 'invalid' }
  }
}

export async function handleBot(request, env, overrides = {}) {
  const path = botPath(request.url)
  const fetchImpl = overrides.fetchImpl || fetch
  const store =
    overrides.store ||
    createSupabaseBotJobs({
      url: env.SUPABASE_URL,
      serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
      fetchImpl,
    })
  const now = overrides.now ? overrides.now() : Math.floor(Date.now() / 1000)
  const recall = overrides.recall || createRecallClient({
    apiKey: env.RECALL_API_KEY || '',
    baseUrl: env.RECALL_API_BASE || '',
    fetchImpl,
  })

  if (path === '/api/bot/schedule' && request.method === 'POST') {
    const apiKey = env.RECALL_API_KEY || ''
    if (!apiKey) {
      return json({ ok: false, reason: 'unconfigured', message: 'RECALL_API_KEY is not set' }, 503)
    }
    const body = await readJson(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    const meetingUrl =
      body.value && typeof body.value.meetingUrl === 'string' ? body.value.meetingUrl.trim() : ''
    if (!validMeetingUrl(meetingUrl)) return json({ ok: false, reason: 'meeting_url' }, 400)
    const meetingId = body.value && typeof body.value.meetingId === 'string' ? body.value.meetingId.trim() : ''
    const workspaceId =
      body.value && typeof body.value.workspaceId === 'string' ? body.value.workspaceId.trim() : ''
    const title =
      body.value && typeof body.value.title === 'string' ? body.value.title.trim().slice(0, 300) : ''
    const metadata = {}
    if (meetingId) metadata.meetingId = meetingId
    if (workspaceId) metadata.workspaceId = workspaceId
    if (title) metadata.title = title
    let created
    try {
      created = await recall.scheduleBot({ meetingUrl, metadata })
    } catch (error) {
      const status = error && error.status
      log('schedule', { ok: false, status: status || 'error' })
      if (status === 507) return json({ ok: false, reason: 'pool_exhausted' }, 503)
      return json({ ok: false, reason: 'recall' }, 502)
    }
    const job = await store.insertJob({
      recallBotId: created.botId,
      meetingUrl,
      meetingId,
      workspaceId,
      statusCode: 'scheduled',
      title: title || null,
    })
    log('schedule', { ok: true, recallBotId: created.botId })
    return json({
      ok: true,
      jobId: job.id,
      recallBotId: created.botId,
      status: job.statusCode,
    })
  }

  if (path === '/api/bot/webhook' && request.method === 'POST') {
    const secret = env.RECALL_WEBHOOK_SECRET || ''
    const raw = await request.text()
    const verify =
      overrides.verifyWebhook ||
      (async () => {
        if (!secret) return false
        return verifyRecallWebhook(raw, request, secret, now)
      })
    if (!(await verify())) return text('invalid', 400)
    const parsed = parseRecallStatusWebhook(raw)
    if (!parsed.ok) return text('invalid', 400)
    const updated = await store.updateStatus({
      recallBotId: parsed.botId,
      statusCode: parsed.code,
      subCode: parsed.subCode,
      updatedAt: parsed.updatedAt,
    })
    if (!updated.ok) {
      log('webhook', { ok: false, reason: updated.reason, recallBotId: parsed.botId })
      return text('ok')
    }
    log('webhook', { ok: true, recallBotId: parsed.botId, status: parsed.code })
    if (isTerminalBotCode(parsed.code)) {
      try {
        const result = await ingestBotTranscript({ recallBotId: parsed.botId, store, recall })
        log('webhook_ingest', { ok: result.ok, reason: result.reason || '', recallBotId: parsed.botId })
      } catch (error) {
        log('webhook_ingest', { ok: false, reason: error instanceof Error ? error.message : 'ingest_failed', recallBotId: parsed.botId })
      }
    }
    return text('ok')
  }

  const ingestMatch = /^\/api\/bot\/([^/]+)\/ingest$/.exec(path)
  if ((path === '/api/bot/ingest' || ingestMatch) && request.method === 'POST') {
    const apiKey = env.RECALL_API_KEY || ''
    if (!apiKey && !overrides.recall) {
      return json({ ok: false, reason: 'unconfigured', message: 'RECALL_API_KEY is not set' }, 503)
    }
    let recallBotId = ingestMatch ? decodeURIComponent(ingestMatch[1]) : ''
    if (!recallBotId) {
      const body = await readJson(request)
      if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
      recallBotId =
        (body.value && (body.value.recallBotId || body.value.botId)) || ''
    }
    if (!recallBotId || typeof recallBotId !== 'string') {
      return json({ ok: false, reason: 'bot_id' }, 400)
    }
    try {
      const result = await ingestBotTranscript({ recallBotId, store, recall })
      if (result.ok) return json({ ok: true, meetingId: result.meetingId, utteranceCount: result.utteranceCount })
      const status =
        result.reason === 'unknown_bot' ? 404 : result.reason === 'empty_transcript' ? 409 : result.reason === 'no_workspace' ? 400 : 502
      return json({ ok: false, reason: result.reason }, status)
    } catch (error) {
      log('ingest', { ok: false, reason: error instanceof Error ? error.message : 'ingest_failed' })
      return json({ ok: false, reason: 'ingest_failed' }, 502)
    }
  }

  return json({ ok: false, reason: 'not_found' }, 404)
}
import {
  createRecallClient,
  parseRecallStatusWebhook,
  validMeetingUrl,
  verifyRecallWebhook,
} from './recall.mjs'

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
  }
}

export function createMemoryBotJobs(seed = []) {
  const jobs = new Map()
  for (const row of seed) {
    jobs.set(row.recallBotId, { ...row })
  }
  let seq = 1
  return {
    async insertJob(record) {
      const saved = {
        id: `job_${seq++}`,
        recallBotId: record.recallBotId,
        meetingUrl: record.meetingUrl,
        meetingId: record.meetingId || '',
        workspaceId: record.workspaceId || '',
        statusCode: record.statusCode || 'scheduled',
        statusSubCode: null,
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
    get(recallBotId) {
      return jobs.get(recallBotId) || null
    },
  }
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
    const metadata = {}
    if (meetingId) metadata.meetingId = meetingId
    if (workspaceId) metadata.workspaceId = workspaceId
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
    return text('ok')
  }

  return json({ ok: false, reason: 'not_found' }, 404)
}
import { accountEntitlements } from '../../../licensing/plans.mjs'
import { normalizeEmail } from '../redeem/sign.mjs'
import {
  createRecallClient,
  meetingPlatform,
  meetingStatusForBotCode,
  meetingTitle,
  parseRecallStatusWebhook,
  shouldPullTranscript,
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

function bearer(request) {
  const header = request.headers.get('authorization') || ''
  const match = /^Bearer\s+(\S+)/i.exec(header)
  return match ? match[1] : ''
}

function serviceHeaders(serviceKey, extra) {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    ...(extra || {}),
  }
}

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value)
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
    async userFromToken(token) {
      if (!token) return null
      const response = await fetchFn(`${root}/auth/v1/user`, {
        headers: { apikey: serviceKey, Authorization: `Bearer ${token}` },
      })
      if (!response.ok) return null
      const user = await response.json().catch(() => null)
      const email = normalizeEmail(user && user.email)
      if (!user || typeof user.id !== 'string' || !email) return null
      return { id: user.id, email }
    },

    async botEntitled(user, nowSeconds) {
      if (!user || !user.email) return false
      const rows = await rest(
        `billing_subscriptions?email=eq.${encodeURIComponent(user.email)}&status=eq.active&select=plan_id,status,period_end&order=updated_at.desc&limit=1`,
      )
      const row = Array.isArray(rows) ? rows[0] : null
      const subscription = row
        ? { status: row.status, planId: row.plan_id, periodEnd: row.period_end }
        : null
      return accountEntitlements({ orders: [], subscription, nowSeconds }).entitlements.bot
    },

    async ensureBotMeeting({ user, workspaceId, meetingId, meetingUrl, platform }) {
      if (workspaceId && !isUuid(workspaceId)) return { ok: false, reason: 'workspace', status: 400 }
      if (meetingId && isUuid(meetingId)) {
        const rows = await rest(`meetings?id=eq.${encodeURIComponent(meetingId)}&select=id,workspace_id`)
        const row = Array.isArray(rows) ? rows[0] : null
        if (!row || typeof row.id !== 'string') return { ok: false, reason: 'meeting', status: 404 }
        const member = await rest(
          `workspace_members?workspace_id=eq.${encodeURIComponent(row.workspace_id)}&user_id=eq.${encodeURIComponent(user.id)}&select=workspace_id`,
        )
        if (!Array.isArray(member) || !member.length) return { ok: false, reason: 'workspace', status: 403 }
        if (workspaceId && workspaceId !== row.workspace_id) return { ok: false, reason: 'workspace', status: 403 }
        return { ok: true, meetingId: row.id, workspaceId: row.workspace_id, created: false }
      }

      let workspace = workspaceId || ''
      if (workspace) {
        const member = await rest(
          `workspace_members?workspace_id=eq.${encodeURIComponent(workspace)}&user_id=eq.${encodeURIComponent(user.id)}&select=workspace_id`,
        )
        if (!Array.isArray(member) || !member.length) return { ok: false, reason: 'workspace', status: 403 }
      } else {
        const memberships = await rest(
          `workspace_members?user_id=eq.${encodeURIComponent(user.id)}&select=workspace_id&limit=1`,
        )
        const existing = Array.isArray(memberships) ? memberships[0] : null
        if (existing && typeof existing.workspace_id === 'string') {
          workspace = existing.workspace_id
        } else {
          const local = user.email.split('@')[0].replace(/[^\w .'-]/g, '').trim()
          const name = (local ? `${local}'s workspace` : 'Personal').slice(0, 120)
          const createdWorkspace = await rest('workspaces', {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify({ name, personal: true }),
          })
          const workspaceRow = Array.isArray(createdWorkspace) ? createdWorkspace[0] : null
          if (!workspaceRow || typeof workspaceRow.id !== 'string') {
            const error = new Error('supabase')
            error.reason = 'unavailable'
            throw error
          }
          await rest('workspace_members', {
            method: 'POST',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ workspace_id: workspaceRow.id, user_id: user.id, role: 'owner' }),
          })
          workspace = workspaceRow.id
        }
      }

      const clientId = meetingId ? meetingId.slice(0, 128) : ''
      if (clientId) {
        const existing = await rest(
          `meetings?workspace_id=eq.${encodeURIComponent(workspace)}&client_id=eq.${encodeURIComponent(clientId)}&select=id,workspace_id`,
        )
        const row = Array.isArray(existing) ? existing[0] : null
        if (row && typeof row.id === 'string') {
          return { ok: true, meetingId: row.id, workspaceId: row.workspace_id, created: false }
        }
      }

      const created = await rest('meetings', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          workspace_id: workspace,
          title: meetingTitle(platform),
          status: 'draft',
          source: 'bot',
          preview: meetingUrl.slice(0, 2000),
          client_id: clientId || null,
          created_by: isUuid(user.id) ? user.id : null,
          updated_at: new Date().toISOString(),
        }),
      })
      const row = Array.isArray(created) ? created[0] : null
      if (!row || typeof row.id !== 'string') {
        const error = new Error('supabase')
        error.reason = 'unavailable'
        throw error
      }
      return { ok: true, meetingId: row.id, workspaceId: workspace, created: true }
    },

    async insertJob(record) {
      const rows = await rest('bot_jobs', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          recall_bot_id: record.recallBotId,
          meeting_url: record.meetingUrl,
          meeting_id: record.meetingId || null,
          workspace_id: record.workspaceId || null,
          user_id: isUuid(record.userId) ? record.userId : null,
          platform: record.platform || null,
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
        `bot_jobs?recall_bot_id=eq.${encodeURIComponent(recallBotId)}&select=id,recall_bot_id,status_code,meeting_id`,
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
      return { ok: true, id: row.id, meetingId: row.meeting_id || '' }
    },

    async markMeeting({ meetingId, status, preview, ended }) {
      if (!isUuid(meetingId)) return { ok: false, reason: 'meeting' }
      const patch = { status, updated_at: new Date().toISOString() }
      if (ended) patch.ended_at = new Date().toISOString()
      if (typeof preview === 'string') patch.preview = preview.slice(0, 2000)
      await rest(`meetings?id=eq.${encodeURIComponent(meetingId)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(patch),
      })
      return { ok: true }
    },

    async saveUtterances({ meetingId, utterances }) {
      if (!isUuid(meetingId)) return { ok: false, reason: 'meeting' }
      await rest(`utterances?meeting_id=eq.${encodeURIComponent(meetingId)}&client_id=like.recall*`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      })
      if (!utterances.length) return { ok: true, count: 0 }
      await rest('utterances', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(
          utterances.map((line) => ({
            meeting_id: meetingId,
            client_id: line.clientId,
            speaker: line.speaker || '',
            you: false,
            at_label: '',
            text: line.text,
            started_at: line.startedAt,
            ended_at: line.endedAt,
            seq: line.seq,
          })),
        ),
      })
      return { ok: true, count: utterances.length }
    },
  }
}

export function createMemoryBotJobs(seed = [], options = {}) {
  const jobs = new Map()
  const meetings = new Map()
  const users = new Map(Object.entries(options.users || {}))
  for (const row of seed) {
    jobs.set(row.recallBotId, { ...row })
    if (row.meetingId) {
      meetings.set(row.meetingId, {
        id: row.meetingId,
        workspaceId: row.workspaceId || '',
        status: 'draft',
        utterances: [],
        preview: '',
      })
    }
  }
  let seq = 1
  return {
    async userFromToken(token) {
      if (!token) return null
      return users.get(token) || null
    },
    async botEntitled(user, nowSeconds) {
      if (!user) return false
      const subscription = user.bot
        ? { status: 'active', planId: user.planId || 'pro_monthly', periodEnd: user.periodEnd ?? null }
        : null
      return accountEntitlements({ orders: [], subscription, nowSeconds }).entitlements.bot
    },
    async ensureBotMeeting({ workspaceId, meetingId, meetingUrl, platform }) {
      const id = meetingId || `meeting_${seq++}`
      const ws = workspaceId || 'ws_personal'
      const existing = meetings.get(id)
      if (existing) return { ok: true, meetingId: existing.id, workspaceId: existing.workspaceId || ws, created: false }
      meetings.set(id, {
        id,
        workspaceId: ws,
        status: 'draft',
        source: 'bot',
        platform: platform || '',
        meetingUrl,
        utterances: [],
        preview: meetingUrl,
      })
      return { ok: true, meetingId: id, workspaceId: ws, created: true }
    },
    async insertJob(record) {
      const saved = {
        id: `job_${seq++}`,
        recallBotId: record.recallBotId,
        meetingUrl: record.meetingUrl,
        meetingId: record.meetingId || '',
        workspaceId: record.workspaceId || '',
        userId: record.userId || '',
        platform: record.platform || '',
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
      return { ok: true, id: row.id, meetingId: row.meetingId || '' }
    },
    async markMeeting({ meetingId, status, preview, ended }) {
      const row = meetings.get(meetingId)
      if (!row) return { ok: false, reason: 'unknown' }
      row.status = status
      if (typeof preview === 'string') row.preview = preview
      if (ended) row.ended = true
      return { ok: true }
    },
    async saveUtterances({ meetingId, utterances }) {
      const row = meetings.get(meetingId)
      if (!row) return { ok: false, reason: 'unknown' }
      row.utterances = utterances.map((line) => ({ ...line }))
      return { ok: true, count: utterances.length }
    },
    get(recallBotId) {
      return jobs.get(recallBotId) || null
    },
    meeting(meetingId) {
      return meetings.get(meetingId) || null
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

async function ingestTranscript({ recall, store, botId, meetingId }) {
  if (!meetingId || !recall.fetchTranscript) return { pending: true }
  const transcript = await recall.fetchTranscript(botId)
  if (!transcript.ready) {
    if (transcript.recordingId && recall.createAsyncTranscript) {
      await recall.createAsyncTranscript(transcript.recordingId)
    }
    return { pending: true }
  }
  const utterances = transcript.utterances || []
  await store.saveUtterances({ meetingId, utterances })
  const preview = utterances
    .map((line) => line.text)
    .join(' ')
    .slice(0, 500)
  await store.markMeeting({ meetingId, status: 'ready', preview, ended: true })
  return { pending: false, count: utterances.length }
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
  const recall =
    overrides.recall ||
    createRecallClient({
      apiKey: env.RECALL_API_KEY || '',
      baseUrl: env.RECALL_API_BASE || '',
      fetchImpl,
    })

  if (path === '/api/bot/schedule' && request.method === 'POST') {
    const apiKey = env.RECALL_API_KEY || ''
    if (!apiKey) {
      return json({ ok: false, reason: 'unconfigured', message: 'RECALL_API_KEY is not set' }, 503)
    }
    let user
    try {
      user = await store.userFromToken(bearer(request))
    } catch {
      log('schedule', { ok: false, reason: 'auth' })
      return json({ ok: false, reason: 'unavailable' }, 502)
    }
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    let entitled = false
    try {
      entitled = await store.botEntitled(user, now)
    } catch {
      log('schedule', { ok: false, reason: 'entitlement' })
      return json({ ok: false, reason: 'unavailable' }, 502)
    }
    if (!entitled) return json({ ok: false, reason: 'entitlement' }, 403)

    const body = await readJson(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    const meetingUrl = body.value && typeof body.value.meetingUrl === 'string' ? body.value.meetingUrl.trim() : ''
    const platform = meetingPlatform(meetingUrl)
    if (!platform) return json({ ok: false, reason: 'meeting_url' }, 400)
    const meetingId = body.value && typeof body.value.meetingId === 'string' ? body.value.meetingId.trim() : ''
    const workspaceId = body.value && typeof body.value.workspaceId === 'string' ? body.value.workspaceId.trim() : ''

    let ensured
    try {
      ensured = await store.ensureBotMeeting({ user, workspaceId, meetingId, meetingUrl, platform })
    } catch {
      log('schedule', { ok: false, reason: 'store' })
      return json({ ok: false, reason: 'unavailable' }, 502)
    }
    if (!ensured.ok) return json({ ok: false, reason: ensured.reason }, ensured.status || 400)

    const metadata = { meetingId: ensured.meetingId, workspaceId: ensured.workspaceId }
    if (user.id) metadata.userId = user.id
    let created
    try {
      created = await recall.scheduleBot({ meetingUrl, metadata })
    } catch (error) {
      if (ensured.created && ensured.meetingId) {
        await store.markMeeting({ meetingId: ensured.meetingId, status: 'failed' }).catch(() => null)
      }
      const status = error && error.status
      log('schedule', { ok: false, status: status || 'error' })
      if (status === 507) return json({ ok: false, reason: 'pool_exhausted' }, 503)
      return json({ ok: false, reason: 'recall' }, 502)
    }
    let job
    try {
      job = await store.insertJob({
        recallBotId: created.botId,
        meetingUrl,
        meetingId: ensured.meetingId,
        workspaceId: ensured.workspaceId,
        userId: user.id,
        platform,
        statusCode: 'scheduled',
      })
    } catch {
      log('schedule', { ok: false, reason: 'store', recallBotId: created.botId })
      return json({ ok: false, reason: 'unavailable', recallBotId: created.botId }, 502)
    }
    log('schedule', { ok: true, recallBotId: created.botId })
    return json({
      ok: true,
      jobId: job.id,
      recallBotId: created.botId,
      meetingId: ensured.meetingId,
      workspaceId: ensured.workspaceId,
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
    const meetingId = updated.meetingId || ''
    const pull = shouldPullTranscript(parsed.code, parsed.event)
    if (meetingId && pull) {
      await store.markMeeting({ meetingId, status: 'processing' })
      try {
        const ingested = await ingestTranscript({ recall, store, botId: parsed.botId, meetingId })
        log('transcript', {
          ok: true,
          pending: Boolean(ingested.pending),
          count: ingested.count || 0,
          recallBotId: parsed.botId,
        })
      } catch (error) {
        const status = error && error.status
        log('transcript', { ok: false, status: status || 'error', recallBotId: parsed.botId })
        if (status === 429 || (typeof status === 'number' && status >= 500)) return text('retry', 503)
      }
    } else if (meetingId) {
      const status = meetingStatusForBotCode(parsed.code)
      if (status) {
        await store.markMeeting({
          meetingId,
          status,
          ended: status === 'failed',
        })
      }
    }
    log('webhook', { ok: true, recallBotId: parsed.botId, status: parsed.code })
    return text('ok')
  }

  return json({ ok: false, reason: 'not_found' }, 404)
}

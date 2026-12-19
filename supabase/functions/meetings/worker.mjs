import {
  answerQuestion,
  generateMeetingNotes,
  mapCitation,
  searchCorpus,
  shouldGenerateNotes,
} from './writer.mjs'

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

export function meetingsPath(url) {
  const path = new URL(url).pathname.replace(/\/+$/, '') || '/'
  const fn = path.match(/\/functions\/v1\/meetings(\/.*)?$/)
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

function asString(value, max = 10_000) {
  if (typeof value !== 'string') return ''
  return value.length > max ? value.slice(0, max) : value
}

function asStatus(value) {
  const allowed = new Set(['draft', 'live', 'processing', 'ready'])
  return allowed.has(value) ? value : 'draft'
}

function asStringArray(value) {
  if (!Array.isArray(value)) return []
  return value.filter((item) => typeof item === 'string').slice(0, 100)
}

function isoFromMs(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return new Date(value).toISOString()
}

/** Last-write-wins: a missing stored note loses; equal timestamps count as the incoming write. */
export function noteIsNewer(existingUpdatedAt, incomingMs) {
  if (existingUpdatedAt == null || existingUpdatedAt === '') return true
  const stored = typeof existingUpdatedAt === 'number' ? existingUpdatedAt : Date.parse(String(existingUpdatedAt))
  if (!Number.isFinite(stored)) return true
  const incoming = typeof incomingMs === 'number' && Number.isFinite(incomingMs) ? incomingMs : Date.now()
  return incoming >= stored
}

function nextMeetingId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID()
  return 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'
}

export function createSupabaseMeetings({ url, serviceKey, fetchImpl }) {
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
      error.detail = payload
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
      if (!user || typeof user.id !== 'string') return null
      const email = typeof user.email === 'string' ? user.email : ''
      return { id: user.id, email }
    },

    async ensureProfile(userId) {
      await rest('profiles?on_conflict=id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ id: userId, updated_at: new Date().toISOString() }),
      }).catch(() => null)
    },

    async memberWorkspaceIds(userId) {
      const rows = await rest(
        `workspace_members?user_id=eq.${encodeURIComponent(userId)}&select=workspace_id`,
      )
      const list = Array.isArray(rows) ? rows : []
      return list.map((row) => row.workspace_id).filter((id) => typeof id === 'string')
    },

    async ensurePersonalWorkspace(userId, email) {
      const existing = await this.memberWorkspaceIds(userId)
      if (existing.length > 0) return existing[0]
      const name = email ? `${email.split('@')[0]}'s workspace` : 'Personal'
      const created = await rest('workspaces', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ name, personal: true }),
      })
      const workspace = Array.isArray(created) ? created[0] : created
      if (!workspace || typeof workspace.id !== 'string') {
        const error = new Error('supabase')
        error.reason = 'unavailable'
        throw error
      }
      await rest('workspace_members', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ workspace_id: workspace.id, user_id: userId, role: 'owner' }),
      })
      return workspace.id
    },

    async isMember(userId, workspaceId) {
      const rows = await rest(
        `workspace_members?workspace_id=eq.${encodeURIComponent(workspaceId)}&user_id=eq.${encodeURIComponent(userId)}&select=workspace_id`,
      )
      return Array.isArray(rows) && rows.length > 0
    },

    async listMeetings(workspaceIds) {
      if (!workspaceIds.length) return []
      const filter = workspaceIds.map((id) => encodeURIComponent(id)).join(',')
      const rows = await rest(
        `meetings?workspace_id=in.(${filter})&select=id,workspace_id,client_id,title,status,started_at,ended_at,source,people,topics,preview,created_at,updated_at&order=updated_at.desc&limit=200`,
      )
      return Array.isArray(rows) ? rows : []
    },

    async getMeeting(id) {
      const rows = await rest(
        `meetings?id=eq.${encodeURIComponent(id)}&select=id,workspace_id,client_id,title,status,started_at,ended_at,source,people,topics,preview,created_at,updated_at`,
      )
      const meeting = Array.isArray(rows) ? rows[0] : null
      if (!meeting) return null
      const [notesRows, utteranceRows, actionRows] = await Promise.all([
        rest(`notes?meeting_id=eq.${encodeURIComponent(id)}&select=summary,takeaways,markdown,ask_json,updated_at`),
        rest(
          `utterances?meeting_id=eq.${encodeURIComponent(id)}&select=id,client_id,speaker,you,at_label,text,started_at,ended_at,seq&order=seq.asc`,
        ),
        rest(
          `action_items?meeting_id=eq.${encodeURIComponent(id)}&select=id,client_id,text,owner,due,position&order=position.asc`,
        ),
      ])
      return {
        meeting,
        notes: Array.isArray(notesRows) && notesRows[0] ? notesRows[0] : null,
        utterances: Array.isArray(utteranceRows) ? utteranceRows : [],
        actionItems: Array.isArray(actionRows) ? actionRows : [],
      }
    },

    async createMeeting({ workspaceId, userId, body }) {
      const record = {
        workspace_id: workspaceId,
        title: asString(body.title, 500) || 'Untitled meeting',
        status: asStatus(body.status),
        started_at: body.startedAt ? isoFromMs(body.startedAt) : null,
        ended_at: body.endedAt ? isoFromMs(body.endedAt) : null,
        source: asString(body.source, 120),
        people: asStringArray(body.people),
        topics: asStringArray(body.topics),
        preview: asString(body.preview, 2000),
        client_id: asString(body.clientId, 128) || null,
        created_by: userId,
        updated_at: new Date().toISOString(),
      }
      const created = await rest('meetings', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(record),
      })
      const row = Array.isArray(created) ? created[0] : null
      return row || null
    },

    async upsertByClient(workspaceId, clientId, patch) {
      const rows = await rest(
        `meetings?workspace_id=eq.${encodeURIComponent(workspaceId)}&client_id=eq.${encodeURIComponent(clientId)}&select=id`,
      )
      const existing = Array.isArray(rows) ? rows[0] : null
      if (existing && existing.id) {
        await rest(`meetings?id=eq.${encodeURIComponent(existing.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
        })
        return existing.id
      }
      const created = await rest('meetings', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          workspace_id: workspaceId,
          client_id: clientId,
          ...patch,
          updated_at: new Date().toISOString(),
        }),
      })
      const row = Array.isArray(created) ? created[0] : null
      return row && row.id ? row.id : null
    },

    async replaceChildren(meetingId, { notes, utterances, actionItems }) {
      let notesWritten = !notes
      if (notes && typeof notes === 'object') {
        const existing = await rest(
          `notes?meeting_id=eq.${encodeURIComponent(meetingId)}&select=updated_at`,
        )
        const row = Array.isArray(existing) ? existing[0] : null
        const incomingAt = typeof notes.updatedAt === 'number' ? notes.updatedAt : Date.now()
        if (noteIsNewer(row && row.updated_at, incomingAt)) {
          await rest('notes?on_conflict=meeting_id', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: JSON.stringify({
              meeting_id: meetingId,
              summary: asString(notes.summary, 50_000),
              takeaways: Array.isArray(notes.takeaways) ? notes.takeaways.slice(0, 200) : [],
              markdown: asString(notes.markdown, 200_000),
              ask_json: Array.isArray(notes.ask) ? notes.ask.slice(0, 500) : [],
              updated_at: new Date(incomingAt).toISOString(),
            }),
          })
          notesWritten = true
        } else {
          notesWritten = false
        }
      }

      if (Array.isArray(utterances)) {
        const existing = await rest(
          `utterances?meeting_id=eq.${encodeURIComponent(meetingId)}&select=client_id`,
        )
        const known = new Set(
          (Array.isArray(existing) ? existing : [])
            .map((line) => line.client_id)
            .filter((id) => typeof id === 'string' && id),
        )
        const rows = []
        for (const [index, line] of utterances.slice(0, 5000).entries()) {
          const clientId = asString(line.id, 128) || null
          if (clientId && known.has(clientId)) continue
          if (clientId) known.add(clientId)
          rows.push({
            meeting_id: meetingId,
            client_id: clientId,
            speaker: asString(line.speaker, 200),
            you: line.you === true,
            at_label: asString(line.at, 80),
            text: asString(line.text, 20_000),
            started_at: typeof line.startedAt === 'number' ? line.startedAt : null,
            ended_at: typeof line.endedAt === 'number' ? line.endedAt : null,
            seq: typeof line.seq === 'number' ? line.seq : index,
          })
        }
        if (rows.length) {
          await rest('utterances', {
            method: 'POST',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify(rows),
          })
        }
      }

      if (Array.isArray(actionItems) && notesWritten) {
        await rest(`action_items?meeting_id=eq.${encodeURIComponent(meetingId)}`, {
          method: 'DELETE',
          headers: { Prefer: 'return=minimal' },
        })
        const rows = actionItems.slice(0, 500).map((item, index) => ({
          meeting_id: meetingId,
          client_id: asString(item.id, 128) || null,
          text: asString(item.text, 4000),
          owner: item.owner == null ? null : asString(item.owner, 200),
          due: item.due == null ? null : asString(item.due, 80),
          position: index,
        }))
        if (rows.length) {
          await rest('action_items', {
            method: 'POST',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify(rows),
          })
        }
      }
    },

    async deleteMeeting(id) {
      await rest(`meetings?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      })
      return true
    },

    async deleteByClient(workspaceId, clientId) {
      const rows = await rest(
        `meetings?workspace_id=eq.${encodeURIComponent(workspaceId)}&client_id=eq.${encodeURIComponent(clientId)}&select=id`,
      )
      const existing = Array.isArray(rows) ? rows[0] : null
      if (!existing || !existing.id) return null
      await this.deleteMeeting(existing.id)
      return existing.id
    },

    async syncUpload({ workspaceId, userId, payload }) {
      const meeting = payload.meeting && typeof payload.meeting === 'object' ? payload.meeting : {}
      const clientId = asString(meeting.id, 128) || asString(meeting.clientId, 128)
      if (!clientId) return { error: 'client' }
      const patch = {
        title: asString(meeting.title, 500) || 'Untitled meeting',
        status: asStatus(meeting.status),
        started_at: meeting.startedAt ? isoFromMs(meeting.startedAt) : null,
        ended_at: meeting.endedAt ? isoFromMs(meeting.endedAt) : null,
        source: asString(meeting.source, 120),
        people: asStringArray(meeting.people),
        topics: asStringArray(meeting.topics),
        preview: asString(meeting.preview, 2000),
        created_by: userId,
      }
      const meetingId = await this.upsertByClient(workspaceId, clientId, patch)
      if (!meetingId) return { error: 'unavailable' }
      await this.replaceChildren(meetingId, {
        notes: payload.notes,
        utterances: payload.utterances,
        actionItems: payload.actionItems || payload.actions,
      })
      return { meetingId, clientId }
    },

    async search(workspaceIds, query, scope = {}) {
      const q = asString(query, 500).trim()
      if (!workspaceIds.length || !q) return []
      const body = { search_query: q, workspace_ids: workspaceIds }
      if (scope.meetingId) body.only_ref = asString(String(scope.meetingId), 128)
      const rows = await rest('rpc/search_meeting_corpus', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(body),
      })
      return (Array.isArray(rows) ? rows : []).map(mapCitation)
    },
  }
}

export function createMemoryMeetings(seed = {}) {
  const workspaces = new Map()
  const members = new Map()
  const meetings = new Map()
  const notesByMeeting = new Map()
  const utterancesByMeeting = new Map()
  const actionsByMeeting = new Map()

  function key(userId, workspaceId) {
    return `${userId}:${workspaceId}`
  }

  function nextMeetingId() {
    const n = (meetings.size + 1).toString(16).padStart(12, '0')
    return `00000000-0000-4000-8000-${n}`
  }

  if (seed.workspaceId && seed.userId) {
    workspaces.set(seed.workspaceId, { id: seed.workspaceId, name: 'Personal', personal: true })
    members.set(key(seed.userId, seed.workspaceId), { workspace_id: seed.workspaceId, user_id: seed.userId, role: 'owner' })
  }

  return {
    async userFromToken(token) {
      if (token === 'sync-token') return { id: seed.userId || 'user_1', email: 'sync@example.com' }
      return null
    },
    async ensureProfile() {},
    async memberWorkspaceIds(userId) {
      const ids = []
      for (const row of members.values()) {
        if (row.user_id === userId) ids.push(row.workspace_id)
      }
      return ids.length ? ids : seed.workspaceId ? [seed.workspaceId] : []
    },
    async ensurePersonalWorkspace(userId) {
      if (seed.workspaceId) return seed.workspaceId
      const id = 'ws_personal'
      workspaces.set(id, { id, name: 'Personal', personal: true })
      members.set(key(userId, id), { workspace_id: id, user_id: userId, role: 'owner' })
      return id
    },
    async isMember(userId, workspaceId) {
      return members.has(key(userId, workspaceId))
    },
    async listMeetings(workspaceIds) {
      return [...meetings.values()].filter((row) => workspaceIds.includes(row.workspace_id))
    },
    async getMeeting(id) {
      const meeting = meetings.get(id)
      if (!meeting) return null
      return {
        meeting,
        notes: notesByMeeting.get(id) || null,
        utterances: utterancesByMeeting.get(id) || [],
        actionItems: actionsByMeeting.get(id) || [],
      }
    },
    async createMeeting({ workspaceId, userId, body }) {
      const id = nextMeetingId()
      const row = {
        id,
        workspace_id: workspaceId,
        client_id: body.clientId || null,
        title: body.title || 'Untitled meeting',
        status: asStatus(body.status),
        created_by: userId,
      }
      meetings.set(id, row)
      return row
    },
    async upsertByClient(workspaceId, clientId, patch) {
      for (const row of meetings.values()) {
        if (row.workspace_id === workspaceId && row.client_id === clientId) {
          Object.assign(row, patch)
          return row.id
        }
      }
      const id = nextMeetingId()
      const row = { id, workspace_id: workspaceId, client_id: clientId, ...patch }
      meetings.set(id, row)
      return id
    },
    async replaceChildren(meetingId, { notes, utterances, actionItems }) {
      let notesWritten = !notes
      if (notes && typeof notes === 'object') {
        const current = notesByMeeting.get(meetingId)
        const incomingAt = typeof notes.updatedAt === 'number' ? notes.updatedAt : Date.now()
        if (noteIsNewer(current && current.updatedAt, incomingAt)) {
          notesByMeeting.set(meetingId, { ...notes, updatedAt: incomingAt })
          notesWritten = true
        } else {
          notesWritten = false
        }
      }
      if (Array.isArray(utterances)) {
        const current = utterancesByMeeting.get(meetingId) || []
        const known = new Set(current.map((line) => line.id || line.client_id).filter(Boolean))
        const next = current.slice()
        for (const line of utterances) {
          const id = line.id || line.client_id
          if (id && known.has(id)) continue
          if (id) known.add(id)
          next.push(line)
        }
        utterancesByMeeting.set(meetingId, next)
      }
      if (Array.isArray(actionItems) && notesWritten) actionsByMeeting.set(meetingId, actionItems)
    },
    async deleteMeeting(id) {
      if (!meetings.has(id)) return false
      meetings.delete(id)
      notesByMeeting.delete(id)
      utterancesByMeeting.delete(id)
      actionsByMeeting.delete(id)
      return true
    },
    async deleteByClient(workspaceId, clientId) {
      for (const row of meetings.values()) {
        if (row.workspace_id === workspaceId && row.client_id === clientId) {
          await this.deleteMeeting(row.id)
          return row.id
        }
      }
      return null
    },
    async syncUpload({ workspaceId, userId, payload }) {
      const meeting = payload.meeting || {}
      const clientId = meeting.id || meeting.clientId
      if (!clientId) return { error: 'client' }
      const meetingId = await this.upsertByClient(workspaceId, clientId, {
        title: meeting.title || 'Untitled meeting',
        status: asStatus(meeting.status),
        created_by: userId,
      })
      await this.replaceChildren(meetingId, {
        notes: payload.notes,
        utterances: payload.utterances,
        actionItems: payload.actionItems || payload.actions,
      })
      return { meetingId, clientId }
    },

    async search(workspaceIds, query, scope = {}) {
      const records = []
      for (const meeting of meetings.values()) {
        if (!workspaceIds.includes(meeting.workspace_id)) continue
        if (scope.meetingId) {
          const ref = String(scope.meetingId)
          if (meeting.id !== ref && meeting.client_id !== ref) continue
        }
        records.push({
          meeting,
          notes: notesByMeeting.get(meeting.id) || null,
          utterances: utterancesByMeeting.get(meeting.id) || [],
        })
      }
      return searchCorpus(records, query)
    },
  }
}

async function readJson(request) {
  const text = await request.text()
  if (text.length > 2_000_000) return { error: 'invalid' }
  try {
    const value = JSON.parse(text)
    return { value: value && typeof value === 'object' ? value : {} }
  } catch {
    return { error: 'invalid' }
  }
}

export async function handleMeetings(request, env, overrides = {}) {
  const path = meetingsPath(request.url)
  const store =
    overrides.store ||
    createSupabaseMeetings({
      url: env.SUPABASE_URL,
      serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
      fetchImpl: overrides.fetchImpl,
    })

  const user = await store.userFromToken(bearer(request))
  if (!user && path.startsWith('/api/')) {
    return json({ ok: false, reason: 'auth' }, 401)
  }

  if (path === '/api/meetings' && request.method === 'GET') {
    await store.ensureProfile(user.id)
    const url = new URL(request.url)
    let workspaceId = url.searchParams.get('workspaceId') || ''
    if (!workspaceId) {
      workspaceId = await store.ensurePersonalWorkspace(user.id, user.email)
    } else if (!(await store.isMember(user.id, workspaceId))) {
      return json({ ok: false, reason: 'forbidden' }, 403)
    }
    const workspaceIds = workspaceId
      ? [workspaceId]
      : await store.memberWorkspaceIds(user.id)
    const meetings = await store.listMeetings(workspaceIds)
    log('list', { ok: true, count: meetings.length })
    return json({ ok: true, meetings, workspaceId: workspaceId || workspaceIds[0] || null })
  }

  if (path === '/api/meetings' && request.method === 'POST') {
    const body = await readJson(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    await store.ensureProfile(user.id)
    let workspaceId = typeof body.value.workspaceId === 'string' ? body.value.workspaceId : ''
    if (!workspaceId) workspaceId = await store.ensurePersonalWorkspace(user.id, user.email)
    if (!UUID_RE.test(workspaceId) || !(await store.isMember(user.id, workspaceId))) {
      return json({ ok: false, reason: 'forbidden' }, 403)
    }
    const created = await store.createMeeting({
      workspaceId,
      userId: user.id,
      body: body.value,
    })
    if (!created) return json({ ok: false, reason: 'unavailable' }, 503)
    log('create', { ok: true, id: created.id })
    return json({ ok: true, meeting: created }, 201)
  }

  if (path === '/api/meetings/sync/upload' && request.method === 'POST') {
    const body = await readJson(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    await store.ensureProfile(user.id)
    let workspaceId = typeof body.value.workspaceId === 'string' ? body.value.workspaceId : ''
    if (!workspaceId) workspaceId = await store.ensurePersonalWorkspace(user.id, user.email)
    if (!UUID_RE.test(workspaceId) || !(await store.isMember(user.id, workspaceId))) {
      return json({ ok: false, reason: 'forbidden' }, 403)
    }
    const result = await store.syncUpload({
      workspaceId,
      userId: user.id,
      payload: body.value,
    })
    if (result.error === 'client') return json({ ok: false, reason: 'client' }, 400)
    if (result.error) return json({ ok: false, reason: 'unavailable' }, 503)
    let notesGenerated = false
    let writer = null
    let model = null
    if (shouldGenerateNotes(body.value)) {
      try {
        const generated = await generateMeetingNotes(store, result.meetingId, env, body.value, overrides.fetchImpl)
        if (generated.ok) {
          notesGenerated = true
          writer = generated.mode
          model = generated.model
        }
      } catch {
        log('notes.generate', { ok: false, meetingId: result.meetingId })
      }
    }
    log('sync', { ok: true, meetingId: result.meetingId, notesGenerated })
    return json({
      ok: true,
      meetingId: result.meetingId,
      clientId: result.clientId,
      notesGenerated,
      ...(writer ? { writer, model } : {}),
    })
  }

  if (path === '/api/meetings/ask' && request.method === 'POST') {
    const body = await readJson(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    const question = asString(body.value.question, 4000).trim()
    if (!question) return json({ ok: false, reason: 'question' }, 400)
    await store.ensureProfile(user.id)
    let workspaceIds = []
    const requested = typeof body.value.workspaceId === 'string' ? body.value.workspaceId : ''
    if (!requested) {
      const personal = await store.ensurePersonalWorkspace(user.id, user.email)
      const memberIds = await store.memberWorkspaceIds(user.id)
      workspaceIds = memberIds.length ? memberIds : [personal]
    } else if (!UUID_RE.test(requested) || !(await store.isMember(user.id, requested))) {
      return json({ ok: false, reason: 'forbidden' }, 403)
    } else {
      workspaceIds = [requested]
    }
    let citations = []
    try {
      citations = await store.search(workspaceIds, question, {
        meetingId: typeof body.value.meetingId === 'string' ? body.value.meetingId : '',
      })
    } catch {
      log('ask', { ok: false, reason: 'search' })
      return json({ ok: false, reason: 'unavailable' }, 503)
    }
    const answer = await answerQuestion({
      fetchImpl: overrides.fetchImpl,
      env,
      apiKey: body.value.apiKey,
      question,
      citations,
    })
    log('ask', { ok: true, hits: citations.length, mode: answer.mode })
    return json({
      ok: true,
      text: answer.text,
      source: answer.source,
      mode: answer.mode,
      model: answer.model,
      citations,
    })
  }

  const generate = path.match(/^\/api\/meetings\/([^/]+)\/generate$/)
  if (generate && request.method === 'POST') {
    const id = generate[1]
    if (!UUID_RE.test(id)) return json({ ok: false, reason: 'not_found' }, 404)
    const body = await readJson(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    const bundle = await store.getMeeting(id)
    if (!bundle) return json({ ok: false, reason: 'not_found' }, 404)
    if (!(await store.isMember(user.id, bundle.meeting.workspace_id))) {
      return json({ ok: false, reason: 'forbidden' }, 403)
    }
    const generated = await generateMeetingNotes(store, id, env, body.value, overrides.fetchImpl)
    if (!generated.ok) {
      const status = generated.reason === 'not_ready' ? 409 : generated.reason === 'empty' ? 422 : 404
      return json({ ok: false, reason: generated.reason }, status)
    }
    log('notes.generate', { ok: true, id, mode: generated.mode })
    return json({
      ok: true,
      meetingId: id,
      mode: generated.mode,
      model: generated.model,
      summary: generated.summary,
    })
  }

  if (path === '/api/meetings/sync/delete' && request.method === 'POST') {
    const body = await readJson(request)
    if (body.error) return json({ ok: false, reason: 'invalid' }, 400)
    const clientId = asString(body.value.clientId, 128)
    if (!clientId) return json({ ok: false, reason: 'client' }, 400)
    await store.ensureProfile(user.id)
    let workspaceId = typeof body.value.workspaceId === 'string' ? body.value.workspaceId : ''
    if (!workspaceId) workspaceId = await store.ensurePersonalWorkspace(user.id, user.email)
    if (!UUID_RE.test(workspaceId) || !(await store.isMember(user.id, workspaceId))) {
      return json({ ok: false, reason: 'forbidden' }, 403)
    }
    const meetingId = await store.deleteByClient(workspaceId, clientId)
    log('delete', { ok: true, clientId, deleted: Boolean(meetingId) })
    return json({ ok: true, meetingId, clientId, deleted: Boolean(meetingId) })
  }

  const detail = path.match(/^\/api\/meetings\/([^/]+)$/)
  if (detail && (request.method === 'GET' || request.method === 'DELETE')) {
    const id = detail[1]
    if (!UUID_RE.test(id)) return json({ ok: false, reason: 'not_found' }, 404)
    const bundle = await store.getMeeting(id)
    if (!bundle) return json({ ok: false, reason: 'not_found' }, 404)
    if (!(await store.isMember(user.id, bundle.meeting.workspace_id))) {
      return json({ ok: false, reason: 'forbidden' }, 403)
    }
    if (request.method === 'DELETE') {
      await store.deleteMeeting(id)
      log('delete', { ok: true, id })
      return json({ ok: true, meetingId: id, deleted: true })
    }
    log('get', { ok: true, id })
    return json({ ok: true, ...bundle })
  }

  return json({ ok: false, reason: 'not_found' }, 404)
}
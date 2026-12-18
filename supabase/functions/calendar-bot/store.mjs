function serviceHeaders(serviceKey, extra) {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    ...(extra || {}),
  }
}

export function createSupabaseCalendarBot({ url, serviceKey, fetchImpl }) {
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
      // Reserve null for rejected credentials; propagate auth service outages.
      if (response.status === 401 || response.status === 403) return null
      if (!response.ok) {
        const error = new Error('supabase')
        error.reason = 'unavailable'
        throw error
      }
      const user = await response.json().catch(() => null)
      if (!user || typeof user.id !== 'string') return null
      const email = typeof user.email === 'string' ? user.email : ''
      return { id: user.id, email }
    },
    async listEnabledConnections() {
      const rows = await rest('calendar_bot_connections?enabled=eq.true&select=connection_id,user_id,provider,account_email,refresh_token_stub')
      return Array.isArray(rows) ? rows : []
    },
    async getConnection(connectionId) {
      const rows = await rest(
        `calendar_bot_connections?connection_id=eq.${encodeURIComponent(connectionId)}&select=connection_id,user_id,provider,account_email,refresh_token_stub,enabled&limit=1`,
      )
      return Array.isArray(rows) && rows[0] ? rows[0] : null
    },
    async getPolicy(connectionId) {
      const rows = await rest(
        `calendar_bot_join_policies?connection_id=eq.${encodeURIComponent(connectionId)}&select=kind,config&limit=1`,
      )
      return Array.isArray(rows) && rows[0] ? rows[0] : null
    },
    async connectionsForUser(userId) {
      const rows = await rest(
        `calendar_bot_connections?user_id=eq.${encodeURIComponent(userId)}&enabled=eq.true&select=connection_id,user_id,provider,account_email,enabled&order=updated_at.desc`,
      )
      return Array.isArray(rows) ? rows : []
    },
    async upsertGoogleConnection({ userId, accountEmail, refreshToken }) {
      const email = String(accountEmail || '').trim()
      const existing = await rest(
        `calendar_bot_connections?user_id=eq.${encodeURIComponent(userId)}&account_email=eq.${encodeURIComponent(email)}&select=connection_id&limit=1`,
      )
      const now = new Date().toISOString()
      if (Array.isArray(existing) && existing[0]) {
        const id = existing[0].connection_id
        const rows = await rest(`calendar_bot_connections?connection_id=eq.${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ refresh_token_stub: refreshToken, enabled: true, updated_at: now }),
        })
        return Array.isArray(rows) ? rows[0] : rows
      }
      const created = await rest('calendar_bot_connections', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          user_id: userId,
          provider: 'google',
          account_email: email,
          refresh_token_stub: refreshToken,
          enabled: true,
        }),
      })
      const row = Array.isArray(created) ? created[0] : created
      if (row && row.connection_id) {
        await rest('calendar_bot_join_policies', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ connection_id: row.connection_id, kind: 'all', config: {} }),
        }).catch(() => null)
      }
      return row
    },
    async listPreferences(connectionId) {
      const rows = await rest(
        `calendar_bot_event_prefs?connection_id=eq.${encodeURIComponent(connectionId)}&select=event_id,preference`,
      )
      const map = {}
      for (const row of Array.isArray(rows) ? rows : []) {
        if (row && typeof row.event_id === 'string' && typeof row.preference === 'string') map[row.event_id] = row.preference
      }
      return map
    },
    async setPreference(connectionId, eventId, preference) {
      if (!preference) {
        await rest(
          `calendar_bot_event_prefs?connection_id=eq.${encodeURIComponent(connectionId)}&event_id=eq.${encodeURIComponent(eventId)}`,
          { method: 'DELETE', headers: { Prefer: 'return=minimal' } },
        )
        return
      }
      await rest('calendar_bot_event_prefs?on_conflict=connection_id,event_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          connection_id: connectionId,
          event_id: eventId,
          preference,
          updated_at: new Date().toISOString(),
        }),
      })
    },
    async dispatchedEventIds(connectionId) {
      const rows = await rest(
        `calendar_bot_dispatches?connection_id=eq.${encodeURIComponent(connectionId)}&select=event_id`,
      )
      return (Array.isArray(rows) ? rows : []).map((row) => row && row.event_id).filter((id) => typeof id === 'string')
    },
    async recordDispatch(connectionId, eventId, meetingUrl) {
      await rest('calendar_bot_dispatches?on_conflict=connection_id,event_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          connection_id: connectionId,
          event_id: eventId,
          meeting_url: meetingUrl,
          scheduled_at: new Date().toISOString(),
        }),
      })
    },
  }
}

export function createMemoryCalendarBot(seed = {}) {
  const connections = new Map(Object.entries(seed.connections || {}))
  const policies = new Map(Object.entries(seed.policies || {}))
  const users = new Map(Object.entries(seed.users || {}))
  const preferences = new Map()
  const dispatches = new Map()

  for (const [connectionId, rows] of Object.entries(seed.preferences || {})) {
    preferences.set(connectionId, new Map(Object.entries(rows || {})))
  }

  return {
    async listEnabledConnections() {
      return [...connections.values()].filter((row) => row.enabled !== false)
    },
    async getConnection(connectionId) {
      return connections.get(connectionId) || null
    },
    async getPolicy(connectionId) {
      return policies.get(connectionId) || null
    },
    async userFromToken(token) {
      if (!token) return null
      return users.get(token) || null
    },
    async connectionsForUser(userId) {
      return [...connections.values()].filter((row) => row.user_id === userId && row.enabled !== false)
    },
    async upsertGoogleConnection({ userId, accountEmail, refreshToken }) {
      const email = String(accountEmail || '').trim().toLowerCase()
      let row = [...connections.values()].find(
        (item) => item.user_id === userId && String(item.account_email || '').toLowerCase() === email,
      )
      if (!row) {
        const connection_id = `00000000-0000-4000-8000-${String(connections.size + 1).padStart(12, '0')}`
        row = {
          connection_id,
          user_id: userId,
          provider: 'google',
          account_email: String(accountEmail || '').trim(),
          refresh_token_stub: refreshToken,
          enabled: true,
        }
        connections.set(connection_id, row)
        if (!policies.has(connection_id)) policies.set(connection_id, { kind: 'all', config: {} })
      } else {
        row.refresh_token_stub = refreshToken
        row.enabled = true
        row.account_email = String(accountEmail || '').trim()
      }
      return row
    },
    async listPreferences(connectionId) {
      const map = preferences.get(connectionId)
      return map ? Object.fromEntries(map) : {}
    },
    async setPreference(connectionId, eventId, preference) {
      if (!preferences.has(connectionId)) preferences.set(connectionId, new Map())
      const map = preferences.get(connectionId)
      if (!preference) map.delete(eventId)
      else map.set(eventId, preference)
    },
    async dispatchedEventIds(connectionId) {
      return [...(dispatches.get(connectionId) || [])]
    },
    async recordDispatch(connectionId, eventId) {
      if (!dispatches.has(connectionId)) dispatches.set(connectionId, new Set())
      dispatches.get(connectionId).add(eventId)
    },
    _setConnection(connectionId, row) {
      connections.set(connectionId, row)
    },
    _setPolicy(connectionId, row) {
      policies.set(connectionId, row)
    },
  }
}
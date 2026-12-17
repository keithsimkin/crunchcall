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
    async listConnectionsForUser(userId) {
      const rows = await rest(
        `calendar_bot_connections?user_id=eq.${encodeURIComponent(userId)}&enabled=eq.true&select=connection_id,user_id,provider,account_email,refresh_token_stub,enabled`,
      )
      return Array.isArray(rows) ? rows : []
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
  }
}

export function createMemoryCalendarBot(seed = {}) {
  const connections = new Map(Object.entries(seed.connections || {}))
  const policies = new Map(Object.entries(seed.policies || {}))
  const users = seed.users || {}

  return {
    async userFromToken(token) {
      if (!token) return null
      return users[token] || null
    },
    async listConnectionsForUser(userId) {
      return [...connections.values()].filter((row) => row.user_id === userId && row.enabled !== false)
    },
    async listEnabledConnections() {
      return [...connections.values()].filter((row) => row.enabled !== false)
    },
    async getConnection(connectionId) {
      return connections.get(connectionId) || null
    },
    async getPolicy(connectionId) {
      return policies.get(connectionId) || null
    },
    _setConnection(connectionId, row) {
      connections.set(connectionId, row)
    },
    _setPolicy(connectionId, row) {
      policies.set(connectionId, row)
    },
  }
}
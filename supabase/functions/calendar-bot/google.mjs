// TODO: Exchange refresh_token_stub for an access token and call Google Calendar API.

export async function listUpcomingGoogleEvents(connection, overrides = {}) {
  const fetchImpl = overrides.fetchImpl || fetch
  const refresh = connection && connection.refresh_token_stub
  if (!refresh || String(refresh).startsWith('stub:')) {
    return { ok: true, events: [], source: 'stub' }
  }
  void fetchImpl
  return { ok: false, reason: 'google_refresh_not_implemented' }
}
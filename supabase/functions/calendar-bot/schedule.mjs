export function createScheduleBot(env, overrides = {}) {
  const fetchImpl = overrides.fetchImpl || fetch
  const schedule =
    overrides.scheduleBot ||
    (async (meetingUrl, event, meta = {}) => {
      const base = String((env && env.BOT_SCHEDULE_URL) || '').replace(/\/+$/, '')
      if (!base) {
        return { ok: false, reason: 'no_schedule_url' }
      }
      const path = base.endsWith('/api/bot/schedule') ? '' : '/api/bot/schedule'
      const response = await fetchImpl(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          meetingUrl,
          meetingId: event.id,
          eventId: event.id,
          title: event.title,
          start: event.start,
          end: event.end,
          joinAt: new Date(event.start).toISOString(),
          ...meta,
        }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) return { ok: false, reason: 'schedule_failed', status: response.status, payload }
      return { ok: true, payload }
    })
  return schedule
}
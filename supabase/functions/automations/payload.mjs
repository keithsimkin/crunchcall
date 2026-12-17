export function integrationConfig(integration) {
  const config = integration && integration.config
  return config && typeof config === 'object' ? config : {}
}

function line(value) {
  return String(value || '').replace(/[\r\n]+/g, ' ').trim()
}

export function summaryText(meeting) {
  const lines = [line(meeting && meeting.title) || 'Meeting']
  const summary = String((meeting && meeting.summary) || '').trim()
  if (summary) lines.push('', summary.slice(0, 2000))
  const takeaways = Array.isArray(meeting && meeting.takeaways) ? meeting.takeaways : []
  if (takeaways.length) {
    lines.push('', 'Takeaways:')
    for (const item of takeaways.slice(0, 8)) lines.push(`• ${line(item).slice(0, 300)}`)
  }
  const actions = Array.isArray(meeting && meeting.actionItems) ? meeting.actionItems : []
  if (actions.length) {
    lines.push('', 'Actions:')
    for (const item of actions.slice(0, 30)) {
      const who = item && item.owner ? ` — ${line(item.owner).slice(0, 80)}` : ''
      const due = item && item.due ? ` (due ${line(item.due).slice(0, 40)})` : ''
      lines.push(`• ${line(item && item.text).slice(0, 300)}${who}${due}`)
    }
  }
  return lines.join('\n').slice(0, 3500)
}

export function webhookPayload(meeting, event) {
  const name =
    event === 'action_item.created' ? 'action_item.created' : event === 'meeting.ready' ? 'meeting.ready' : 'meeting.summary'
  const body = {
    event: name,
    meeting: {
      id: meeting.id,
      title: meeting.title,
      summary: meeting.summary || '',
      takeaways: meeting.takeaways || [],
      actionItems: meeting.actionItems || [],
      startedAt: meeting.startedAt ?? null,
      endedAt: meeting.endedAt ?? null,
      emails: meeting.emails || [],
    },
  }
  if (meeting.actionItem) body.actionItem = meeting.actionItem
  return body
}

export function firstEmail(meeting, options, config) {
  const candidates = [options && options.email, config && config.email, ...(Array.isArray(meeting && meeting.emails) ? meeting.emails : [])]
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue
    const email = candidate.trim()
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return email.slice(0, 200)
  }
  return ''
}

export function htmlEscape(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

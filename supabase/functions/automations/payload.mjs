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

export function textSetting(options, config, key) {
  const fromOptions = options && options[key]
  if (typeof fromOptions === 'string' && fromOptions.trim()) return fromOptions.trim()
  const fromConfig = config && config[key]
  if (typeof fromConfig === 'string' && fromConfig.trim()) return fromConfig.trim()
  return ''
}

export function meetingSubject(meeting) {
  return String((meeting && meeting.title) || 'Meeting').replace(/[\r\n]+/g, ' ').trim().slice(0, 200) || 'Meeting'
}

export function actionTargets(meeting) {
  if (meeting && meeting.actionItem && meeting.actionItem.text) return [meeting.actionItem]
  const items = Array.isArray(meeting && meeting.actionItems) ? meeting.actionItems.filter((item) => item && item.text) : []
  if (items.length) return items.slice(0, 20)
  return [{ text: meetingSubject(meeting) }]
}

function pushEmails(raw, into) {
  if (typeof raw !== 'string') return
  for (const part of raw.split(/[,;\s]+/)) {
    const email = part.trim()
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) into.push(email.slice(0, 200))
  }
}

export function recipientList(meeting, options, config) {
  const found = []
  pushEmails(options && options.to, found)
  pushEmails(config && config.to, found)
  if (!found.length && Array.isArray(meeting && meeting.emails)) {
    for (const email of meeting.emails) pushEmails(email, found)
  }
  return [...new Set(found)].slice(0, 10)
}

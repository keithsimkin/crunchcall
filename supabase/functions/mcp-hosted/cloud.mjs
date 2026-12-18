/**
 * @param {{ meeting: Record<string, unknown>, notes: Record<string, unknown> | null, utterances: Record<string, unknown>[] }} bundle
 */
export function toToolMeeting(bundle) {
  const meeting = bundle.meeting || {}
  const notes = bundle.notes || {}
  const utterances = Array.isArray(bundle.utterances) ? bundle.utterances : []
  const summary = typeof notes.summary === 'string' && notes.summary ? notes.summary : typeof meeting.preview === 'string' ? meeting.preview : ''
  return {
    id: String(meeting.id || ''),
    title: typeof meeting.title === 'string' ? meeting.title : '',
    status: typeof meeting.status === 'string' ? meeting.status : 'ready',
    people: Array.isArray(meeting.people) ? meeting.people : [],
    topics: Array.isArray(meeting.topics) ? meeting.topics : [],
    source: typeof meeting.source === 'string' ? meeting.source : '',
    summary,
    utterances: utterances.map((line) => ({
      at: typeof line.at === 'string' ? line.at : typeof line.at_label === 'string' ? line.at_label : '',
      speaker: typeof line.speaker === 'string' ? line.speaker : '',
      text: typeof line.text === 'string' ? line.text : '',
    })),
  }
}

/**
 * @param {{ memberWorkspaceIds: Function, listMeetings: Function, getMeeting: Function }} store
 * @param {string} userId
 */
export async function loadCloudMeetings(store, userId) {
  const workspaceIds = await store.memberWorkspaceIds(userId)
  const rows = workspaceIds.length ? await store.listMeetings(workspaceIds) : []
  /** @type {ReturnType<typeof toToolMeeting>[]} */
  const meetings = []
  for (const row of rows.slice(0, 40)) {
    if (!row || typeof row.id !== 'string') continue
    const bundle = await store.getMeeting(row.id)
    if (!bundle) continue
    meetings.push(toToolMeeting(bundle))
  }
  return meetings
}

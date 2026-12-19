const SITE_URL = 'https://annotated.click'

export type CloudMeetingSummary = {
  id: string
  workspace_id: string
  client_id: string | null
  title: string
  status: string
  started_at: string | null
  ended_at: string | null
  source: string
  people: string[]
  topics: string[]
  preview: string
  updated_at: string
}

export type CloudNotes = {
  summary: string
  takeaways: string[]
  markdown: string
  updated_at: string
}

export type CloudUtterance = {
  id: string
  client_id: string | null
  speaker: string
  you: boolean
  at_label: string
  text: string
  seq: number
}

export type CloudAction = {
  id: string
  text: string
  owner: string | null
  due: string | null
}

export type CloudMeetingDetail = {
  meeting: CloudMeetingSummary
  notes: CloudNotes | null
  utterances: CloudUtterance[]
  actionItems: CloudAction[]
}

export type MeetingsOk<T> = { ok: true } & T
export type MeetingsResult<T> = MeetingsOk<T> | { ok: false; message: string }

type FetchLike = typeof fetch

function unavailableMessage(path: string) {
  return `Cloud meetings are not available yet — the server returned 404 for ${path}.`
}

async function failureMessage(response: Response, path: string): Promise<string> {
  if (response.status === 404) return unavailableMessage(path)
  const detail = await response.text().catch(() => '')
  const trimmed = detail.trim().slice(0, 200)
  return trimmed ? `Cloud request failed (${response.status}): ${trimmed}` : `Cloud request failed (${response.status}). Try again later.`
}

export async function meetingsRequest(
  accessToken: string,
  path: string,
  init: RequestInit = {},
  fetchImpl: FetchLike = fetch,
): Promise<MeetingsResult<{ status: number; body: unknown }>> {
  const token = accessToken.trim()
  if (!token) return { ok: false, message: 'Sign in to your annotated account first.' }
  const url = path.startsWith('http') ? path : `${SITE_URL}${path}`
  let response: Response
  try {
    response = await fetchImpl(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    })
  } catch {
    return { ok: false, message: 'Could not reach annotated.click. Check your connection and try again.' }
  }
  if (!response.ok) {
    return { ok: false, message: await failureMessage(response, path) }
  }
  const body = await response.json().catch(() => null)
  return { ok: true, status: response.status, body }
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item) => typeof item === 'string')
}

export function asCloudMeeting(value: unknown): CloudMeetingSummary | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  if (typeof row.id !== 'string' || typeof row.title !== 'string') return null
  return {
    id: row.id,
    workspace_id: typeof row.workspace_id === 'string' ? row.workspace_id : '',
    client_id: typeof row.client_id === 'string' ? row.client_id : null,
    title: row.title,
    status: typeof row.status === 'string' ? row.status : 'ready',
    started_at: typeof row.started_at === 'string' ? row.started_at : null,
    ended_at: typeof row.ended_at === 'string' ? row.ended_at : null,
    source: typeof row.source === 'string' ? row.source : '',
    people: asStringArray(row.people),
    topics: asStringArray(row.topics),
    preview: typeof row.preview === 'string' ? row.preview : '',
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : '',
  }
}

export async function listCloudMeetings(accessToken: string, fetchImpl?: FetchLike): Promise<MeetingsResult<{ meetings: CloudMeetingSummary[] }>> {
  const result = await meetingsRequest(accessToken, '/api/meetings', { method: 'GET' }, fetchImpl)
  if (!result.ok) return result
  const body = result.body as { meetings?: unknown } | null
  const meetings = Array.isArray(body?.meetings) ? body.meetings.map(asCloudMeeting).filter((row): row is CloudMeetingSummary => Boolean(row)) : []
  return { ok: true, meetings }
}

export async function getCloudMeeting(accessToken: string, meetingId: string, fetchImpl?: FetchLike): Promise<MeetingsResult<{ detail: CloudMeetingDetail }>> {
  const result = await meetingsRequest(accessToken, `/api/meetings/${encodeURIComponent(meetingId)}`, { method: 'GET' }, fetchImpl)
  if (!result.ok) return result
  const body = result.body as { meeting?: unknown; notes?: unknown; utterances?: unknown; actionItems?: unknown } | null
  const meeting = asCloudMeeting(body?.meeting)
  if (!meeting) return { ok: false, message: 'Cloud meeting was missing from the response.' }
  const notesRaw = body?.notes && typeof body.notes === 'object' ? (body.notes as Record<string, unknown>) : null
  const notes = notesRaw
    ? {
        summary: typeof notesRaw.summary === 'string' ? notesRaw.summary : '',
        takeaways: asStringArray(notesRaw.takeaways),
        markdown: typeof notesRaw.markdown === 'string' ? notesRaw.markdown : '',
        updated_at: typeof notesRaw.updated_at === 'string' ? notesRaw.updated_at : '',
      }
    : null
  const utterances = Array.isArray(body?.utterances)
    ? body.utterances.flatMap((line) => {
        if (!line || typeof line !== 'object') return []
        const row = line as Record<string, unknown>
        if (typeof row.text !== 'string') return []
        return [
          {
            id: typeof row.id === 'string' ? row.id : '',
            client_id: typeof row.client_id === 'string' ? row.client_id : null,
            speaker: typeof row.speaker === 'string' ? row.speaker : '',
            you: row.you === true,
            at_label: typeof row.at_label === 'string' ? row.at_label : '',
            text: row.text,
            seq: typeof row.seq === 'number' ? row.seq : 0,
          },
        ]
      })
    : []
  const actionItems = Array.isArray(body?.actionItems)
    ? body.actionItems.flatMap((item) => {
        if (!item || typeof item !== 'object') return []
        const row = item as Record<string, unknown>
        if (typeof row.text !== 'string') return []
        return [
          {
            id: typeof row.id === 'string' ? row.id : row.text,
            text: row.text,
            owner: typeof row.owner === 'string' ? row.owner : null,
            due: typeof row.due === 'string' ? row.due : null,
          },
        ]
      })
    : []
  return { ok: true, detail: { meeting, notes, utterances, actionItems } }
}

export async function deleteCloudMeeting(
  accessToken: string,
  target: { meetingId?: string; clientId?: string },
  fetchImpl?: FetchLike,
): Promise<MeetingsResult<{ deleted: boolean }>> {
  if (target.clientId) {
    const result = await meetingsRequest(
      accessToken,
      '/api/meetings/sync/delete',
      { method: 'POST', body: JSON.stringify({ clientId: target.clientId }) },
      fetchImpl,
    )
    if (!result.ok) return result
    const body = result.body as { deleted?: unknown } | null
    return { ok: true, deleted: body?.deleted !== false }
  }
  if (!target.meetingId) return { ok: false, message: 'Choose a cloud meeting to delete.' }
  const result = await meetingsRequest(
    accessToken,
    `/api/meetings/${encodeURIComponent(target.meetingId)}`,
    { method: 'DELETE' },
    fetchImpl,
  )
  if (!result.ok) return result
  return { ok: true, deleted: true }
}

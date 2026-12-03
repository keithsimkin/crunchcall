/** Payload for POST /api/meetings/sync/upload — see docs/CIRCLEBACK_PARITY.md */

export type MeetingSyncMeeting = {
  id: string
  title: string
  startedAt: number | null
  endedAt: number | null
  status: string
  createdAt: number
  updatedAt: number
}

export type MeetingSyncNotes = {
  summary: string
  takeaways: string[]
  markdown: string
  updatedAt: number
}

export type MeetingSyncUtterance = {
  id: string
  speaker: string | null
  text: string
  startedAt: number | null
  endedAt: number | null
  seq: number
}

export type MeetingSyncPayload = {
  meeting: MeetingSyncMeeting
  notes: MeetingSyncNotes | null
  utterances: MeetingSyncUtterance[]
}
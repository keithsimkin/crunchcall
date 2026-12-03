import type { EngineMeeting, EngineNotes, EngineUtterance } from '../desk/present'
import type { MeetingSyncPayload } from './types'

export function buildMeetingSyncPayload(
  meeting: EngineMeeting,
  notes: EngineNotes | null,
  utterances: EngineUtterance[],
): MeetingSyncPayload {
  return {
    meeting: {
      id: meeting.id,
      title: meeting.title,
      startedAt: meeting.startedAt ?? null,
      endedAt: meeting.endedAt ?? null,
      status: meeting.status,
      createdAt: meeting.createdAt,
      updatedAt: meeting.updatedAt,
    },
    notes: notes
      ? {
          summary: notes.summary,
          takeaways: notes.takeaways,
          markdown: notes.markdown,
          updatedAt: notes.updatedAt,
        }
      : null,
    utterances: utterances
      .slice()
      .sort((a, b) => a.seq - b.seq)
      .map((line) => ({
        id: line.id,
        speaker: line.speaker?.trim() || null,
        text: line.text,
        startedAt: line.startedAt ?? null,
        endedAt: line.endedAt ?? null,
        seq: line.seq,
      })),
  }
}
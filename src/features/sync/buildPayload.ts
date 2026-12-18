import type { EngineAction, EngineMeeting, EngineNotes, EngineUtterance } from '../desk/present'
import type { MeetingSyncPayload } from './types'

export function buildMeetingSyncPayload(
  meeting: EngineMeeting,
  notes: EngineNotes | null,
  utterances: EngineUtterance[],
  actions: EngineAction[] = [],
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
      source: 'desktop',
      preview: notes?.summary ?? '',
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
    actions: actions
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((item) => ({
        id: item.id,
        text: item.text,
        owner: item.owner ?? null,
        due: item.due ?? null,
      })),
  }
}
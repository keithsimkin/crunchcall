import { describe, expect, test } from 'bun:test'
import { buildMeetingSyncPayload } from './buildPayload'
import type { EngineMeeting, EngineNotes, EngineUtterance } from '../desk/present'

describe('buildMeetingSyncPayload', () => {
  test('orders utterances by seq', () => {
    const meeting: EngineMeeting = {
      id: 'm-1',
      title: 'Stand-up',
      startedAt: 1,
      endedAt: 2,
      status: 'ready',
      createdAt: 1,
      updatedAt: 2,
    }
    const notes: EngineNotes = {
      meetingId: 'm-1',
      summary: 'Hi',
      takeaways: ['Ship'],
      markdown: '# Hi',
      updatedAt: 2,
    }
    const utterances: EngineUtterance[] = [
      { id: 'u2', meetingId: 'm-1', speaker: 'Alex', text: 'Second', seq: 2, createdAt: 2 },
      { id: 'u1', meetingId: 'm-1', speaker: 'You', text: 'First', seq: 1, createdAt: 1 },
    ]
    const payload = buildMeetingSyncPayload(meeting, notes, utterances)
    expect(payload.utterances.map((line) => line.seq)).toEqual([1, 2])
    expect(payload.notes?.summary).toBe('Hi')
    expect(payload.meeting.preview).toBe('Hi')
    expect(payload.meeting.source).toBe('desktop')
    expect(payload.actions).toEqual([])
  })
})
import type { Meeting, MeetingDetail } from '../types/meeting';
import { apiRequest } from './client';
import { mapMeetingDetail, mapMeetingRow, rowsFromPayload } from './shape';

export type MeetingListResult = {
  ok: boolean;
  meetings: Meeting[];
  status: number;
  reason?: string;
};

export type MeetingDetailResult = {
  ok: boolean;
  meeting: MeetingDetail | null;
  status: number;
  reason?: string;
};

export async function listMeetings(): Promise<MeetingListResult> {
  const result = await apiRequest<unknown>('/api/meetings', { method: 'GET' });
  if (!result.ok) {
    return { ok: false, meetings: [], status: result.status, reason: result.error };
  }
  const meetings = rowsFromPayload(result.data, 'meetings')
    .map((row) => mapMeetingRow(row))
    .filter((row): row is Meeting => row != null);
  return { ok: true, meetings, status: result.status };
}

export async function getMeeting(id: string): Promise<MeetingDetailResult> {
  const result = await apiRequest<unknown>(`/api/meetings/${encodeURIComponent(id)}`, { method: 'GET' });
  if (!result.ok) {
    return { ok: false, meeting: null, status: result.status, reason: result.error };
  }
  return { ok: true, meeting: mapMeetingDetail(result.data), status: result.status };
}

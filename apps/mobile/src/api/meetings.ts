import { apiRequest } from './client';
import type { Meeting, UpcomingEvent } from '../types/meeting';

/**
 * Cloud meetings API (Phase 5+). Endpoints are not live yet; callers fall back to empty lists.
 */
const MEETINGS_BASE = '/api/meetings';

export async function listMeetings(): Promise<Meeting[]> {
  const { ok, data } = await apiRequest<Meeting[] | { meetings?: Meeting[] }>(MEETINGS_BASE, {
    method: 'GET',
  });
  if (!ok || !data) return [];
  if (Array.isArray(data)) return data;
  return data.meetings ?? [];
}

export async function getMeeting(id: string): Promise<Meeting | null> {
  const { ok, data } = await apiRequest<Meeting>(`${MEETINGS_BASE}/${encodeURIComponent(id)}`, {
    method: 'GET',
  });
  return ok && data ? data : null;
}

export async function listUpcoming(): Promise<UpcomingEvent[]> {
  const { ok, data } = await apiRequest<UpcomingEvent[] | { events?: UpcomingEvent[] }>(
    `${MEETINGS_BASE}/upcoming`,
    { method: 'GET' },
  );
  if (!ok || !data) return [];
  if (Array.isArray(data)) return data;
  return data.events ?? [];
}
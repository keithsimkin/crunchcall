import type { CalendarConnectionStatus, UpcomingEvent } from '../types/meeting';
import { apiRequest } from './client';
import { mapCalendarEvent, mapConnections } from './shape';

export type CalendarUpcomingResult = {
  ok: boolean;
  events: UpcomingEvent[];
  connections: CalendarConnectionStatus[];
  status: number;
  reason?: string;
};

export async function listCalendarUpcoming(): Promise<CalendarUpcomingResult> {
  const result = await apiRequest<Record<string, unknown>>('/api/calendar-bot/upcoming', { method: 'GET' });
  if (!result.ok || !result.data) {
    return {
      ok: false,
      events: [],
      connections: [],
      status: result.status,
      reason: result.error,
    };
  }
  const events = (Array.isArray(result.data.events) ? result.data.events : [])
    .map((row) => mapCalendarEvent(row))
    .filter((row): row is UpcomingEvent => row != null);
  return {
    ok: true,
    events,
    connections: mapConnections(result.data.connections, result.data.source),
    status: result.status,
  };
}

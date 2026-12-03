export type MeetingStatus = 'draft' | 'live' | 'processing' | 'ready';

export type Meeting = {
  id: string;
  title: string;
  startedAt: number | null;
  endedAt: number | null;
  status: MeetingStatus;
  summary?: string | null;
};

export type UpcomingEvent = {
  id: string;
  title: string;
  startsAt: number;
  joinUrl?: string | null;
};
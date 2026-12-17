export type MeetingStatus = 'draft' | 'live' | 'processing' | 'ready' | string;

export type Meeting = {
  id: string;
  title: string;
  startedAt: number | null;
  endedAt: number | null;
  status: MeetingStatus;
  summary: string | null;
  preview: string | null;
  source: string | null;
  people: string[];
  topics: string[];
  workspaceId: string | null;
};

export type Utterance = {
  id: string;
  speaker: string;
  text: string;
  at: string;
};

export type ActionItem = {
  id: string;
  text: string;
  owner: string | null;
  due: string | null;
};

export type MeetingDetail = Meeting & {
  markdown: string | null;
  takeaways: string[];
  utterances: Utterance[];
  actionItems: ActionItem[];
};

export type UpcomingEvent = {
  id: string;
  title: string;
  startsAt: number;
  endsAt: number | null;
  joinUrl: string | null;
  source: 'calendar' | 'meeting';
  connectionId: string | null;
};

export type CalendarConnectionStatus = {
  connectionId: string;
  accountEmail: string;
  source: string;
  ok: boolean;
  reason?: string;
};

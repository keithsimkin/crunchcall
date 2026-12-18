import type {
  ActionItem,
  CalendarConnectionStatus,
  Meeting,
  MeetingDetail,
  UpcomingEvent,
  Utterance,
} from '../types/meeting';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim());
}

export function timeOf(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e12 ? Math.round(value * 1000) : Math.round(value);
  }
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  if (value && typeof value === 'object' && 'dateTime' in value) {
    return timeOf((value as { dateTime?: unknown }).dateTime);
  }
  if (value && typeof value === 'object' && 'date' in value) {
    return timeOf((value as { date?: unknown }).date);
  }
  return null;
}

export function formatWhen(ts: number | null): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function rowsFromPayload(data: unknown, key: string): unknown[] {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  const value = (data as Record<string, unknown>)[key];
  return Array.isArray(value) ? value : [];
}

export function mapMeetingRow(raw: unknown): Meeting | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const id = stringOf(row.id);
  if (!id) return null;
  const nested = row.notes && typeof row.notes === 'object' ? (row.notes as Record<string, unknown>) : null;
  const summary = stringOf(nested?.summary) || stringOf(row.summary) || null;
  return {
    id,
    title: stringOf(row.title) || 'Untitled meeting',
    status: stringOf(row.status) || 'draft',
    startedAt: timeOf(row.startedAt ?? row.started_at),
    endedAt: timeOf(row.endedAt ?? row.ended_at),
    summary,
    preview: stringOf(row.preview) || null,
    source: stringOf(row.source) || null,
    people: stringArray(row.people),
    topics: stringArray(row.topics),
    workspaceId: stringOf(row.workspaceId ?? row.workspace_id) || null,
  };
}

function mapUtterance(raw: unknown, index: number): Utterance | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const text = stringOf(row.text);
  if (!text) return null;
  return {
    id: stringOf(row.id) || `line-${index}`,
    speaker: stringOf(row.speaker) || 'Speaker',
    text,
    at: stringOf(row.at) || stringOf(row.at_label),
  };
}

function mapAction(raw: unknown, index: number): ActionItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const text = stringOf(row.text);
  if (!text) return null;
  return {
    id: stringOf(row.id) || `action-${index}`,
    text,
    owner: stringOf(row.owner) || null,
    due: stringOf(row.due) || null,
  };
}

export function mapMeetingDetail(data: unknown): MeetingDetail | null {
  if (!data || typeof data !== 'object') return null;
  const payload = data as Record<string, unknown>;
  const source = payload.meeting && typeof payload.meeting === 'object' ? payload.meeting : payload;
  const base = mapMeetingRow(source);
  if (!base) return null;
  const notes = payload.notes && typeof payload.notes === 'object' ? (payload.notes as Record<string, unknown>) : null;
  const summary = stringOf(notes?.summary) || base.summary;
  const utterancesRaw = Array.isArray(payload.utterances) ? payload.utterances : [];
  const actionsRaw = Array.isArray(payload.actionItems)
    ? payload.actionItems
    : Array.isArray(payload.actions)
      ? payload.actions
      : [];
  return {
    ...base,
    summary,
    markdown: stringOf(notes?.markdown) || null,
    takeaways: stringArray(notes?.takeaways),
    utterances: utterancesRaw
      .map((row, index) => mapUtterance(row, index))
      .filter((row): row is Utterance => row != null),
    actionItems: actionsRaw
      .map((row, index) => mapAction(row, index))
      .filter((row): row is ActionItem => row != null),
  };
}

export function mapCalendarEvent(raw: unknown): UpcomingEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const id = stringOf(row.id);
  const title = stringOf(row.title) || stringOf(row.summary);
  if (!id || !title) return null;
  const startsAt = timeOf(row.startsAt ?? row.start);
  if (startsAt == null) return null;
  const joinUrl =
    stringOf(row.joinUrl) || stringOf(row.meetingUrl) || stringOf(row.hangoutLink) || stringOf(row.conferenceUrl) || '';
  return {
    id,
    title,
    startsAt,
    endsAt: timeOf(row.endsAt ?? row.end),
    joinUrl: joinUrl || null,
    source: 'calendar',
    connectionId: stringOf(row.connectionId) || null,
  };
}

export function mapConnections(raw: unknown, fallbackSource?: unknown): CalendarConnectionStatus[] {
  if (!Array.isArray(raw)) {
    if (typeof fallbackSource === 'string' && fallbackSource) {
      return [{ connectionId: '', accountEmail: '', source: fallbackSource, ok: true }];
    }
    return [];
  }
  const connections: CalendarConnectionStatus[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const connectionId = stringOf(row.connectionId ?? row.connection_id);
    const source = stringOf(row.source);
    if (!connectionId && !source) continue;
    const status: CalendarConnectionStatus = {
      connectionId,
      accountEmail: stringOf(row.accountEmail ?? row.account_email),
      source,
      ok: row.ok !== false,
    };
    const reason = stringOf(row.reason);
    if (reason) status.reason = reason;
    connections.push(status);
  }
  return connections;
}

const UPCOMING_WINDOW_MS = 48 * 60 * 60 * 1000;

export function meetingToUpcoming(meeting: Meeting, now = Date.now()): UpcomingEvent | null {
  const start = meeting.startedAt;
  const live = meeting.status === 'live';
  const soon =
    start != null &&
    start >= now - 5 * 60 * 1000 &&
    start <= now + UPCOMING_WINDOW_MS &&
    (meeting.endedAt == null || meeting.endedAt > now);
  if (!live && !soon) return null;
  return {
    id: meeting.id,
    title: meeting.title,
    startsAt: start ?? now,
    endsAt: meeting.endedAt,
    joinUrl: null,
    source: 'meeting',
    connectionId: null,
  };
}

export function mergeUpcoming(calendar: UpcomingEvent[], meetings: Meeting[], now = Date.now()): UpcomingEvent[] {
  const seen = new Set(calendar.map((event) => event.id));
  const extra = meetings
    .map((meeting) => meetingToUpcoming(meeting, now))
    .filter((event): event is UpcomingEvent => event != null && !seen.has(event.id));
  return [...calendar, ...extra].sort((left, right) => left.startsAt - right.startsAt);
}

export function upcomingNotice(input: {
  ok: boolean;
  status: number;
  reason?: string;
  connections: CalendarConnectionStatus[];
  eventCount: number;
}): string | null {
  if (!input.ok) {
    if (input.status === 401 || input.reason === 'auth') return 'Sign in again to load upcoming meetings.';
    if (input.status === 404) return 'Upcoming meetings are not on annotated.click yet.';
    if (input.status === 0 || input.reason === 'network') return 'Could not reach annotated.click.';
    if (input.status === 400) return 'The calendar API did not accept this session.';
    return 'Could not load upcoming meetings.';
  }
  if (input.eventCount > 0) return null;
  if (input.connections.length === 0) {
    return 'No Google calendar is connected to this account yet. Connect it from your account on the web, then refresh.';
  }
  if (input.connections.some((row) => !row.ok)) return 'Calendar could not be read. Pull to refresh.';
  if (input.connections.every((row) => row.source === 'stub')) {
    return 'Calendar is connected. Live Google events are not listed yet.';
  }
  return null;
}

/** Meet, Zoom, or Teams over https. Matches POST /api/bot/schedule. */
export function supportedBotUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'meet.google.com') return true;
  if (
    host === 'zoom.us' ||
    host.endsWith('.zoom.us') ||
    host === 'zoom.com' ||
    host.endsWith('.zoom.com') ||
    host === 'zoomgov.com' ||
    host.endsWith('.zoomgov.com')
  ) {
    return true;
  }
  return (
    host === 'teams.microsoft.com' ||
    host.endsWith('.teams.microsoft.com') ||
    host === 'teams.live.com' ||
    host.endsWith('.teams.live.com')
  );
}

export function botFailureMessage(reason: string | undefined): string {
  switch (reason) {
    case 'unconfigured':
      return 'Recall is not configured on the server yet.';
    case 'meeting_url':
      return 'This event has no supported Zoom, Meet, or Teams link.';
    case 'entitlement':
      return 'Sending a bot needs an active Pro subscription.';
    case 'workspace':
      return 'This account cannot schedule a bot in that workspace.';
    case 'meeting':
      return 'That meeting is not in your cloud library.';
    case 'unavailable':
      return 'The bot service could not save this request. Try again.';
    case 'pool_exhausted':
      return 'The bot pool is full. Try again shortly.';
    case 'recall':
      return 'Recall could not start the bot.';
    case 'network':
      return 'Could not reach annotated.click.';
    case 'auth':
      return 'Sign in again, then retry the bot.';
    default:
      return 'Could not schedule the bot.';
  }
}

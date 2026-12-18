import { expect, test } from 'bun:test';

import type { Meeting } from '../types/meeting';
import {
  botFailureMessage,
  mapCalendarEvent,
  mapMeetingDetail,
  mapMeetingRow,
  meetingToUpcoming,
  mergeUpcoming,
  supportedBotUrl,
  upcomingNotice,
} from './shape';

const NOW = Date.parse('2026-12-18T12:00:00.000Z');

test('mapMeetingRow reads cloud snake_case rows', () => {
  const meeting = mapMeetingRow({
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Product sync',
    status: 'ready',
    started_at: '2026-12-18T15:00:00.000Z',
    ended_at: '2026-12-18T15:30:00.000Z',
    preview: 'Shipped the overlay',
    people: ['Priya'],
    workspace_id: '22222222-2222-4222-8222-222222222222',
  });
  expect(meeting?.title).toBe('Product sync');
  expect(meeting?.startedAt).toBe(Date.parse('2026-12-18T15:00:00.000Z'));
  expect(meeting?.preview).toBe('Shipped the overlay');
  expect(meeting?.people).toEqual(['Priya']);
});

test('mapMeetingDetail joins notes, actions, and transcript', () => {
  const detail = mapMeetingDetail({
    meeting: {
      id: '11111111-1111-4111-8111-111111111111',
      title: 'Product sync',
      status: 'ready',
    },
    notes: { summary: 'Ship overlay', takeaways: ['QA Teams'], markdown: '# Notes' },
    utterances: [{ id: 'u1', speaker: 'Priya', at_label: '9:01', text: 'Hello' }],
    actionItems: [{ id: 'a1', text: 'Follow up', owner: 'Jon', due: 'Friday' }],
  });
  expect(detail?.summary).toBe('Ship overlay');
  expect(detail?.takeaways).toEqual(['QA Teams']);
  expect(detail?.utterances[0]?.at).toBe('9:01');
  expect(detail?.actionItems[0]?.owner).toBe('Jon');
});

test('mapCalendarEvent keeps the join link and start', () => {
  const event = mapCalendarEvent({
    id: 'evt-1',
    title: 'Customer demo',
    start: '2026-12-18T18:00:00.000Z',
    end: '2026-12-18T19:00:00.000Z',
    meetingUrl: 'https://meet.google.com/abc-defg-hij',
    connectionId: 'conn-1',
  });
  expect(event?.source).toBe('calendar');
  expect(event?.joinUrl).toBe('https://meet.google.com/abc-defg-hij');
  expect(event?.startsAt).toBe(Date.parse('2026-12-18T18:00:00.000Z'));
});

test('mergeUpcoming keeps a live cloud meeting and drops an old one', () => {
  const live: Meeting = {
    id: 'live-1',
    title: 'Live',
    status: 'live',
    startedAt: NOW - 60_000,
    endedAt: null,
    summary: null,
    preview: null,
    source: 'desktop',
    people: [],
    topics: [],
    workspaceId: null,
  };
  const old: Meeting = { ...live, id: 'old-1', title: 'Old', status: 'ready', startedAt: NOW - 86_400_000, endedAt: NOW - 80_000_000 };
  const merged = mergeUpcoming(
    [
      {
        id: 'evt-1',
        title: 'Demo',
        startsAt: NOW + 3_600_000,
        endsAt: NOW + 7_200_000,
        joinUrl: 'https://meet.google.com/abc-defg-hij',
        source: 'calendar',
        connectionId: 'conn',
      },
    ],
    [live, old],
    NOW,
  );
  expect(merged.map((row) => row.id)).toEqual(['live-1', 'evt-1']);
});

test('upcomingNotice explains an empty stub calendar', () => {
  expect(
    upcomingNotice({
      ok: true,
      status: 200,
      connections: [],
      eventCount: 0,
    }),
  ).toContain('No Google calendar');
  expect(
    upcomingNotice({
      ok: true,
      status: 200,
      connections: [{ connectionId: 'c', accountEmail: 'you@annotated.click', source: 'stub', ok: true }],
      eventCount: 0,
    }),
  ).toContain('not listed yet');
  expect(upcomingNotice({ ok: false, status: 401, connections: [], eventCount: 0 })).toContain('Sign in again');
});

test('supportedBotUrl matches the Pro schedule API', () => {
  expect(supportedBotUrl('https://meet.google.com/abc-defg-hij')).toBe(true);
  expect(supportedBotUrl('https://us02web.zoom.us/j/123')).toBe(true);
  expect(supportedBotUrl('https://teams.live.com/meet/abc')).toBe(true);
  expect(supportedBotUrl('https://company.webex.com/meet/room')).toBe(false);
  expect(supportedBotUrl('http://zoom.us/j/1')).toBe(false);
  expect(botFailureMessage('entitlement')).toContain('Pro');
});

test('meetingToUpcoming ignores a finished meeting', () => {
  const finished: Meeting = {
    id: 'done',
    title: 'Done',
    status: 'ready',
    startedAt: NOW - 86_400_000,
    endedAt: NOW - 80_000_000,
    summary: null,
    preview: null,
    source: null,
    people: [],
    topics: [],
    workspaceId: null,
  };
  expect(meetingToUpcoming(finished, NOW)).toBeNull();
});

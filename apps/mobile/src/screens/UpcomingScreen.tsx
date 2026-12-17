import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';

import { readBotJobs, scheduleBot, writeBotJob } from '../api/bot';
import { listCalendarUpcoming } from '../api/calendar';
import { listMeetings } from '../api/meetings';
import { botFailureMessage, formatWhen, isUuid, mergeUpcoming, supportedBotUrl, upcomingNotice } from '../api/shape';
import type { MainTabParamList, RootStackParamList } from '../navigation/types';
import { resetToSignIn } from '../navigation/reset';
import type { UpcomingEvent } from '../types/meeting';
import { colors } from '../theme';

type Nav = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'Upcoming'>,
  NativeStackNavigationProp<RootStackParamList>
>;

type Props = { navigation: Nav };

export function UpcomingScreen({ navigation }: Props) {
  const [events, setEvents] = useState<UpcomingEvent[]>([]);
  const [jobs, setJobs] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [calendar, library, saved] = await Promise.all([listCalendarUpcoming(), listMeetings(), readBotJobs()]);
    const merged = mergeUpcoming(calendar.ok ? calendar.events : [], library.ok ? library.meetings : []);
    setEvents(merged);
    setJobs(saved);
    const sessionProblem = calendar.status === 401 || library.status === 401;
    setNeedsSignIn(sessionProblem);
    const lines: string[] = [];
    if (sessionProblem) lines.push('Your session expired. Sign in again to load meetings.');
    else {
      const calendarNote = upcomingNotice({
        ok: calendar.ok,
        status: calendar.status,
        reason: calendar.reason,
        connections: calendar.connections,
        eventCount: calendar.events.length,
      });
      if (calendarNote) lines.push(calendarNote);
      if (!library.ok) lines.push('Cloud meetings could not be loaded.');
    }
    setNotice(lines.join(' ') || null);
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function onToggle(event: UpcomingEvent, next: boolean) {
    if (!supportedBotUrl(event.joinUrl) || busyId) return;
    if (!next) {
      const hadJob = Boolean(jobs[event.id]);
      setJobs((current) => {
        const copy = { ...current };
        delete copy[event.id];
        return copy;
      });
      await writeBotJob(event.id, null);
      setNotes((current) => ({
        ...current,
        [event.id]: hadJob
          ? 'Turned off on this phone. A bot already sent to the call will still join — the API has no cancel.'
          : '',
      }));
      return;
    }

    setBusyId(event.id);
    const result = await scheduleBot({ meetingUrl: event.joinUrl, meetingId: event.id });
    setBusyId(null);
    if (!result.ok) {
      if (result.status === 401) setNeedsSignIn(true);
      Alert.alert('Bot was not scheduled', botFailureMessage(result.reason));
      return;
    }
    setJobs((current) => ({ ...current, [event.id]: result.jobId }));
    await writeBotJob(event.id, result.jobId);
    setNotes((current) => ({ ...current, [event.id]: 'Bot scheduled for this meeting.' }));
  }

  function openEvent(event: UpcomingEvent) {
    if (event.source !== 'meeting' || !isUuid(event.id)) return;
    navigation.navigate('MeetingDetail', { meetingId: event.id, title: event.title });
  }

  return (
    <View style={styles.root}>
      <Text style={styles.heading}>Upcoming</Text>
      <Text style={styles.sub}>Meetings from your calendar. Turn the bot on for a call and annotated will ask to join.</Text>
      {notice && events.length > 0 ? <Text style={styles.notice}>{notice}</Text> : null}
      {needsSignIn ? (
        <Pressable onPress={() => void resetToSignIn(navigation)} style={styles.signIn}>
          <Text style={styles.signInText}>Sign in again</Text>
        </Pressable>
      ) : null}

      {loading && events.length === 0 ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: 24 }} />
      ) : (
        <FlatList
          data={events}
          keyExtractor={(item) => `${item.source}:${item.id}`}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} tintColor={colors.accent} />}
          contentContainerStyle={events.length === 0 ? styles.emptyWrap : undefined}
          ListEmptyComponent={<Text style={styles.empty}>{notice ?? 'No upcoming meetings yet.'}</Text>}
          renderItem={({ item }) => {
            const scheduled = Boolean(jobs[item.id]);
            return (
              <Pressable
                style={({ pressed }) => [styles.row, pressed && item.source === 'meeting' && styles.pressed]}
                onPress={() => openEvent(item)}
              >
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle}>{item.title}</Text>
                  <Text style={styles.rowMeta}>
                    {formatWhen(item.startsAt)}
                    {item.source === 'meeting' ? ' · Cloud meeting' : ''}
                  </Text>
                  {item.joinUrl ? null : <Text style={styles.rowMeta}>No meeting link on this event.</Text>}
                  {item.joinUrl && !supportedBotUrl(item.joinUrl) ? (
                    <Text style={styles.rowMeta}>Zoom, Meet, and Teams links can send a bot.</Text>
                  ) : null}
                  {notes[item.id] ? <Text style={styles.note}>{notes[item.id]}</Text> : null}
                </View>
                {supportedBotUrl(item.joinUrl) ? (
                  <View style={styles.toggle}>
                    <Text style={styles.toggleLabel}>{scheduled ? 'Bot on' : 'Bot off'}</Text>
                    {busyId === item.id ? (
                      <ActivityIndicator color={colors.accent} />
                    ) : (
                      <Switch
                        value={scheduled}
                        onValueChange={(value) => void onToggle(item, value)}
                        trackColor={{ false: colors.border, true: colors.accent }}
                        thumbColor={colors.text}
                      />
                    )}
                  </View>
                ) : null}
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, padding: 20 },
  heading: { color: colors.text, fontSize: 24, fontWeight: '600' },
  sub: { color: colors.muted, fontSize: 14, marginTop: 6, marginBottom: 12, lineHeight: 20 },
  notice: { color: colors.muted, fontSize: 14, lineHeight: 20, marginBottom: 12 },
  signIn: { alignSelf: 'flex-start', marginBottom: 12 },
  signInText: { color: colors.accent, fontSize: 16 },
  row: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowBody: { flex: 1, gap: 4 },
  pressed: { opacity: 0.9 },
  rowTitle: { color: colors.text, fontSize: 17, fontWeight: '500' },
  rowMeta: { color: colors.muted, fontSize: 14 },
  note: { color: colors.accent, fontSize: 13, lineHeight: 18 },
  toggle: { alignItems: 'flex-end', gap: 4 },
  toggleLabel: { color: colors.muted, fontSize: 12 },
  emptyWrap: { flexGrow: 1, justifyContent: 'center' },
  empty: { color: colors.muted, textAlign: 'center', fontSize: 15, lineHeight: 22 },
});

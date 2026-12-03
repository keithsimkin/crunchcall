import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { getMeeting } from '../api/meetings';
import { ComingSoonButton } from '../components/ComingSoonButton';
import type { RootStackParamList } from '../navigation/types';
import type { Meeting } from '../types/meeting';
import { colors } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'MeetingDetail'>;

export function MeetingDetailScreen({ route }: Props) {
  const { meetingId, title } = route.params;
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setLoading(true);
      void getMeeting(meetingId).then((row) => {
        if (!alive) return;
        setMeeting(row);
        setLoading(false);
      });
      return () => {
        alive = false;
      };
    }, [meetingId]),
  );

  const displayTitle = meeting?.title ?? title ?? 'Meeting';

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.heading}>{displayTitle}</Text>
      {loading ? (
        <ActivityIndicator color={colors.accent} />
      ) : meeting ? (
        <View style={styles.meta}>
          <Text style={styles.metaLine}>Status: {meeting.status}</Text>
          {meeting.summary ? <Text style={styles.summary}>{meeting.summary}</Text> : null}
        </View>
      ) : (
        <Text style={styles.placeholder}>
          Detail payload loads from GET /api/meetings/{meetingId} when the cloud API is live.
        </Text>
      )}

      <Text style={styles.section}>Recording</Text>
      <View style={styles.stack}>
        <ComingSoonButton label="Join with annotated bot" />
        <ComingSoonButton label="Record in person" />
      </View>
      <Text style={styles.todoNote}>
        TODO: Bot toggle and in-person capture need native modules — not in this scaffold (managed Expo
        only).
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, gap: 12, paddingBottom: 40 },
  heading: { color: colors.text, fontSize: 24, fontWeight: '600' },
  meta: { gap: 8 },
  metaLine: { color: colors.muted, fontSize: 15 },
  summary: { color: colors.text, fontSize: 16, lineHeight: 24 },
  placeholder: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  section: { color: colors.text, fontSize: 18, fontWeight: '600', marginTop: 16 },
  stack: { gap: 10 },
  todoNote: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 8 },
});
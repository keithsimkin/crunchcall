import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { getMeeting } from '../api/meetings';
import { formatWhen } from '../api/shape';
import { ComingSoonButton } from '../components/ComingSoonButton';
import type { RootStackParamList } from '../navigation/types';
import type { MeetingDetail } from '../types/meeting';
import { colors } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'MeetingDetail'>;

function detailNotice(status: number): string {
  if (status === 404) return 'This meeting is not in your cloud library.';
  if (status === 401) return 'Sign in again from Settings to load this meeting.';
  if (status === 0) return 'Could not reach annotated.click.';
  return 'Could not load this meeting.';
}

export function MeetingDetailScreen({ route }: Props) {
  const { meetingId, title } = route.params;
  const [meeting, setMeeting] = useState<MeetingDetail | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setLoading(true);
      void getMeeting(meetingId).then((result) => {
        if (!alive) return;
        setMeeting(result.meeting);
        setNotice(result.ok && result.meeting ? null : detailNotice(result.status));
        setLoading(false);
      });
      return () => {
        alive = false;
      };
    }, [meetingId]),
  );

  const displayTitle = meeting?.title ?? title ?? 'Meeting';
  const when = meeting ? formatWhen(meeting.startedAt) : '';

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.heading}>{displayTitle}</Text>
      {loading ? (
        <ActivityIndicator color={colors.accent} />
      ) : meeting ? (
        <View style={styles.meta}>
          <Text style={styles.metaLine}>
            {meeting.status}
            {when ? ` · ${when}` : ''}
            {meeting.source ? ` · ${meeting.source}` : ''}
          </Text>
          {meeting.people.length > 0 ? <Text style={styles.metaLine}>{meeting.people.join(', ')}</Text> : null}
          {meeting.summary ? <Text style={styles.summary}>{meeting.summary}</Text> : null}
          {meeting.markdown && meeting.markdown !== meeting.summary ? (
            <Text style={styles.summary}>{meeting.markdown}</Text>
          ) : null}

          {meeting.takeaways.length > 0 ? (
            <View style={styles.block}>
              <Text style={styles.section}>Takeaways</Text>
              {meeting.takeaways.map((item) => (
                <Text key={item} style={styles.bullet}>
                  • {item}
                </Text>
              ))}
            </View>
          ) : null}

          {meeting.actionItems.length > 0 ? (
            <View style={styles.block}>
              <Text style={styles.section}>Action items</Text>
              {meeting.actionItems.map((item) => (
                <View key={item.id} style={styles.action}>
                  <Text style={styles.summary}>{item.text}</Text>
                  {item.owner || item.due ? (
                    <Text style={styles.metaLine}>
                      {[item.owner, item.due].filter(Boolean).join(' · ')}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}

          {meeting.utterances.length > 0 ? (
            <View style={styles.block}>
              <Text style={styles.section}>Transcript</Text>
              {meeting.utterances.slice(0, 40).map((line) => (
                <Text key={line.id} style={styles.line}>
                  <Text style={styles.speaker}>{line.at ? `${line.at} ` : ''}{line.speaker}: </Text>
                  {line.text}
                </Text>
              ))}
              {meeting.utterances.length > 40 ? (
                <Text style={styles.metaLine}>{meeting.utterances.length - 40} more lines in the cloud note.</Text>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : (
        <Text style={styles.placeholder}>{notice}</Text>
      )}

      <Text style={styles.section}>In person</Text>
      <ComingSoonButton
        label="Record in person"
        badge="Follow-up"
        onPress={() =>
          Alert.alert(
            'Follow-up',
            'In-person recording needs on-device microphone capture and upload. It is not in this build.',
          )
        }
      />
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
  section: { color: colors.text, fontSize: 18, fontWeight: '600', marginTop: 8 },
  block: { gap: 6, marginTop: 8 },
  bullet: { color: colors.text, fontSize: 16, lineHeight: 24 },
  action: { gap: 2, marginBottom: 8 },
  line: { color: colors.text, fontSize: 15, lineHeight: 22 },
  speaker: { color: colors.accent, fontWeight: '600' },
});

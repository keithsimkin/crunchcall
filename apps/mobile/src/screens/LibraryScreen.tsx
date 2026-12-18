import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';

import { listMeetings } from '../api/meetings';
import { formatWhen } from '../api/shape';
import type { MainTabParamList, RootStackParamList } from '../navigation/types';
import { resetToSignIn } from '../navigation/reset';
import type { Meeting } from '../types/meeting';
import { colors } from '../theme';

type Nav = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'Library'>,
  NativeStackNavigationProp<RootStackParamList>
>;

type Props = { navigation: Nav };

function libraryNotice(status: number, reason?: string): string {
  if (status === 401 || reason === 'auth') return 'Sign in again to load your library.';
  if (status === 404) return 'The meetings API is not on annotated.click yet.';
  if (status === 0 || reason === 'network') return 'Could not reach annotated.click.';
  return 'Could not load your library.';
}

export function LibraryScreen({ navigation }: Props) {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await listMeetings();
    setMeetings(result.meetings);
    setNeedsSignIn(result.status === 401);
    setNotice(result.ok ? null : libraryNotice(result.status, result.reason));
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <View style={styles.root}>
      <Text style={styles.heading}>Library</Text>
      <Text style={styles.sub}>Notes synced to your annotated account.</Text>
      {notice && meetings.length > 0 ? <Text style={styles.notice}>{notice}</Text> : null}
      {needsSignIn ? (
        <Pressable onPress={() => void resetToSignIn(navigation)} style={styles.signIn}>
          <Text style={styles.signInText}>Sign in again</Text>
        </Pressable>
      ) : null}

      {loading && meetings.length === 0 ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: 24 }} />
      ) : (
        <FlatList
          data={meetings}
          keyExtractor={(item) => item.id}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} tintColor={colors.accent} />}
          contentContainerStyle={meetings.length === 0 ? styles.emptyWrap : undefined}
          ListEmptyComponent={<Text style={styles.empty}>{notice ?? 'No meetings in your library yet.'}</Text>}
          renderItem={({ item }) => (
            <Pressable
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              onPress={() => navigation.navigate('MeetingDetail', { meetingId: item.id, title: item.title })}
            >
              <Text style={styles.rowTitle}>{item.title}</Text>
              <Text style={styles.rowMeta}>
                {item.status}
                {item.startedAt ? ` · ${formatWhen(item.startedAt)}` : ''}
              </Text>
              {item.preview ? (
                <Text style={styles.preview} numberOfLines={2}>
                  {item.preview}
                </Text>
              ) : null}
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, padding: 20 },
  heading: { color: colors.text, fontSize: 24, fontWeight: '600' },
  sub: { color: colors.muted, fontSize: 14, marginTop: 6, marginBottom: 12 },
  notice: { color: colors.muted, fontSize: 14, lineHeight: 20, marginBottom: 8 },
  signIn: { alignSelf: 'flex-start', marginBottom: 12 },
  signInText: { color: colors.accent, fontSize: 16 },
  row: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 10,
    gap: 4,
  },
  pressed: { opacity: 0.9 },
  rowTitle: { color: colors.text, fontSize: 17, fontWeight: '500' },
  rowMeta: { color: colors.muted, fontSize: 14 },
  preview: { color: colors.text, fontSize: 14, lineHeight: 20, marginTop: 4 },
  emptyWrap: { flexGrow: 1, justifyContent: 'center' },
  empty: { color: colors.muted, textAlign: 'center', fontSize: 15, lineHeight: 22 },
});

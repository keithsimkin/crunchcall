import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';

import { listMeetings } from '../api/meetings';
import type { MainTabParamList, RootStackParamList } from '../navigation/types';
import type { Meeting } from '../types/meeting';
import { colors } from '../theme';

type Nav = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'Library'>,
  NativeStackNavigationProp<RootStackParamList>
>;

type Props = {
  navigation: Nav;
};

export function LibraryScreen({ navigation }: Props) {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const rows = await listMeetings();
    setMeetings(rows);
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
      <Text style={styles.sub}>Synced meeting notes from https://annotated.click/api/meetings.</Text>

      {loading && meetings.length === 0 ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: 24 }} />
      ) : (
        <FlatList
          data={meetings}
          keyExtractor={(item) => item.id}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.accent} />}
          contentContainerStyle={meetings.length === 0 ? styles.emptyWrap : undefined}
          ListEmptyComponent={<Text style={styles.empty}>No meetings in your library yet.</Text>}
          renderItem={({ item }) => (
            <Pressable
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              onPress={() =>
                navigation.navigate('MeetingDetail', { meetingId: item.id, title: item.title })
              }
            >
              <Text style={styles.rowTitle}>{item.title}</Text>
              <Text style={styles.rowMeta}>Status: {item.status}</Text>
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
  row: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 10,
  },
  pressed: { opacity: 0.9 },
  rowTitle: { color: colors.text, fontSize: 17, fontWeight: '500' },
  rowMeta: { color: colors.muted, fontSize: 14, marginTop: 4 },
  emptyWrap: { flexGrow: 1, justifyContent: 'center' },
  empty: { color: colors.muted, textAlign: 'center', fontSize: 15 },
});
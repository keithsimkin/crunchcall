import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { CommonActions } from '@react-navigation/native';

import { fetchAccount } from '../api/auth';
import { clearSession } from '../auth/session';
import { ComingSoonButton } from '../components/ComingSoonButton';
import type { RootStackParamList } from '../navigation/types';
import { colors } from '../theme';

export function SettingsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [email, setEmail] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      void fetchAccount().then((profile) => {
        setEmail(profile?.email ?? null);
      });
    }, []),
  );

  async function signOut() {
    await clearSession();
    const stack = navigation.getParent();
    stack?.dispatch(
      CommonActions.reset({
        index: 0,
        routes: [{ name: 'SignIn' }],
      }),
    );
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.heading}>Settings</Text>
      <Text style={styles.sub}>Account and recording preferences.</Text>

      <View style={styles.block}>
        <Text style={styles.label}>Signed in as</Text>
        <Text style={styles.value}>{email ?? '—'}</Text>
        <Pressable style={({ pressed }) => [styles.linkBtn, pressed && styles.pressed]} onPress={signOut}>
          <Text style={styles.linkText}>Sign out</Text>
        </Pressable>
      </View>

      <Text style={styles.section}>Cloud recording (stubs)</Text>
      <View style={styles.stack}>
        <ComingSoonButton
          label="Meeting bot"
          onPress={() => Alert.alert('Coming soon', 'Bot join will ship with the cloud recorder API.')}
        />
        <ComingSoonButton
          label="In-person record"
          onPress={() => Alert.alert('Coming soon', 'On-device capture is not in the managed workflow yet.')}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, gap: 12, paddingBottom: 40 },
  heading: { color: colors.text, fontSize: 24, fontWeight: '600' },
  sub: { color: colors.muted, fontSize: 14 },
  block: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginTop: 8,
    gap: 6,
  },
  label: { color: colors.muted, fontSize: 13 },
  value: { color: colors.text, fontSize: 16 },
  linkBtn: { marginTop: 8, alignSelf: 'flex-start' },
  linkText: { color: colors.accent, fontSize: 16 },
  pressed: { opacity: 0.85 },
  section: { color: colors.text, fontSize: 18, fontWeight: '600', marginTop: 16 },
  stack: { gap: 10 },
});
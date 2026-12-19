import { useCallback, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { fetchAccount } from '../api/auth';
import { readSession } from '../auth/session';
import { ComingSoonButton } from '../components/ComingSoonButton';
import { resetToSignIn } from '../navigation/reset';
import type { RootStackParamList } from '../navigation/types';
import { colors } from '../theme';

const ACCOUNT_URL = 'https://annotated.click/account';

export function SettingsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [email, setEmail] = useState<string | null>(null);
  const [plan, setPlan] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void (async () => {
        const [profile, session] = await Promise.all([fetchAccount(), readSession()]);
        if (!alive) return;
        setEmail(profile?.email || session?.email || null);
        setPlan(profile?.hasPro ? 'Pro' : null);
      })();
      return () => {
        alive = false;
      };
    }, []),
  );

  async function openAccount() {
    try {
      await Linking.openURL(ACCOUNT_URL);
    } catch {
      Alert.alert('Open account', ACCOUNT_URL);
    }
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.heading}>Settings</Text>
      <Text style={styles.sub}>Account for this phone. Bot join lives on each upcoming meeting.</Text>

      <View style={styles.block}>
        <Text style={styles.label}>Signed in as</Text>
        <Text style={styles.value}>{email ?? '—'}</Text>
        {plan ? <Text style={styles.plan}>{plan}</Text> : null}
        <Pressable style={({ pressed }) => [styles.linkBtn, pressed && styles.pressed]} onPress={() => void openAccount()}>
          <Text style={styles.linkText}>Open account on the web</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.linkBtn, pressed && styles.pressed]}
          onPress={() => void resetToSignIn(navigation)}
        >
          <Text style={styles.linkText}>Sign out</Text>
        </Pressable>
      </View>

      <Text style={styles.section}>In person</Text>
      <Text style={styles.sub}>
        Recording a room from the phone mic is a follow-up. It needs on-device audio capture, which this build does
        not include.
      </Text>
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
  sub: { color: colors.muted, fontSize: 14, lineHeight: 20 },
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
  plan: { color: colors.muted, fontSize: 14 },
  linkBtn: { marginTop: 8, alignSelf: 'flex-start' },
  linkText: { color: colors.accent, fontSize: 16 },
  pressed: { opacity: 0.85 },
  section: { color: colors.text, fontSize: 18, fontWeight: '600', marginTop: 16 },
});

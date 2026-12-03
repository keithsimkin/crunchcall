import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { devSetAccessToken, requestMagicLink } from '../api/auth';
import { clearSession, writeSession } from '../auth/session';
import type { RootStackParamList } from '../navigation/types';
import { colors } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SignIn'>;

export function SignInScreen({ navigation }: Props) {
  const [email, setEmail] = useState('');
  const [devToken, setDevToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSendLink() {
    if (!email.trim()) {
      Alert.alert('Email required', 'Enter the email you use on annotated.click.');
      return;
    }
    setBusy(true);
    const result = await requestMagicLink(email);
    setBusy(false);
    if (!result.ok) {
      Alert.alert(
        'Could not send link',
        result.reason === 'config'
          ? 'Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env for OTP.'
          : 'Check the address and try again.',
      );
      return;
    }
    setSent(true);
  }

  async function onDevContinue() {
    if (!devToken.trim()) return;
    setBusy(true);
    await clearSession();
    const session = await devSetAccessToken(devToken);
    await writeSession(session);
    setBusy(false);
    navigation.replace('Main');
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.card}>
        <Text style={styles.title}>Sign in</Text>
        <Text style={styles.body}>
          Use the same email as annotated.click. We send a magic link by email; open it on this
          device when deep links are wired. For now, paste the access token from the link hash
          below (dev only).
        </Text>

        <Text style={styles.label}>Email</Text>
        <TextInput
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          placeholder="you@company.com"
          placeholderTextColor={colors.muted}
          value={email}
          onChangeText={setEmail}
        />

        <Pressable
          style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
          onPress={onSendLink}
          disabled={busy}
        >
          {busy ? (
            <ActivityIndicator color={colors.bg} />
          ) : (
            <Text style={styles.primaryText}>Send magic link</Text>
          )}
        </Pressable>

        {sent ? (
          <Text style={styles.hint}>
            Check your inbox. After the web flow, copy the access token from the URL hash and paste
            it below.
          </Text>
        ) : null}

        <Text style={[styles.label, { marginTop: 20 }]}>Access token (dev)</Text>
        <TextInput
          style={[styles.input, styles.multiline]}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="paste access_token from magic link"
          placeholderTextColor={colors.muted}
          value={devToken}
          onChangeText={setDevToken}
          multiline
        />
        <Pressable
          style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
          onPress={onDevContinue}
          disabled={busy}
        >
          <Text style={styles.secondaryText}>Continue with token</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    justifyContent: 'center',
    padding: 24,
  },
  card: { gap: 10 },
  title: { color: colors.text, fontSize: 28, fontWeight: '600' },
  body: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  label: { color: colors.muted, fontSize: 13, marginTop: 8 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.text,
    backgroundColor: colors.surface,
    fontSize: 16,
  },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  primary: {
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  primaryText: { color: colors.bg, fontSize: 16, fontWeight: '600' },
  secondary: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  secondaryText: { color: colors.text, fontSize: 16 },
  pressed: { opacity: 0.9 },
  hint: { color: colors.accent, fontSize: 14, marginTop: 8 },
});
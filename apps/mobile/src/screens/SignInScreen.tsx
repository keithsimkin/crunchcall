import { useEffect, useState } from 'react';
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

import { completeSignIn, requestEmailOtp, requestMagicLink } from '../api/auth';
import { isEmail } from '../auth/link';
import { supabaseConfig } from '../api/supabase';
import type { RootStackParamList } from '../navigation/types';
import { colors } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SignIn'>;

export function SignInScreen({ navigation, route }: Props) {
  const [email, setEmail] = useState('');
  const [pasted, setPasted] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState(route.params?.notice ?? '');
  const [messageIsError, setMessageIsError] = useState(Boolean(route.params?.notice));
  const otpReady = supabaseConfig().ready;

  useEffect(() => {
    if (route.params?.notice) {
      setMessage(route.params.notice);
      setMessageIsError(true);
    }
  }, [route.params?.notice]);

  async function onSendLink() {
    if (!isEmail(email)) {
      Alert.alert('Email required', 'Enter the email you use on annotated.click.');
      return;
    }
    setBusy(true);
    setMessage('');
    const result = await requestMagicLink(email);
    setBusy(false);
    if (!result.ok) {
      setMessageIsError(true);
      setMessage(result.message);
      return;
    }
    setCode('');
    setSent(true);
    setMessageIsError(false);
    setMessage('Check your inbox, then paste the sign-in link below. It expires soon and works once.');
  }

  async function onSendCode() {
    if (!isEmail(email)) {
      Alert.alert('Email required', 'Enter the email you use on annotated.click.');
      return;
    }
    setBusy(true);
    setMessage('');
    const result = await requestEmailOtp(email);
    setBusy(false);
    if (!result.ok) {
      setMessageIsError(true);
      setMessage(result.message);
      return;
    }
    setPasted('');
    setSent(true);
    setMessageIsError(false);
    setMessage('Check your inbox for a 6-digit code and enter it below.');
  }

  async function onContinue() {
    const link = pasted.trim();
    const otp = code.trim();
    // Prefer a fresh OTP when present so a stale pasted link cannot block code sign-in.
    const input = /^\d{6,10}$/.test(otp) ? otp : link.includes('://') || link.includes('token') ? link : otp || link;
    if (!input) {
      Alert.alert('Check your email', 'Paste the sign-in link or enter the code.');
      return;
    }
    if (/^\d{6,10}$/.test(input) && !isEmail(email)) {
      Alert.alert('Email required', 'Enter the same email the code was sent to.');
      return;
    }
    setBusy(true);
    setMessage('');
    const result = await completeSignIn(input, email);
    setBusy(false);
    if (!result.ok) {
      setMessageIsError(true);
      setMessage(result.message);
      return;
    }
    navigation.replace('Main');
  }

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.card}>
        <Text style={styles.title}>Sign in</Text>
        <Text style={styles.body}>
          Use the same email as annotated.click. We email a magic link. Paste that link here, or enter a one-time
          code, to open your meetings on this phone.
        </Text>

        <Text style={styles.label}>Email</Text>
        <TextInput
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          keyboardType="email-address"
          placeholder="you@company.com"
          placeholderTextColor={colors.muted}
          value={email}
          onChangeText={setEmail}
        />

        <Pressable
          style={({ pressed }) => [styles.primary, pressed && styles.pressed, busy && styles.disabled]}
          onPress={() => void onSendLink()}
          disabled={busy}
        >
          {busy ? <ActivityIndicator color={colors.bg} /> : <Text style={styles.primaryText}>Email me a sign-in link</Text>}
        </Pressable>

        {otpReady ? (
          <Pressable
            style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
            onPress={() => void onSendCode()}
            disabled={busy}
          >
            <Text style={styles.secondaryText}>Email me a code instead</Text>
          </Pressable>
        ) : null}

        {message ? <Text style={messageIsError ? styles.error : styles.hint}>{message}</Text> : null}

        <Text style={[styles.label, { marginTop: 20 }]}>Link from the email</Text>
        <TextInput
          style={[styles.input, styles.multiline]}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="https://annotated.click/account?token_hash=…"
          placeholderTextColor={colors.muted}
          value={pasted}
          onChangeText={setPasted}
          multiline
        />

        <Text style={styles.label}>Or 6-digit code</Text>
        <TextInput
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="number-pad"
          placeholder="123456"
          placeholderTextColor={colors.muted}
          value={code}
          onChangeText={setCode}
          maxLength={10}
        />

        <Pressable
          style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
          onPress={() => void onContinue()}
          disabled={busy}
        >
          <Text style={styles.secondaryText}>Continue</Text>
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
  disabled: { opacity: 0.7 },
  hint: { color: colors.accent, fontSize: 14, marginTop: 8, lineHeight: 20 },
  error: { color: colors.danger, fontSize: 14, marginTop: 8, lineHeight: 20 },
});

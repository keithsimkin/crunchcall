import * as SecureStore from 'expo-secure-store';

const ACCESS_TOKEN_KEY = 'annotated.access_token';
const REFRESH_TOKEN_KEY = 'annotated.refresh_token';
const EXPIRES_AT_KEY = 'annotated.expires_at';

export type AuthSession = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
};

export async function readSession(): Promise<AuthSession | null> {
  const access_token = await SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
  if (!access_token) return null;
  const refresh_token = (await SecureStore.getItemAsync(REFRESH_TOKEN_KEY)) ?? '';
  const expiresRaw = await SecureStore.getItemAsync(EXPIRES_AT_KEY);
  const expires_at = expiresRaw ? Number(expiresRaw) : 0;
  if (expires_at > 0 && expires_at * 1000 < Date.now() + 5000) return null;
  return { access_token, refresh_token, expires_at };
}

export async function writeSession(session: AuthSession): Promise<void> {
  await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, session.access_token);
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, session.refresh_token);
  await SecureStore.setItemAsync(EXPIRES_AT_KEY, String(session.expires_at));
}

export async function clearSession(): Promise<void> {
  await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
  await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  await SecureStore.deleteItemAsync(EXPIRES_AT_KEY);
}
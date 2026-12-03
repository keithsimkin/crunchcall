import { apiRequest } from './client';
import type { AuthSession } from '../auth/session';

export type AccountProfile = {
  email?: string;
  license?: string;
};

/**
 * Supabase OTP magic link — same flow as annotated.click/account on the web.
 * Mobile deep-link redirect is wired in a later phase; this scaffold only sends the email.
 */
export async function requestMagicLink(email: string): Promise<{ ok: boolean; reason?: string }> {
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    return { ok: false, reason: 'config' };
  }

  const redirectTo = encodeURIComponent('https://annotated.click/account');
  const response = await fetch(`${supabaseUrl}/auth/v1/otp?redirect_to=${redirectTo}`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email: email.trim(), create_user: true }),
  });
  if (!response.ok) return { ok: false, reason: 'mail' };
  return { ok: true };
}

/** Paste a bearer token from the magic-link landing page during development. */
export async function devSetAccessToken(token: string): Promise<AuthSession> {
  const session: AuthSession = {
    access_token: token.trim(),
    refresh_token: '',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  };
  return session;
}

export async function fetchAccount(): Promise<AccountProfile | null> {
  const { ok, data } = await apiRequest<AccountProfile>('/api/account', { method: 'GET' });
  return ok ? data : null;
}
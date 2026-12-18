import { friendlyAuthError, parseSignInCallback, signInFailureMessage } from '../auth/link';
import { type AuthSession, writeSession } from '../auth/session';
import { apiRequest, apiUrl } from './client';
import { supabaseConfig } from './supabase';

export type AccountProfile = {
  email?: string;
  hasPro?: boolean;
  pro?: { plan?: string; status?: string } | null;
};

export type AuthCall =
  | { ok: true }
  | { ok: false; reason: string; message: string };

export type SignInCall =
  | { ok: true; session: AuthSession }
  | { ok: false; reason: string; message: string };

function failure(reason: string, message?: string): { ok: false; reason: string; message: string } {
  return { ok: false, reason, message: message || signInFailureMessage(reason) };
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  const payload = (await response.json().catch(() => null)) as unknown;
  return payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
}

/**
 * Branded magic link — same POST /api/auth/magic-link path as annotated.click.
 * The link lands on https://annotated.click/account?token_hash=… and is pasted back here.
 */
export async function requestMagicLink(email: string): Promise<AuthCall> {
  let response: Response;
  try {
    response = await fetch(apiUrl('/api/auth/magic-link'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), redirectTo: 'https://annotated.click/account' }),
    });
  } catch {
    return failure('network');
  }
  const payload = await readJson(response);
  if (response.ok && payload?.ok === true) return { ok: true };
  const reason = typeof payload?.reason === 'string' ? payload.reason : `http_${response.status}`;
  return failure(reason === 'mail' || reason === 'email' ? reason : 'mail');
}

/** Supabase email OTP. Use when the inbox has a 6-digit code instead of a link. */
export async function requestEmailOtp(email: string): Promise<AuthCall> {
  const { url, anonKey, ready } = supabaseConfig();
  if (!ready) return failure('config');
  let response: Response;
  try {
    response = await fetch(`${url}/auth/v1/otp`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: email.trim(), create_user: true }),
    });
  } catch {
    return failure('network');
  }
  if (response.ok) return { ok: true };
  const payload = await readJson(response);
  const description = String(payload?.msg || payload?.error_description || payload?.message || '');
  const code = String(payload?.error_code || payload?.error || 'auth');
  return failure('mail', friendlyAuthError(code, description));
}

function sessionFromPayload(payload: Record<string, unknown> | null, emailHint: string, expiresIn: number | null): AuthSession | null {
  if (!payload || typeof payload.access_token !== 'string' || !payload.access_token) return null;
  const expires = Number(payload.expires_in || expiresIn || 3600);
  const user = payload.user && typeof payload.user === 'object' ? (payload.user as Record<string, unknown>) : null;
  const email = (user && typeof user.email === 'string' ? user.email : emailHint).trim();
  return {
    access_token: payload.access_token,
    refresh_token: typeof payload.refresh_token === 'string' ? payload.refresh_token : '',
    expires_at: Math.floor(Date.now() / 1000) + (Number.isFinite(expires) && expires > 0 ? expires : 3600),
    email,
  };
}

/** Finish a magic link, deep link, or email code against Supabase Auth. */
export async function completeSignIn(input: string, emailHint: string): Promise<SignInCall> {
  const parsed = parseSignInCallback(input);
  if (!parsed) return failure('link');
  if (parsed.error) return failure('callback', parsed.error);

  if (parsed.accessToken) {
    const session: AuthSession = {
      access_token: parsed.accessToken,
      refresh_token: parsed.refreshToken || '',
      expires_at: Math.floor(Date.now() / 1000) + (parsed.expiresIn || 3600),
      email: (parsed.email || emailHint).trim(),
    };
    await writeSession(session);
    return { ok: true, session };
  }

  const { url, anonKey, ready } = supabaseConfig();
  if (!ready) return failure('config');

  const email = (parsed.email || emailHint).trim();
  let body: Record<string, string>;
  if (parsed.tokenHash) {
    body = { type: parsed.type || 'magiclink', token_hash: parsed.tokenHash };
  } else if (parsed.code) {
    if (!email) return failure('email');
    body = { type: 'email', email, token: parsed.code };
  } else {
    return failure('link');
  }

  let response: Response;
  try {
    response = await fetch(`${url}/auth/v1/verify`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  } catch {
    return failure('network');
  }

  const payload = await readJson(response);
  if (!response.ok) {
    const description = String(payload?.msg || payload?.error_description || payload?.message || '');
    const code = String(payload?.error_code || payload?.error || 'verify');
    return failure('verify', friendlyAuthError(code, description));
  }
  const session = sessionFromPayload(payload, email, parsed.expiresIn);
  if (!session) return failure('verify');
  await writeSession(session);
  return { ok: true, session };
}

export async function fetchAccount(): Promise<AccountProfile | null> {
  const { ok, data } = await apiRequest<AccountProfile & { ok?: boolean }>('/api/account', { method: 'GET' });
  if (!ok || !data) return null;
  return data;
}

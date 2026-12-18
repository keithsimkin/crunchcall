export type SignInCallback = {
  tokenHash: string | null;
  type: string;
  accessToken: string | null;
  refreshToken: string | null;
  expiresIn: number | null;
  email: string | null;
  code: string | null;
  error: string | null;
};

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** Map Supabase callback codes into a sentence for the sign-in form. */
export function friendlyAuthError(code: string, description = ''): string {
  const c = code.toLowerCase();
  const d = description.toLowerCase().replace(/\+/g, ' ');
  if (c.includes('otp_expired') || d.includes('expired')) {
    return 'That sign-in link has expired. Request a new one.';
  }
  if (d.includes('already been used') || d.includes('already used') || d.includes('can only be used once')) {
    return 'That sign-in link was already used. Request a new one.';
  }
  if (c.includes('otp_disabled') || d.includes('invalid') || d.includes('not found')) {
    return 'That sign-in link is invalid. Request a new one.';
  }
  if (c.includes('access_denied')) {
    return 'Sign-in was denied. Request a new link.';
  }
  if (description.trim()) return description.replace(/\+/g, ' ').trim();
  return 'Sign-in failed. Request a new link.';
}

export function signInFailureMessage(reason: string): string {
  switch (reason) {
    case 'config':
      return 'Set EXPO_PUBLIC_SUPABASE_ANON_KEY in apps/mobile/.env to finish this sign-in on the phone.';
    case 'mail':
      return 'The sign-in email could not be sent. Try again in a moment.';
    case 'email':
      return 'Enter the email you use on annotated.click.';
    case 'link':
      return 'Paste the sign-in link from the email, or enter the 6-digit code.';
    case 'auth':
    case 'verify':
      return 'That sign-in link or code did not work. Request a new one.';
    case 'network':
      return 'Could not reach annotated.click. Check your connection and try again.';
    default:
      if (reason.startsWith('http_')) return 'Sign-in failed. Try again in a moment.';
      return reason;
  }
}

function emptyCallback(partial: Partial<SignInCallback>): SignInCallback {
  return {
    tokenHash: null,
    type: 'magiclink',
    accessToken: null,
    refreshToken: null,
    expiresIn: null,
    email: null,
    code: null,
    error: null,
    ...partial,
  };
}

/** Pull tokens, a one-time code, or an error out of a pasted magic link or deep link. */
export function parseSignInCallback(input: string): SignInCallback | null {
  const raw = input.trim();
  if (!raw) return null;
  if (/^\d{6,10}$/.test(raw)) {
    return emptyCallback({ type: 'email', code: raw });
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    if (raw.length >= 16 && !raw.includes(' ')) {
      return emptyCallback({ tokenHash: raw, type: 'magiclink' });
    }
    return null;
  }

  const hash = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
  const fromHash = new URLSearchParams(hash);
  const pick = (key: string) => url.searchParams.get(key) || fromHash.get(key);
  const errorCode = pick('error_code') || pick('error') || '';
  const errorDescription = pick('error_description') || '';
  const accessToken = pick('access_token');
  const tokenHash = pick('token_hash');
  const otp = pick('token');
  const code = otp && /^\d{6,10}$/.test(otp) ? otp : null;
  if (!accessToken && !tokenHash && !code && !errorCode && !errorDescription) return null;

  const expiresRaw = Number(pick('expires_in') || '');
  return emptyCallback({
    tokenHash,
    type: pick('type') || (code && !tokenHash ? 'email' : 'magiclink'),
    accessToken,
    refreshToken: pick('refresh_token'),
    expiresIn: Number.isFinite(expiresRaw) && expiresRaw > 0 ? expiresRaw : null,
    email: pick('email'),
    code,
    error: errorCode || errorDescription ? friendlyAuthError(errorCode || 'auth_error', errorDescription) : null,
  });
}

export function looksLikeAuthCallback(input: string): boolean {
  const parsed = parseSignInCallback(input);
  if (!parsed) return false;
  if (parsed.code && !parsed.tokenHash && !parsed.accessToken && !parsed.error && !input.includes('://')) {
    return false;
  }
  return Boolean(parsed.tokenHash || parsed.accessToken || parsed.error || parsed.code);
}

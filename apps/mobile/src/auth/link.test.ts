import { expect, test } from 'bun:test';

import { friendlyAuthError, isEmail, looksLikeAuthCallback, parseSignInCallback } from './link';

test('isEmail accepts a normal address', () => {
  expect(isEmail('you@annotated.click')).toBe(true);
  expect(isEmail('not an email')).toBe(false);
});

test('parseSignInCallback reads a pasted magic link', () => {
  const parsed = parseSignInCallback(
    'https://annotated.click/account?token_hash=abc123hashvalue&type=magiclink',
  );
  expect(parsed?.tokenHash).toBe('abc123hashvalue');
  expect(parsed?.type).toBe('magiclink');
  expect(parsed?.error).toBeNull();
  expect(looksLikeAuthCallback('https://annotated.click/account?token_hash=abc123hashvalue&type=magiclink')).toBe(
    true,
  );
});

test('parseSignInCallback reads an implicit access token from the hash', () => {
  const parsed = parseSignInCallback(
    'https://annotated.click/account#access_token=tok&refresh_token=ref&expires_in=3600',
  );
  expect(parsed?.accessToken).toBe('tok');
  expect(parsed?.refreshToken).toBe('ref');
  expect(parsed?.expiresIn).toBe(3600);
});

test('parseSignInCallback reads a 6-digit code and expired-link errors', () => {
  expect(parseSignInCallback('123456')?.code).toBe('123456');
  expect(looksLikeAuthCallback('123456')).toBe(false);
  const expired = parseSignInCallback(
    'https://annotated.click/account?error_code=otp_expired&error_description=expired',
  );
  expect(expired?.error).toBe(friendlyAuthError('otp_expired', 'expired'));
  expect(expired?.error).toContain('expired');
});

import { beforeEach, expect, mock, test } from 'bun:test';

const secure = new Map<string, string>();

mock.module('react-native', () => ({
  Platform: { OS: 'ios' },
}));

mock.module('expo-secure-store', () => ({
  getItemAsync: async (key: string) => secure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    secure.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    secure.delete(key);
  },
}));

const {
  __holdStorageMutationsForTests,
  __holdStorageReadsForTests,
  __resetAuthSessionForTests,
  clearSession,
  forceRefresh,
  readSession,
  writeSession,
} = await import('./session');

const sessionA = {
  access_token: 'access-a',
  refresh_token: 'refresh-a',
  expires_at: Math.floor(Date.now() / 1000) + 30,
  email: 'a@example.com',
};

const sessionB = {
  access_token: 'access-b',
  refresh_token: 'refresh-b',
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  email: 'b@example.com',
};

beforeEach(async () => {
  secure.clear();
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
  await __resetAuthSessionForTests();
});

test('stale refresh cannot overwrite a newer sign-in while storage is delayed', async () => {
  await writeSession(sessionA);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        access_token: 'access-stale',
        refresh_token: 'refresh-stale',
        expires_in: 3600,
        user: { email: 'stale@example.com' },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )) as typeof fetch;

  const release = __holdStorageMutationsForTests();
  const refreshPromise = forceRefresh();
  // Allow refresh to finish fetch and block on the first gated persist write.
  await Bun.sleep(30);

  // Bump generation while the stale persist is mid-flight; do not await yet (queue is held).
  const clearPromise = clearSession();
  const writePromise = writeSession(sessionB);
  release();
  await Promise.all([refreshPromise, clearPromise, writePromise]);
  globalThis.fetch = originalFetch;

  const stored = await readSession();
  expect(stored?.access_token).toBe('access-b');
  expect(stored?.refresh_token).toBe('refresh-b');
  expect(stored?.email).toBe('b@example.com');
  expect(secure.get('annotated.access_token')).toBe('access-b');
});

test('stale refresh cannot resurrect a cleared session', async () => {
  await writeSession(sessionA);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        access_token: 'access-stale',
        refresh_token: 'refresh-stale',
        expires_in: 3600,
        user: { email: 'stale@example.com' },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )) as typeof fetch;

  const release = __holdStorageMutationsForTests();
  const refreshPromise = forceRefresh();
  await Bun.sleep(30);
  const clearPromise = clearSession();
  release();
  await Promise.all([refreshPromise, clearPromise]);
  globalThis.fetch = originalFetch;

  expect(await readSession()).toBeNull();
  expect(secure.get('annotated.access_token')).toBeUndefined();
});

test('delayed session read cannot refresh A under a newer generation', async () => {
  await writeSession(sessionA);

  let fetchCount = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    fetchCount += 1;
    return new Response(
      JSON.stringify({
        access_token: 'access-stale',
        refresh_token: 'refresh-stale',
        expires_in: 3600,
        user: { email: 'stale@example.com' },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const releaseReads = __holdStorageReadsForTests();
  const refreshPromise = forceRefresh();
  await Bun.sleep(30);

  const clearPromise = clearSession();
  const writePromise = writeSession(sessionB);
  releaseReads();
  await Promise.all([refreshPromise, clearPromise, writePromise]);
  globalThis.fetch = originalFetch;

  const stored = await readSession();
  expect(stored?.access_token).toBe('access-b');
  expect(stored?.email).toBe('b@example.com');
  expect(fetchCount).toBe(0);
});

test('delayed session read cannot clear B after a 401 for A', async () => {
  await writeSession(sessionA);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('{"error":"invalid"}', { status: 401 })) as typeof fetch;

  const releaseReads = __holdStorageReadsForTests();
  const refreshPromise = forceRefresh();
  await Bun.sleep(30);

  const clearPromise = clearSession();
  const writePromise = writeSession(sessionB);
  releaseReads();
  await Promise.all([refreshPromise, clearPromise, writePromise]);
  globalThis.fetch = originalFetch;

  const stored = await readSession();
  expect(stored?.access_token).toBe('access-b');
  expect(stored?.email).toBe('b@example.com');
});

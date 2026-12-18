import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { supabaseConfig } from '../api/supabase';

const ACCESS_TOKEN_KEY = 'annotated.access_token';
const REFRESH_TOKEN_KEY = 'annotated.refresh_token';
const EXPIRES_AT_KEY = 'annotated.expires_at';
const EMAIL_KEY = 'annotated.email';

const memory = new Map<string, string>();

export type AuthSession = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  email: string;
};

async function getItem(key: string): Promise<string | null> {
  if (storageReadGate) await storageReadGate;
  if (Platform.OS === 'web') {
    try {
      return globalThis.localStorage?.getItem(key) ?? memory.get(key) ?? null;
    } catch {
      return memory.get(key) ?? null;
    }
  }
  return SecureStore.getItemAsync(key);
}

async function setItem(key: string, value: string): Promise<void> {
  if (storageMutationGate) await storageMutationGate;
  if (Platform.OS === 'web') {
    memory.set(key, value);
    try {
      globalThis.localStorage?.setItem(key, value);
    } catch {
      /* private mode */
    }
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function deleteItem(key: string): Promise<void> {
  if (storageMutationGate) await storageMutationGate;
  if (Platform.OS === 'web') {
    memory.delete(key);
    try {
      globalThis.localStorage?.removeItem(key);
    } catch {
      /* private mode */
    }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export async function readStored(key: string): Promise<string | null> {
  return getItem(key);
}

export async function writeStored(key: string, value: string): Promise<void> {
  await setItem(key, value);
}

export async function deleteStored(key: string): Promise<void> {
  await deleteItem(key);
}

/** Access token has already passed expires_at. */
function isExpired(session: AuthSession): boolean {
  return session.expires_at > 0 && session.expires_at * 1000 <= Date.now();
}

/** Access token is inside the refresh skew window (or already expired). */
function isExpiring(session: AuthSession): boolean {
  return session.expires_at > 0 && session.expires_at * 1000 < Date.now() + 60_000;
}

async function readSessionUnlocked(): Promise<AuthSession | null> {
  const access_token = await getItem(ACCESS_TOKEN_KEY);
  if (!access_token) return null;
  const refresh_token = (await getItem(REFRESH_TOKEN_KEY)) ?? '';
  const expiresRaw = await getItem(EXPIRES_AT_KEY);
  const expires_at = expiresRaw ? Number(expiresRaw) : 0;
  const email = (await getItem(EMAIL_KEY)) ?? '';
  return { access_token, refresh_token, expires_at: Number.isFinite(expires_at) ? expires_at : 0, email };
}

/** Bumped on sign-out and new sign-in so stale refresh completions cannot restore or clear a newer session. */
let sessionGeneration = 0;
let refreshInFlight: { generation: number; promise: Promise<AuthSession | null> } | null = null;
/** Serializes session reads/writes/clears so snapshots cannot tear across generations. */
let storageChain: Promise<unknown> = Promise.resolve();
/** Test-only: pause before each storage mutation. */
let storageMutationGate: Promise<void> | null = null;
/** Test-only: pause before each storage read. */
let storageReadGate: Promise<void> | null = null;

function bumpSessionGeneration(): void {
  sessionGeneration += 1;
  refreshInFlight = null;
}

function enqueueStorageTask<T>(op: () => Promise<T>): Promise<T> {
  const run = storageChain.then(op, op);
  storageChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function stillCurrent(expectedGeneration: number): boolean {
  return expectedGeneration === sessionGeneration;
}

async function persistSessionUnlocked(session: AuthSession, expectedGeneration: number): Promise<boolean> {
  if (!stillCurrent(expectedGeneration)) return false;
  await setItem(ACCESS_TOKEN_KEY, session.access_token);
  if (!stillCurrent(expectedGeneration)) return false;
  await setItem(REFRESH_TOKEN_KEY, session.refresh_token);
  if (!stillCurrent(expectedGeneration)) return false;
  await setItem(EXPIRES_AT_KEY, String(session.expires_at));
  if (!stillCurrent(expectedGeneration)) return false;
  if (session.email) await setItem(EMAIL_KEY, session.email);
  else await deleteItem(EMAIL_KEY);
  return stillCurrent(expectedGeneration);
}

async function clearSessionUnlocked(expectedGeneration: number): Promise<void> {
  if (!stillCurrent(expectedGeneration)) return;
  await deleteItem(ACCESS_TOKEN_KEY);
  if (!stillCurrent(expectedGeneration)) return;
  await deleteItem(REFRESH_TOKEN_KEY);
  if (!stillCurrent(expectedGeneration)) return;
  await deleteItem(EXPIRES_AT_KEY);
  if (!stillCurrent(expectedGeneration)) return;
  await deleteItem(EMAIL_KEY);
}

/** Read session and bind it to the generation that owned storage at snapshot time. */
async function takeSessionSnapshot(): Promise<{ session: AuthSession | null; generation: number }> {
  return enqueueStorageTask(async () => {
    const generation = sessionGeneration;
    const session = await readSessionUnlocked();
    if (!stillCurrent(generation)) {
      return { session: null, generation };
    }
    return { session, generation };
  });
}

export async function readSession(): Promise<AuthSession | null> {
  const { session } = await takeSessionSnapshot();
  return session;
}

async function persistSession(session: AuthSession, expectedGeneration: number): Promise<boolean> {
  return enqueueStorageTask(async () => persistSessionUnlocked(session, expectedGeneration));
}

export async function writeSession(session: AuthSession): Promise<void> {
  await enqueueStorageTask(async () => {
    bumpSessionGeneration();
    const generation = sessionGeneration;
    await persistSessionUnlocked(session, generation);
  });
}

export async function clearSession(): Promise<void> {
  await enqueueStorageTask(async () => {
    bumpSessionGeneration();
    const generation = sessionGeneration;
    await clearSessionUnlocked(generation);
  });
}

async function clearIfCurrent(generation: number): Promise<void> {
  await enqueueStorageTask(async () => {
    if (!stillCurrent(generation)) return;
    bumpSessionGeneration();
    await clearSessionUnlocked(sessionGeneration);
  });
}

async function refreshSession(session: AuthSession, generation: number): Promise<AuthSession | null> {
  if (!stillCurrent(generation)) return null;

  const { url, anonKey, ready } = supabaseConfig();
  if (!ready || !session.refresh_token) {
    if (isExpiring(session)) {
      await clearIfCurrent(generation);
      return null;
    }
    return stillCurrent(generation) ? session : null;
  }

  let response: Response;
  try {
    response = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    });
  } catch {
    if (!stillCurrent(generation)) return null;
    // Keep a still-valid access token; only treat as failure once it has expired.
    if (!isExpired(session)) return session;
    return null;
  }

  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !payload || typeof payload.access_token !== 'string') {
    if (!stillCurrent(generation)) return null;
    // Clear only when refresh credentials are confirmed invalid for this generation.
    if (response.status === 400 || response.status === 401) {
      await clearIfCurrent(generation);
      return null;
    }
    if (!isExpired(session)) return session;
    return null;
  }
  const expiresIn = Number(payload.expires_in || 3600);
  const user = payload.user && typeof payload.user === 'object' ? (payload.user as Record<string, unknown>) : null;
  const next: AuthSession = {
    access_token: payload.access_token,
    refresh_token: typeof payload.refresh_token === 'string' ? payload.refresh_token : session.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600),
    email: (user && typeof user.email === 'string' ? user.email : session.email) || '',
  };
  if (!stillCurrent(generation)) return null;
  const wrote = await persistSession(next, generation);
  if (!wrote) return null;
  return next;
}

async function refreshStored(session: AuthSession, generation: number): Promise<AuthSession | null> {
  if (!stillCurrent(generation)) return null;
  if (refreshInFlight && refreshInFlight.generation === generation) {
    return refreshInFlight.promise;
  }
  const promise = refreshSession(session, generation).finally(() => {
    if (refreshInFlight?.promise === promise) refreshInFlight = null;
  });
  refreshInFlight = { generation, promise };
  return promise;
}

export async function ensureSession(): Promise<AuthSession | null> {
  const { session, generation } = await takeSessionSnapshot();
  if (!session) return null;
  // Drain sign-out/sign-in queued behind this snapshot before returning or refreshing.
  await storageChain;
  if (!stillCurrent(generation)) return null;
  if (!isExpiring(session)) return session;
  return refreshStored(session, generation);
}

/** Used after a 401, even when the stored expiry has not passed yet. */
export async function forceRefresh(): Promise<AuthSession | null> {
  const { session, generation } = await takeSessionSnapshot();
  if (!session?.refresh_token) return null;
  // Drain sign-out/sign-in queued behind this snapshot before binding a refresh.
  await storageChain;
  if (!stillCurrent(generation)) return null;
  return refreshStored(session, generation);
}

/** Test-only: hold every storage mutation until the returned release runs. */
export function __holdStorageMutationsForTests(): () => void {
  let release!: () => void;
  storageMutationGate = new Promise<void>((resolve) => {
    release = () => {
      storageMutationGate = null;
      resolve();
    };
  });
  return release;
}

/** Test-only: hold every storage read until the returned release runs. */
export function __holdStorageReadsForTests(): () => void {
  let release!: () => void;
  storageReadGate = new Promise<void>((resolve) => {
    release = () => {
      storageReadGate = null;
      resolve();
    };
  });
  return release;
}

/** Test-only: reset generation, in-flight refresh, and memory-backed keys. */
export async function __resetAuthSessionForTests(): Promise<void> {
  storageMutationGate = null;
  storageReadGate = null;
  sessionGeneration = 0;
  refreshInFlight = null;
  memory.clear();
  await enqueueStorageTask(async () => {
    await deleteItem(ACCESS_TOKEN_KEY);
    await deleteItem(REFRESH_TOKEN_KEY);
    await deleteItem(EXPIRES_AT_KEY);
    await deleteItem(EMAIL_KEY);
  });
}

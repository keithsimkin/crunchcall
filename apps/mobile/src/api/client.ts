import { ensureSession, forceRefresh } from '../auth/session';
import { supabaseConfig } from './supabase';

export const API_ORIGIN = 'https://annotated.click';

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_ORIGIN}${normalized}`;
}

export type ApiResult<T> = {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
};

function reasonFrom(data: unknown, status: number): string {
  if (data && typeof data === 'object' && 'reason' in data) {
    const reason = (data as { reason?: unknown }).reason;
    if (typeof reason === 'string' && reason) return reason;
  }
  if (status === 0) return 'network';
  return `http_${status}`;
}

export async function apiRequest<T = unknown>(path: string, init?: RequestInit, attempt = 0): Promise<ApiResult<T>> {
  const session = await ensureSession();
  const headers = new Headers(init?.headers);
  if (session?.access_token) {
    headers.set('Authorization', `Bearer ${session.access_token}`);
  }
  const { anonKey } = supabaseConfig();
  if (anonKey && !headers.has('apikey')) headers.set('apikey', anonKey);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(apiUrl(path), { ...init, headers });
  } catch {
    return { ok: false, status: 0, data: null, error: 'network' };
  }

  if (response.status === 401 && attempt === 0 && session?.refresh_token) {
    const refreshed = await forceRefresh();
    if (refreshed) return apiRequest<T>(path, init, attempt + 1);
  }

  const data = (await response.json().catch(() => null)) as T | null;
  return {
    ok: response.ok,
    status: response.status,
    data,
    error: response.ok ? undefined : reasonFrom(data, response.status),
  };
}

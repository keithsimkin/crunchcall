const DEFAULT_URL = 'https://nnanwekmhkxcwxrbhtld.supabase.co';

export function supabaseConfig() {
  const url = (process.env.EXPO_PUBLIC_SUPABASE_URL || DEFAULT_URL).replace(/\/$/, '');
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
  return { url, anonKey, ready: Boolean(url && anonKey) };
}

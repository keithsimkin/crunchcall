interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  readonly VITE_WINDOWS_INSTALLER_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

declare module '*.mjs' {
  export function parseProviderExport(provider: string, raw: unknown): unknown
  const value: Record<string, unknown>
  export default value
}

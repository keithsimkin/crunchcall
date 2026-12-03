import type { SiteAuthSignIn, SiteAuthSignInResult, SiteAuthStatus } from '../desktop'

export function desktopSiteAuthAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.crunchcall?.siteAuthStatus)
}

export async function readSiteAuthStatus(): Promise<SiteAuthStatus | null> {
  const read = window.crunchcall?.siteAuthStatus
  if (!read) return null
  return read()
}

export async function beginDesktopSiteSignIn(email: string): Promise<SiteAuthSignInResult> {
  const run = window.crunchcall?.siteAuthSignIn
  if (!run) return { ok: false, error: 'Sign-in runs in the desktop app.' }
  return run(email.trim())
}

export async function cancelDesktopSiteSignIn(): Promise<void> {
  await window.crunchcall?.siteAuthCancel?.()
}

export async function signOutDesktopSite(): Promise<SiteAuthStatus | null> {
  const run = window.crunchcall?.siteAuthSignOut
  if (!run) return readSiteAuthStatus()
  return run()
}

export async function desktopAccessToken(): Promise<SiteAuthSignIn | null> {
  const read = window.crunchcall?.siteAuthToken
  if (!read) return null
  const result = await read()
  if (!result.ok) return null
  return result
}
export const AUTO_JOIN_CHOICES = [
  { id: 'policy', label: 'Follow policy' },
  { id: 'bot', label: 'Bot joins' },
  { id: 'desktop', label: 'Desktop only' },
  { id: 'skip', label: 'Skip' },
] as const

export type AutoJoinChoice = (typeof AUTO_JOIN_CHOICES)[number]['id']

export function googleEventIdFromUid(uid: string) {
  const match = /^google:[^:]+:(.+)$/.exec(uid)
  return match ? match[1] : ''
}

export function autoJoinAction(input: { desktop: boolean; googleConnected: boolean; registered: boolean }) {
  if (!input.desktop) {
    return { label: 'Desktop app', detail: 'Open the Windows app to connect Google Calendar for auto-join.' }
  }
  if (!input.googleConnected) {
    return { label: 'Connect Google for auto-join', detail: 'Google Calendar is not connected on this PC yet.' }
  }
  if (!input.registered) {
    return {
      label: 'Enable auto-join',
      detail: 'Google is connected. Turn on auto-join so a bot can be scheduled about two minutes before a meeting.',
    }
  }
  return { label: 'Auto-join on', detail: 'A bot can join meetings from this Google Calendar.' }
}

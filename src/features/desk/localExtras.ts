/**
 * Local-first extras that sit beside the engine desk:
 * persisted action checks, private notes, speaker renames, screen frames,
 * note-template choice, and locally scheduled bot jobs.
 * Everything here is stored on this PC (localStorage) and never uploaded
 * by the sync payload unless a caller explicitly includes it.
 */

export type ActionCheck = { done: boolean; at: number }
export type ActionStateMap = Record<string, ActionCheck>
export type ScreenFrame = { id: string; at: number; label: string; image: string }
export type LocalBotJob = {
  id: string
  url: string
  title: string
  status: string
  at: number
  botId?: string
}

const ACTION_KEY = 'crunchcall.actionState.v1'
const PRIVATE_KEY = 'crunchcall.privateNotes.v1'
const SPEAKERS_KEY = 'crunchcall.speakerNames.v1'
const FRAMES_KEY = 'crunchcall.screenFrames.v1'
const TEMPLATE_KEY = 'crunchcall.noteTemplate.v1'
const BOT_JOBS_KEY = 'crunchcall.botJobs.v1'

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as T
    return parsed ?? fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

// --- Action checks -----------------------------------------------------------

export function readActionState(): ActionStateMap {
  const raw = readJson<Record<string, unknown>>(ACTION_KEY, {})
  const out: ActionStateMap = {}
  for (const [id, value] of Object.entries(raw)) {
    if (value && typeof value === 'object') {
      const row = value as { done?: unknown; at?: unknown }
      out[id] = { done: row.done === true, at: typeof row.at === 'number' ? row.at : 0 }
    }
  }
  return out
}

export function isActionDone(state: ActionStateMap, actionId: string): boolean {
  return state[actionId]?.done === true
}

export function setActionDone(actionId: string, done: boolean): ActionStateMap {
  const state = readActionState()
  state[actionId] = { done, at: Date.now() }
  writeJson(ACTION_KEY, state)
  return state
}

// --- Private notes -----------------------------------------------------------

export function readPrivateNotes(): Record<string, string> {
  const raw = readJson<Record<string, unknown>>(PRIVATE_KEY, {})
  const out: Record<string, string> = {}
  for (const [id, value] of Object.entries(raw)) {
    if (typeof value === 'string') out[id] = value
  }
  return out
}

export function readPrivateNote(meetingId: string): string {
  return readPrivateNotes()[meetingId] ?? ''
}

export function savePrivateNote(meetingId: string, text: string): void {
  const notes = readPrivateNotes()
  if (text.trim()) notes[meetingId] = text
  else delete notes[meetingId]
  writeJson(PRIVATE_KEY, notes)
}

// --- Speaker renames ---------------------------------------------------------

export type SpeakerNameMap = Record<string, Record<string, string>>

export function readSpeakerNames(): SpeakerNameMap {
  const raw = readJson<Record<string, unknown>>(SPEAKERS_KEY, {})
  const out: SpeakerNameMap = {}
  for (const [meetingId, value] of Object.entries(raw)) {
    if (!value || typeof value !== 'object') continue
    const row = value as Record<string, unknown>
    const names: Record<string, string> = {}
    for (const [from, to] of Object.entries(row)) {
      if (typeof to === 'string' && to.trim()) names[from] = to.trim()
    }
    out[meetingId] = names
  }
  return out
}

export function speakerNameFor(meetingId: string, speaker: string): string {
  const names = readSpeakerNames()[meetingId]
  return names?.[speaker]?.trim() || speaker
}

/** Apply renames without re-reading storage per line (present.ts hot path). */
export function applySpeakerNames(meetingId: string | undefined, speaker: string, map?: SpeakerNameMap): string {
  if (!meetingId) return speaker
  const names = (map ?? readSpeakerNames())[meetingId]
  return names?.[speaker]?.trim() || speaker
}

export function renameSpeaker(meetingId: string, from: string, to: string): SpeakerNameMap {
  const all = readSpeakerNames()
  const names = { ...(all[meetingId] ?? {}) }
  const label = to.trim()
  if (label && label.toLowerCase() !== from.toLowerCase()) names[from] = label
  else delete names[from]
  all[meetingId] = names
  writeJson(SPEAKERS_KEY, all)
  return all
}

// --- Screen frames -----------------------------------------------------------

const MAX_FRAMES = 24

export function readScreenFrames(): Record<string, ScreenFrame[]> {
  return readJson<Record<string, ScreenFrame[]>>(FRAMES_KEY, {})
}

export function readFramesFor(meetingId: string): ScreenFrame[] {
  return readScreenFrames()[meetingId] ?? []
}

export function addScreenFrame(meetingId: string, frame: ScreenFrame): ScreenFrame[] {
  const all = readScreenFrames()
  const frames = [...(all[meetingId] ?? []), frame].slice(-MAX_FRAMES)
  all[meetingId] = frames
  if (!writeJson(FRAMES_KEY, all)) {
    // Quota: drop oldest half across the store and retry once.
    for (const key of Object.keys(all)) all[key] = all[key].slice(-Math.ceil(all[key].length / 2))
    writeJson(FRAMES_KEY, all)
    return all[meetingId] ?? []
  }
  return frames
}

// --- Note template -----------------------------------------------------------

export function readNoteTemplate(): string {
  try {
    return localStorage.getItem(TEMPLATE_KEY) || 'general'
  } catch {
    return 'general'
  }
}

export function saveNoteTemplate(id: string): void {
  try {
    localStorage.setItem(TEMPLATE_KEY, id)
  } catch {
    /* storage unavailable */
  }
}

// --- Local bot jobs ----------------------------------------------------------

export function readLocalBotJobs(): LocalBotJob[] {
  const raw = readJson<unknown[]>(BOT_JOBS_KEY, [])
  if (!Array.isArray(raw)) return []
  return raw.filter(
    (row): row is LocalBotJob =>
      Boolean(row) &&
      typeof row === 'object' &&
      typeof (row as LocalBotJob).id === 'string' &&
      typeof (row as LocalBotJob).url === 'string',
  )
}

export function addLocalBotJob(job: Omit<LocalBotJob, 'id' | 'at'> & { at?: number }): LocalBotJob[] {
  const entry: LocalBotJob = {
    ...job,
    id: `bot-${Date.now()}`,
    at: job.at ?? Date.now(),
  }
  const jobs = [entry, ...readLocalBotJobs()].slice(0, 25)
  writeJson(BOT_JOBS_KEY, jobs)
  return jobs
}

export function updateLocalBotJob(id: string, patch: Partial<LocalBotJob>): LocalBotJob[] {
  const jobs = readLocalBotJobs().map((job) => (job.id === id ? { ...job, ...patch } : job))
  writeJson(BOT_JOBS_KEY, jobs)
  return jobs
}

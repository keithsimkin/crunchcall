import { useEffect, useRef, useState } from 'react'
import { callEngine, engineAvailable } from '../features/engines/call'
import { engineById, engineDefaults, engineModules } from '../features/engines/catalog'
import {
  defaultDictateMode,
  defaultShortcutBindings,
  readDictateMode,
  readShortcutBindings,
  type DictateMode,
  type ShortcutBindings,
  type ShortcutChord,
  type ShortcutId,
} from './shortcuts'
import { useTheme, type ThemePreference } from './theme'
import { ExportIcon, KeyIcon, ListenIcon, MeetingsIcon, MicIcon, PcIcon } from './icons'

export type SettingsSection = 'listening' | 'speech' | 'notes' | 'machine' | 'license' | 'cloud'

export const settingsItems: { id: SettingsSection; label: string; hint: string; icon: typeof ListenIcon; find: string }[] = [
  {
    id: 'machine',
    label: 'System',
    hint: 'Name, theme, startup',
    icon: PcIcon,
    find: 'pc path folder version login local models windows startup appearance theme light dark system onboarding setup name restore defaults reset',
  },
  {
    id: 'listening',
    label: 'Listening',
    hint: 'Mic, language, cues',
    icon: ListenIcon,
    find: 'audio input microphone mic default headset cues speech willow whisper dictate groq language overlay position opacity indicator',
  },
  {
    id: 'speech',
    label: 'Speech',
    hint: 'Dictation & call audio',
    icon: MicIcon,
    find: 'whisper speech tiny small dictate dictation model download local cloud api key groq deepgram assemblyai willow external',
  },
  {
    id: 'notes',
    label: 'Notes',
    hint: 'Writers, coaching, keys',
    icon: MeetingsIcon,
    find: 'notes writer qwen llama model download coach coaching gemini claude openai anthropic api key credential secret cloud local',
  },
  {
    id: 'license',
    label: 'License',
    hint: 'Unlock and installer',
    icon: KeyIcon,
    find: 'license unlock buy purchase payment coaching export markdown signature authentic signed installer download',
  },
  {
    id: 'cloud',
    label: 'Cloud',
    hint: 'Account, upload, bot, automations',
    icon: ExportIcon,
    find: 'cloud sync account sign in magic link upload meeting library save to cloud annotated.click supabase calendar auto-join automations slack notion linear hubspot webhook salesforce attio gmail outlook asana monday zoho folk intercom plain posthog ashby rule channel database api key bot google recall meet zoom teams schedule',
  },
]

export type { DictateMode, ShortcutBindings, ShortcutChord, ShortcutId }

export type SupportActionId = 'restore' | 'support' | 'help'

export const supportItems: {
  id: SupportActionId
  label: string
  find: string
  external?: boolean
  href?: string
}[] = [
  {
    id: 'restore',
    label: 'Restore defaults',
    find: 'restore defaults reset factory fresh clear',
  },
  {
    id: 'support',
    label: 'Get support',
    find: 'support help contact email feedback bug',
    href: 'mailto:hello@annotated.click?subject=annotated%20support',
  },
  {
    id: 'help',
    label: 'Help center',
    find: 'help center docs documentation guide faq',
    external: true,
    href: 'https://annotated.click',
  },
]

export type InputDevice = string
export type CueId = 'talk' | 'stacked' | 'date' | 'next' | 'interrupt'
export type SpeechLanguage = 'auto' | 'english'

export const cueOptions: { id: CueId; name: string; help: string }[] = [
  { id: 'talk', name: 'Talk ratio', help: 'When one person is carrying the call.' },
  { id: 'stacked', name: 'Stacked topics', help: 'When the call jumps without closing the last point.' },
  { id: 'date', name: 'Missing date', help: 'When a next step has no day attached.' },
  { id: 'next', name: 'No next step', help: 'When the call is ending without an owner or action.' },
  { id: 'interrupt', name: 'Interruptions', help: 'When someone keeps getting cut off.' },
]

type StoredSettings = {
  speechId: string
  writerId: string
  coachId: string
  language: SpeechLanguage
  modelOverrides: Record<string, string>
  input: InputDevice
  cues: Record<CueId, boolean>
  showCues: boolean
  showMeetingIndicator: boolean
  /** Overlay panel opacity from 0.35 (more see-through) to 1 (solid). */
  overlayOpacity: number
  overlayPosition: OverlayPosition
  shortcuts: ShortcutBindings
  dictateMode: DictateMode
  launchAtLogin: boolean
  saveToCloud: boolean
}

export type OverlayPosition = 'center' | 'top-right' | 'top-left' | 'bottom-center'

export const overlayPositionOptions: [OverlayPosition, string][] = [
  ['center', 'Center'],
  ['top-right', 'Top right'],
  ['top-left', 'Top left'],
  ['bottom-center', 'Bottom'],
]

export function clampOverlayOpacity(value: number): number {
  if (!Number.isFinite(value)) return 0.94
  return Math.min(1, Math.max(0.35, Math.round(value * 100) / 100))
}

export function readOverlayPosition(value: unknown): OverlayPosition {
  if (value === 'top-right' || value === 'top-left' || value === 'bottom-center' || value === 'center') return value
  return 'center'
}

const storageKey = 'crunchcall.settings'

function readStringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return {}
  const out: Record<string, string> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === 'string') out[key] = item
  }
  return out
}

function savedInput(value: unknown): string {
  if (typeof value !== 'string') return 'default'
  const trimmed = value.trim()
  if (!trimmed || trimmed === 'array' || trimmed === 'headset' || trimmed === 'external') return 'default'
  return trimmed
}

function defaultCues(): Record<CueId, boolean> {
  return {
    talk: true,
    stacked: true,
    date: true,
    next: true,
    interrupt: false,
  }
}

function readCues(value: unknown): Record<CueId, boolean> {
  const base = defaultCues()
  if (!value || typeof value !== 'object') return base
  const raw = value as Record<string, unknown>
  for (const id of Object.keys(base) as CueId[]) {
    if (typeof raw[id] === 'boolean') base[id] = raw[id]
  }
  return base
}

function loadSettings(): StoredSettings {
  const fallback: StoredSettings = {
    speechId: engineDefaults.speech,
    writerId: engineDefaults.writer,
    coachId: engineDefaults.coach,
    language: 'auto',
    modelOverrides: {},
    input: 'default',
    cues: defaultCues(),
    showCues: true,
    showMeetingIndicator: true,
    overlayOpacity: 0.94,
    overlayPosition: 'center',
    shortcuts: defaultShortcutBindings,
    dictateMode: defaultDictateMode(),
    launchAtLogin: false,
    saveToCloud: false,
  }
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<StoredSettings>
    return {
      speechId: typeof parsed.speechId === 'string' ? parsed.speechId : fallback.speechId,
      writerId: typeof parsed.writerId === 'string' ? parsed.writerId : fallback.writerId,
      coachId: typeof parsed.coachId === 'string' ? parsed.coachId : fallback.coachId,
      language: parsed.language === 'english' ? 'english' : 'auto',
      modelOverrides: readStringMap(parsed.modelOverrides),
      input: savedInput(parsed.input),
      cues: readCues(parsed.cues),
      showCues: typeof parsed.showCues === 'boolean' ? parsed.showCues : true,
      showMeetingIndicator:
        typeof parsed.showMeetingIndicator === 'boolean' ? parsed.showMeetingIndicator : true,
      overlayOpacity:
        typeof parsed.overlayOpacity === 'number' ? clampOverlayOpacity(parsed.overlayOpacity) : fallback.overlayOpacity,
      overlayPosition: readOverlayPosition(parsed.overlayPosition),
      shortcuts: readShortcutBindings(parsed.shortcuts),
      dictateMode: readDictateMode(parsed.dictateMode),
      launchAtLogin: typeof parsed.launchAtLogin === 'boolean' ? parsed.launchAtLogin : false,
      saveToCloud: parsed.saveToCloud === true,
    }
  } catch {
    return fallback
  }
}

export type SettingsHandlers = ReturnType<typeof useSettingsState>

export function useSettingsState() {
  const initial = loadSettings()
  const { preference, setPreference, resolved } = useTheme()
  const [speechId, setSpeechId] = useState(initial.speechId)
  const [writerId, setWriterId] = useState(initial.writerId)
  const [coachId, setCoachId] = useState(initial.coachId)
  const [language, setLanguage] = useState<SpeechLanguage>(initial.language)
  const [modelOverrides, setModelOverrides] = useState<Record<string, string>>(initial.modelOverrides)
  const [input, setInput] = useState<InputDevice>(initial.input)
  const [cues, setCues] = useState(initial.cues)
  const [showCues, setShowCues] = useState(initial.showCues)
  const [showMeetingIndicator, setShowMeetingIndicator] = useState(initial.showMeetingIndicator)
  const [overlayOpacity, setOverlayOpacityState] = useState(initial.overlayOpacity)
  const [overlayPosition, setOverlayPosition] = useState<OverlayPosition>(initial.overlayPosition)
  const [shortcuts, setShortcutsState] = useState<ShortcutBindings>(initial.shortcuts)
  const [dictateMode, setDictateMode] = useState<DictateMode>(initial.dictateMode)
  const [launchAtLogin, setLaunchAtLogin] = useState(initial.launchAtLogin)
  const [saveToCloud, setSaveToCloud] = useState(initial.saveToCloud)

  function setOverlayOpacity(next: number) {
    setOverlayOpacityState(clampOverlayOpacity(next))
  }

  function setShortcut(id: ShortcutId, chord: ShortcutChord) {
    setShortcutsState((current) => ({ ...current, [id]: chord }))
  }

  function resetShortcuts() {
    setShortcutsState({ ...defaultShortcutBindings })
    setDictateMode(defaultDictateMode())
  }

  const [keys, setKeys] = useState<Record<string, string>>({})
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({})
  const [engineError, setEngineError] = useState<string | null>(null)

  useEffect(() => {
    const payload: StoredSettings = {
      speechId,
      writerId,
      coachId,
      language,
      modelOverrides,
      input,
      cues,
      showCues,
      showMeetingIndicator,
      overlayOpacity,
      overlayPosition,
      shortcuts,
      dictateMode,
      launchAtLogin,
      saveToCloud,
    }
    localStorage.setItem(storageKey, JSON.stringify(payload))
  }, [
    speechId,
    writerId,
    coachId,
    language,
    modelOverrides,
    input,
    cues,
    showCues,
    showMeetingIndicator,
    overlayOpacity,
    overlayPosition,
    shortcuts,
    dictateMode,
    launchAtLogin,
    saveToCloud,
  ])

  useEffect(() => {
    void window.crunchcall?.setDictateShortcut?.({
      chord: shortcuts['dictate.global'],
      mode: dictateMode,
    })
  }, [shortcuts, dictateMode])

  useEffect(() => {
    if (!engineAvailable()) return
    let cancelled = false
    async function hydrate() {
      const next: Record<string, boolean> = {}
      for (const item of engineModules) {
        if (!item.needsKey) continue
        const result = await callEngine('secrets.has', { moduleId: item.id })
        if (cancelled) return
        if (!result.ok) {
          setEngineError(result.message)
          return
        }
        const saved = Boolean((result.result as { saved?: unknown } | null)?.saved)
        if (saved) next[item.id] = true
      }
      if (cancelled) return
      setSavedKeys(next)
      setEngineError(null)
    }
    void hydrate()
    return () => {
      cancelled = true
    }
  }, [])

  const loginReady = useRef(false)
  useEffect(() => {
    const api = window.crunchcall
    if (!api?.openAtLogin) {
      loginReady.current = true
      return
    }
    let cancel = false
    void api.openAtLogin().then((on) => {
      if (cancel) return
      if (typeof on === 'boolean') setLaunchAtLogin(on)
      loginReady.current = true
    })
    return () => {
      cancel = true
    }
  }, [])

  useEffect(() => {
    if (!loginReady.current) return
    void window.crunchcall?.setOpenAtLogin?.(launchAtLogin)
  }, [launchAtLogin])

  useEffect(() => {
    if (!engineAvailable()) return
    void callEngine('settings.set', {
      values: {
        speech: speechId,
        writer: writerId,
        coach: coachId,
        language,
        modelOverrides,
      },
    })
  }, [speechId, writerId, coachId, language, modelOverrides])

  function setKey(id: string, value: string) {
    setKeys((current) => ({ ...current, [id]: value }))
  }

  async function commitKey(id: string, value: string) {
    if (!engineAvailable()) {
      setEngineError('Keys save in the desktop app.')
      return
    }
    const trimmed = value.trim()
    if (!trimmed) {
      const cleared = await callEngine('secrets.delete', { moduleId: id })
      if (!cleared.ok) {
        setEngineError(cleared.message)
        return
      }
      setSavedKeys((current) => {
        const next = { ...current }
        delete next[id]
        return next
      })
      setKeys((current) => {
        const next = { ...current }
        delete next[id]
        return next
      })
      setEngineError(null)
      return
    }
    const saved = await callEngine('secrets.put', { moduleId: id, key: trimmed })
    if (!saved.ok) {
      setEngineError(saved.message)
      return
    }
    setSavedKeys((current) => ({ ...current, [id]: true }))
    setKeys((current) => ({ ...current, [id]: '' }))
    setEngineError(null)
  }

  function setModelOverride(moduleId: string, value: string) {
    const trimmed = value.trim()
    setModelOverrides((current) => {
      const fallback = engineById(moduleId)?.model ?? ''
      if (!trimmed || trimmed === fallback) {
        if (!(moduleId in current)) return current
        const next = { ...current }
        delete next[moduleId]
        return next
      }
      return { ...current, [moduleId]: trimmed }
    })
  }

  function toggleCue(id: CueId) {
    setCues((current) => ({ ...current, [id]: !current[id] }))
  }

  function reset() {
    setSpeechId(engineDefaults.speech)
    setWriterId(engineDefaults.writer)
    setCoachId(engineDefaults.coach)
    setLanguage('auto')
    setModelOverrides({})
    setInput('default')
    setCues(defaultCues())
    setShowCues(true)
    setShowMeetingIndicator(true)
    setOverlayOpacityState(0.94)
    setOverlayPosition('center')
    setShortcutsState({ ...defaultShortcutBindings })
    setDictateMode(defaultDictateMode())
    setLaunchAtLogin(false)
    setSaveToCloud(false)
    setKeys({})
    setEngineError(null)
  }

  return {
    speechId,
    setSpeechId,
    writerId,
    setWriterId,
    coachId,
    setCoachId,
    language,
    setLanguage,
    modelOverrides,
    setModelOverride,
    input,
    setInput,
    cues,
    toggleCue,
    showCues,
    setShowCues,
    showMeetingIndicator,
    setShowMeetingIndicator,
    overlayOpacity,
    setOverlayOpacity,
    overlayPosition,
    setOverlayPosition,
    shortcuts,
    setShortcut,
    resetShortcuts,
    dictateMode,
    setDictateMode,
    launchAtLogin,
    setLaunchAtLogin,
    saveToCloud,
    setSaveToCloud,
    theme: preference,
    setTheme: setPreference as (next: ThemePreference) => void,
    resolvedTheme: resolved,
    keys,
    setKey,
    savedKeys,
    commitKey,
    engineError,
    reset,
  }
}

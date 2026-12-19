import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { CalendarEvent } from './features/calendar/ics'
import { meetingsCalendarEmpty } from './features/calendar/connectCopy'
import { dismiss, onCalendarStart, resetCalendar, setActiveMeeting } from './features/calendar/store'
import { clearDeskStorage } from './lib/storage'
import { setIndexedNotes } from './features/desk/notesIndex'
import { demoForced, disableDemoSeed, enableDemoSeed, seedDemoData } from './features/desk/demoSeed'
import { deleteMeeting, loadDesk, saveFolders } from './features/desk/store'
import { deleteCloudMeeting } from './features/sync/api'
import { uploadFinishedMeeting } from './features/sync/upload'
import { isAppHash, isEmbedDemo } from './ui/appSurface'
import { demoAsk, type MeetingRow, type ProjectAccent, type ProjectFolder } from './ui/fixtures'
import { BoltIcon, CalendarIcon, CheckIcon, DownloadIcon, ExternalLinkIcon, FolderIcon, GearIcon, HomeIcon, ImportIcon, LiveIcon, LogoMark, MicIcon, PeopleIcon, PlugIcon, ShortcutIcon } from './ui/icons'
import { emptyProfile, profileInitials, readProfile, writeProfile, type Profile } from './ui/profile'
import { useSettingsState, type SettingsSection } from './ui/settingsState'
import { eventMatchesChord } from './ui/shortcuts'
import { AccountPage } from './ui/AccountPage'
import { MeetingPage } from './ui/MeetingPage'
import { BuyPage } from './ui/BuyPage'
import { LegalPage } from './ui/LegalPage'
import { LicensePrompt } from './ui/LicensePrompt'
import { needsLicensePrompt, sitePage } from './ui/licenseGate'
import { desktopAccessToken } from './ui/desktopSiteAuth'
import { hasAuthCallback, routeSignedInUser } from './ui/siteAuth'
import { SITE_URL, useLicense } from './ui/useLicense'
import { useUpdates } from './ui/useUpdates'
import type { AskFocus } from './features/ask/context'
import { runDemoTour } from './ui/demoTour'
import { DictatePopup } from './ui/DictatePopup'
import { MeetingsScreen, StartAsk } from './ui/MeetingsScreen'
import { useCalendarClock, useCalendarSignIn } from './ui/useCalendar'
import './App.css'

/** Lazy screens keep the first paint on Home, not every route's module graph. */
const LandingPage = lazy(() => import('./ui/LandingPage').then((m) => ({ default: m.LandingPage })))
const CalendarScreen = lazy(() => import('./ui/CalendarScreen').then((m) => ({ default: m.CalendarScreen })))
const McpScreen = lazy(() => import('./ui/McpScreen').then((m) => ({ default: m.McpScreen })))
const ProjectsScreen = lazy(() => import('./ui/ProjectsScreen').then((m) => ({ default: m.ProjectsScreen })))
const Onboarding = lazy(() => import('./ui/Onboarding').then((m) => ({ default: m.Onboarding })))
const SettingsDialog = lazy(() => import('./ui/SettingsScreen').then((m) => ({ default: m.SettingsDialog })))
const ShortcutsScreen = lazy(() => import('./ui/ShortcutsScreen').then((m) => ({ default: m.ShortcutsScreen })))
const DictateScreen = lazy(() => import('./ui/DictateScreen').then((m) => ({ default: m.DictateScreen })))
const FloatingAsk = lazy(() => import('./ui/FloatingAsk').then((m) => ({ default: m.FloatingAsk })))
const LiveScreen = lazy(() => import('./ui/LiveScreen').then((m) => ({ default: m.LiveScreen })))
const NotesScreen = lazy(() => import('./ui/NotesScreen').then((m) => ({ default: m.NotesScreen })))
const ActionsScreen = lazy(() => import('./ui/ActionsScreen').then((m) => ({ default: m.ActionsScreen })))
const PeopleScreen = lazy(() => import('./ui/PeopleScreen').then((m) => ({ default: m.PeopleScreen })))
const AutomationsScreen = lazy(() => import('./ui/AutomationsScreen').then((m) => ({ default: m.AutomationsScreen })))
const ImportsScreen = lazy(() => import('./ui/ImportsScreen').then((m) => ({ default: m.ImportsScreen })))

type View =
  | { name: 'list' }
  | { name: 'live'; fresh: boolean; title?: string; instanceKey?: string; meetingId?: string }
  | { name: 'dictate' }
  | { name: 'notes'; id: string }
  | { name: 'calendar' }
  | { name: 'shortcuts' }
  | { name: 'projects' }
  | { name: 'actions' }
  | { name: 'people' }
  | { name: 'automations' }
  | { name: 'imports' }
  | { name: 'connect' }

type Section =
  | 'meetings'
  | 'live'
  | 'dictate'
  | 'calendar'
  | 'shortcuts'
  | 'projects'
  | 'actions'
  | 'people'
  | 'automations'
  | 'imports'
  | 'connect'

function askFocusFor(view: View): AskFocus {
  switch (view.name) {
    case 'notes':
      return { page: 'notes', meetingId: view.id }
    case 'live':
      return { page: 'live', title: view.title }
    case 'list':
      return { page: 'list' }
    case 'dictate':
      return { page: 'dictate' }
    case 'calendar':
      return { page: 'calendar' }
    case 'projects':
      return { page: 'projects' }
    case 'shortcuts':
      return { page: 'shortcuts' }
    case 'connect':
      return { page: 'connect' }
    case 'actions':
    case 'people':
    case 'automations':
    case 'imports':
      return { page: 'list' }
  }
}

export default function App() {
  const [rows, setRows] = useState<MeetingRow[]>([])
  const [notesById, setNotesById] = useState<Record<string, import('./ui/fixtures').RichNotes>>({})
  const [folders, setFolders] = useState<ProjectFolder[]>([])
  const [deskReady, setDeskReady] = useState(false)
  const [view, setView] = useState<View>({ name: 'list' })
  const settings = useSettingsState()
  const license = useLicense()
  const update = useUpdates()
  const { calendar, upcoming, due, now } = useCalendarClock()
  const { desktop: calendarDesktop, signIn: calendarSignIn } = useCalendarSignIn()
  const [settingsOpen, setSettingsOpen] = useState<SettingsSection | null>(null)
  const [licenseSheetOpen, setLicenseSheetOpen] = useState(false)
  const [profile, setProfile] = useState(() => {
    // Force only inside the isolated Electron demo profile. A browser ?demo=1
    // / embed visit fills an empty desk and leaves existing notes alone.
    if (window.crunchcall?.demoIsolated) seedDemoData({ force: true })
    else if (isEmbedDemo()) {
      enableDemoSeed()
      seedDemoData()
    } else if (demoForced()) seedDemoData()
    return readProfile()
  })
  const [setupOpen, setSetupOpen] = useState(() => {
    if (typeof window !== 'undefined' && isEmbedDemo()) return false
    return !readProfile().onboarded
  })
  const [showAsk, setShowAsk] = useState(false)
  const [searchNonce, setSearchNonce] = useState(0)
  const [dictateOpen, setDictateOpen] = useState(false)
  const [noteJump, setNoteJump] = useState<{ meetingId: string; utteranceId?: string; nonce: number } | null>(null)
  const [marketing, setMarketing] = useState(() => {
    if (typeof window === 'undefined') return false
    if (window.crunchcall) return false
    // Auth callbacks use the hash for tokens/errors — that is not the product surface.
    if (hasAuthCallback()) return false
    // Circleback-style product iframe / shareable demo — never show marketing chrome.
    if (isEmbedDemo()) return false
    return !isAppHash()
  })
  const desktop = typeof window !== 'undefined' && Boolean(window.crunchcall)
  const recording =
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('record') === '1'
  const person = profile.name.trim()

  useEffect(() => {
    if (!desktop) return
    window.crunchcall?.setChrome?.(settings.resolvedTheme).catch(() => {})
  }, [desktop, settings.resolvedTheme])

  useEffect(() => {
    // The desktop window opens on the app. A browser without #app gets the
    // marketing page, and Open the app moves into the product.
    if (window.crunchcall) {
      if (!isAppHash()) history.replaceState({ surface: 'app' }, '', '#app')
      return
    }
    if (!isEmbedDemo()) return
    document.documentElement.dataset.embed = 'demo'
    if (!isAppHash()) {
      history.replaceState({ surface: 'app', embed: true }, '', `${window.location.pathname}${window.location.search}#app`)
    }
    setMarketing(false)
    setSetupOpen(false)
  }, [])

  useEffect(() => {
    const api = window.crunchcall
    if (!api?.onAppCommand) return
    return api.onAppCommand((command) => {
      if (command === 'updates') return
      if (setupOpen) return
      setMarketing(false)
      setSettingsOpen(command === 'settings' ? 'machine' : null)
      if (!isAppHash()) history.pushState({ surface: 'app' }, '', '#app')
      if (command === 'dashboard') setView({ name: 'list' })
      else if (command === 'meeting') setView({ name: 'live', fresh: true })
      else if (command === 'calendar') setView({ name: 'calendar' })
      else if (command === 'projects') setView({ name: 'projects' })
    })
  }, [setupOpen])

  useEffect(() => {
    return onCalendarStart(() => {
      setMarketing(false)
      setSettingsOpen(null)
      if (!isAppHash()) history.pushState({ surface: 'app' }, '', '#app')
      setView((current) => (current.name === 'live' ? current : { name: 'list' }))
    })
  }, [])

  useEffect(() => {
    setActiveMeeting(view.name === 'live' ? (view.instanceKey ?? null) : null)
  }, [view])

  useEffect(() => {
    function onPop() {
      setSettingsOpen(null)
      if (!desktop && hasAuthCallback()) {
        setMarketing(false)
        return
      }
      if (!desktop && isEmbedDemo()) {
        setMarketing(false)
        return
      }
      if (!desktop && !isAppHash()) {
        setMarketing(true)
        return
      }
      setMarketing(false)
      setView({ name: 'list' })
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [desktop])

  function saveProfile(next: Profile) {
    const saved = { ...next, name: next.name.slice(0, 48), onboarded: profile.onboarded }
    writeProfile(saved)
    setProfile(saved)
  }

  function finishSetup(next: Profile, destination?: 'home' | 'connect') {
    const done = { ...next, name: next.name.trim().slice(0, 48), onboarded: true }
    writeProfile(done)
    setProfile(done)
    setSetupOpen(false)
    setSettingsOpen(null)
    if (destination === 'connect') setView({ name: 'connect' })
    else setView({ name: 'list' })
  }

  function runSetup() {
    setSettingsOpen(null)
    setSetupOpen(true)
  }

  async function refreshDesk() {
    const desk = await loadDesk()
    setRows(desk.rows)
    setNotesById(desk.notes)
    setFolders(desk.folders)
    setIndexedNotes(desk.notes)
    setDeskReady(true)
    if (demoForced() || desk.rows.length > 0) {
      const next = readProfile()
      setProfile(next)
      if (next.onboarded) setSetupOpen(false)
    }
  }

  useEffect(() => {
    void refreshDesk()
  }, [])

  useEffect(() => {
    // Warm the next screens after Home paints so nav stays snappy.
    if (marketing || setupOpen) return
    const warm = () => {
      void import('./ui/LiveScreen')
      void import('./ui/FloatingAsk')
      void import('./ui/SettingsScreen')
      void import('./ui/NotesScreen')
    }
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(warm, { timeout: 1800 })
      return () => window.cancelIdleCallback(id)
    }
    const timer = window.setTimeout(warm, 400)
    return () => window.clearTimeout(timer)
  }, [marketing, setupOpen])

  const deepLinkDone = useRef(false)
  useEffect(() => {
    if (deepLinkDone.current || !deskReady || rows.length === 0) return
    let params: URLSearchParams
    try {
      const search = new URLSearchParams(window.location.search)
      const hash = window.location.hash
      const hashQuery = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : ''
      params = new URLSearchParams(search.toString() || hashQuery)
    } catch {
      return
    }
    const screen = params.get('view')
    const meetingId = params.get('meeting') || params.get('id')
    if (!screen) {
      deepLinkDone.current = true
      return
    }
    deepLinkDone.current = true
    // Consume the deep link once so later desk refreshes do not yank the view back.
    const url = new URL(window.location.href)
    url.searchParams.delete('view')
    url.searchParams.delete('meeting')
    url.searchParams.delete('id')
    history.replaceState({ surface: 'app' }, '', `${url.pathname}${url.search}#app`)
    setMarketing(false)
    setSetupOpen(false)
    if (screen === 'live') {
      const live = rows.find((item) => item.id === (meetingId || 'live-product')) ?? rows.find((item) => item.status === 'live')
      if (live) setView({ name: 'live', fresh: false, title: live.title, meetingId: live.id })
      else setView({ name: 'live', fresh: true })
      return
    }
    if (screen === 'notes' && meetingId) {
      setView({ name: 'notes', id: meetingId })
    }
  }, [deskReady, rows])

  useEffect(() => {
    setIndexedNotes(notesById)
  }, [notesById])

  useEffect(() => {
    if (deskReady) document.documentElement.dataset.desk = 'ready'
  }, [deskReady])

  useEffect(() => {
    const screen = showAsk
      ? 'ask'
      : settingsOpen
        ? 'settings'
        : view.name === 'list'
          ? 'home'
          : view.name === 'notes'
            ? 'notes'
            : view.name
    document.documentElement.dataset.screen = screen
  }, [showAsk, settingsOpen, view])

  useEffect(() => {
    if (!demoForced()) return
    const go = (target: string) =>
      new Promise<boolean>((resolve) => {
        setMarketing(false)
        setSetupOpen(false)
        setDictateOpen(false)
        if (target === 'ask') {
          setSettingsOpen(null)
          setShowAsk(true)
          setView({ name: 'notes', id: 'pricing' })
        } else if (target === 'settings') {
          setShowAsk(false)
          setView({ name: 'list' })
          setSettingsOpen('license')
        } else {
          setShowAsk(false)
          setSettingsOpen(null)
          if (target === 'home') setView({ name: 'list' })
          else if (target === 'notes') setView({ name: 'notes', id: 'pricing' })
          else if (target === 'live') setView({ name: 'live', fresh: false, title: 'Product sync', meetingId: 'live-product' })
          else if (target === 'dictate') setView({ name: 'dictate' })
          else if (target === 'calendar') setView({ name: 'calendar' })
          else if (target === 'projects') setView({ name: 'projects' })
          else if (target === 'shortcuts') setView({ name: 'shortcuts' })
          else if (target === 'connect') setView({ name: 'connect' })
        }
        const started = Date.now()
        const tick = () => {
          const root = document.documentElement
          const screen = root.dataset.screen
          const ready = root.dataset.desk === 'ready' && screen === target
          const text = document.body?.textContent ?? ''
          const painted =
            (target !== 'live' || text.includes('Missing date')) &&
            (target !== 'notes' || text.includes('three-tier deck')) &&
            (target !== 'ask' || text.includes('private option')) &&
            (target !== 'settings' || text.includes('fieldnote.example')) &&
            (target !== 'home' || text.includes('Northwind')) &&
            (target !== 'calendar' || text.includes('Northwind')) &&
            (target !== 'dictate' || text.includes('Maya')) &&
            (target !== 'projects' || text.includes('six-week pilot')) &&
            (target !== 'shortcuts' || text.includes('system-wide dictation')) &&
            (target !== 'connect' || text.includes('Let Claude, Cursor, ChatGPT'))
          if (ready && painted) {
            window.setTimeout(() => resolve(true), 240)
            return
          }
          if (Date.now() - started > 8000) {
            resolve(false)
            return
          }
          window.requestAnimationFrame(tick)
        }
        window.requestAnimationFrame(tick)
      })
    window.__annotatedCapture = go
    return () => {
      delete window.__annotatedCapture
    }
  }, [])

  useEffect(() => {
    if (!recording) return
    window.__annotatedTour = () => runDemoTour()
    return () => {
      delete window.__annotatedTour
    }
  }, [recording])

  useEffect(() => {
    if (!deskReady) return
    void saveFolders(folders)
  }, [folders, deskReady])

  async function restoreApp() {
    settings.reset()
    resetCalendar()
    clearDeskStorage()
    disableDemoSeed()
    const desk = await loadDesk()
    for (const row of desk.rows) await deleteMeeting(row.id)
    await saveFolders([])
    try {
      localStorage.removeItem('crunchcall.desk.v1')
      localStorage.removeItem('crunchcall.folders')
      localStorage.removeItem('crunchcall.dictations')
    } catch {
      /* storage still cleared for this session */
    }
    const blank = emptyProfile()
    writeProfile(blank)
    setProfile(blank)
    setRows([])
    setNotesById({})
    setFolders([])
    setSettingsOpen(null)
    setView({ name: 'list' })
    setSetupOpen(true)
  }

  function openMeeting(id: string) {
    const meeting = rows.find((item) => item.id === id)
    if (!meeting) return
    setSettingsOpen(null)
    setNoteJump(null)
    setView(
      meeting.status === 'live'
        ? { name: 'live', fresh: false, title: meeting.title, meetingId: meeting.id }
        : { name: 'notes', id },
    )
  }

  function openFromAsk(meetingId: string, utteranceId?: string) {
    const meeting = rows.find((item) => item.id === meetingId)
    if (!meeting) return
    setSettingsOpen(null)
    if (meeting.status === 'live') {
      setNoteJump(null)
      setView({ name: 'live', fresh: false, title: meeting.title, meetingId: meeting.id })
      return
    }
    setNoteJump({ meetingId, utteranceId, nonce: Date.now() })
    setView({ name: 'notes', id: meetingId })
  }

  function fileMeeting(meetingId: string, folderId: string) {
    setFolders((current) =>
      current.map((folder) => {
        const meetingIds = folder.meetingIds.filter((id) => id !== meetingId)
        if (folder.id !== folderId) return { ...folder, meetingIds }
        return { ...folder, meetingIds: [...meetingIds, meetingId] }
      }),
    )
  }

  function addFolder(name: string): string {
    const id = `folder-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'new'}-${folders.length + 1}`
    const accents: ProjectAccent[] = ['green', 'blue', 'violet', 'amber', 'rose', 'slate']
    setFolders((current) => [
      ...current,
      {
        id,
        name,
        blurb: 'A new folder on the desk. File meetings here as they land.',
        accent: accents[current.length % accents.length],
        meetingIds: [],
      },
    ])
    return id
  }

  function openLive() {
    const live = rows.find((item) => item.status === 'live')
    setView(
      live
        ? { name: 'live', fresh: false, title: live.title, meetingId: live.id }
        : { name: 'live', fresh: false },
    )
  }

  useEffect(() => {
    function typing(target: EventTarget | null) {
      if (!(target instanceof HTMLElement)) return false
      const tag = target.tagName
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
    }

    function go(next: View) {
      setSettingsOpen(null)
      setView(next)
    }

    const actions: Record<string, () => void> = {
      'nav.home': () => go({ name: 'list' }),
      'nav.live': () => {
        setSettingsOpen(null)
        const live = rows.find((item) => item.status === 'live')
        setView({ name: 'live', fresh: !live, title: live?.title, meetingId: live?.id })
      },
      'nav.dictate': () => go({ name: 'dictate' }),
      'nav.search': () => {
        setSearchNonce((current) => current + 1)
        go({ name: 'projects' })
      },
      'nav.calendar': () => go({ name: 'calendar' }),
      'nav.projects': () => go({ name: 'projects' }),
      'nav.shortcuts': () => go({ name: 'shortcuts' }),
      'nav.connect': () => go({ name: 'connect' }),
      'meeting.new': () => go({ name: 'live', fresh: true }),
      'settings.listening': () => setSettingsOpen('listening'),
      'settings.speech': () => setSettingsOpen('speech'),
      'settings.notes': () => setSettingsOpen('notes'),
      'settings.machine': () => setSettingsOpen('machine'),
    }

    function onKey(event: KeyboardEvent) {
      if (setupOpen || marketing) return
      if (event.defaultPrevented) return
      if (typing(event.target)) return

      for (const [id, run] of Object.entries(actions)) {
        const chord = settings.shortcuts[id as keyof typeof settings.shortcuts]
        if (!chord || id === 'dictate.global') continue
        if (!eventMatchesChord(event, chord)) continue
        event.preventDefault()
        run()
        return
      }
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [rows, setupOpen, marketing, settings.shortcuts])

  async function removeMeeting(id: string) {
    const session = await desktopAccessToken()
    if (session) {
      const cloud = await deleteCloudMeeting(session.access_token, { clientId: id })
      if (!cloud.ok) throw new Error(cloud.message)
    }
    await deleteMeeting(id)
    setRows((current) => current.filter((item) => item.id !== id))
    setFolders((current) => current.map((folder) => ({ ...folder, meetingIds: folder.meetingIds.filter((item) => item !== id) })))
    if (view.name === 'notes' && view.id === id) setView({ name: 'list' })
  }

  function beginFromCalendar(event: CalendarEvent, fromPrompt: boolean) {
    if (fromPrompt) dismiss(event.instanceKey)
    setMarketing(false)
    setSettingsOpen(null)
    if (!isAppHash()) history.pushState({ surface: 'app' }, '', '#app')
    setView({ name: 'live', fresh: true, title: event.title, instanceKey: event.instanceKey })
  }

  function openFromLanding(next?: 'list' | 'live' | 'settings') {
    if (!isAppHash()) history.pushState({ surface: 'app' }, '', '#app')
    setMarketing(false)
    setSettingsOpen(next === 'settings' ? 'machine' : null)
    if (next === 'live') setView({ name: 'live', fresh: true })
    else setView({ name: 'list' })
  }

  function openSite() {
    const open = window.crunchcall?.openExternal
    if (open) {
      void open(SITE_URL)
      return
    }
    window.open(SITE_URL, '_blank', 'noopener,noreferrer')
  }

  const page = typeof window === 'undefined' ? null : sitePage(window.location.pathname)
  // Magic-link callbacks often land on `/` with tokens in the hash. Capture the
  // session and send signed-in browsers to the account dashboard (not marketing).
  if (!desktop && typeof window !== 'undefined') {
    const signedIn = routeSignedInUser(window.location.pathname)
    if (signedIn && !page) return null
  }
  if (!desktop && page === 'buy') return <BuyPage />
  if (!desktop && page === 'account') return <AccountPage />
  if (!desktop && page === 'meeting') return <MeetingPage />
  if (!desktop && page === 'privacy') return <LegalPage kind="privacy" />
  if (!desktop && page === 'terms') return <LegalPage kind="terms" />
  if (desktop && !license.status) return null
  // Soft wall: browse the app without a key. Paid actions open the license sheet.
  if (needsLicensePrompt(desktop, license.status)) {
    return <LicensePrompt refresh={license.refresh} />
  }

  const askForLicense = () => {
    if (license.unlocked) {
      setSettingsOpen('license')
      return
    }
    setLicenseSheetOpen(true)
  }

  if (marketing) {
    return (
      <Suspense fallback={null}>
        <LandingPage onOpenApp={openFromLanding} />
      </Suspense>
    )
  }

  const section: Section =
    view.name === 'live' ||
    view.name === 'dictate' ||
    view.name === 'calendar' ||
    view.name === 'shortcuts' ||
    view.name === 'projects' ||
    view.name === 'actions' ||
    view.name === 'people' ||
    view.name === 'automations' ||
    view.name === 'imports' ||
    view.name === 'connect'
      ? view.name
      : 'meetings'
  const openActionCount = Object.values(notesById).reduce(
    (sum, notes) => sum + notes.actions.filter((action) => !action.done).length,
    0,
  )
  const notesMeeting = view.name === 'notes' ? rows.find((item) => item.id === view.id) : undefined

  return (
    <div className="app">
      {recording ? <div id="demo-cursor" className="demo-cursor" aria-hidden="true" /> : null}
      <aside className="side">
        <button
          type="button"
          className="brand"
          onClick={() => {
            setSettingsOpen(null)
            setView({ name: 'list' })
          }}
        >
          <LogoMark />
          <span>annotated</span>
        </button>
        <nav className="nav" aria-label="Primary">
          <button
            type="button"
            className={section === 'meetings' ? 'nav-item on' : 'nav-item'}
            onClick={() => {
              setSettingsOpen(null)
              setView({ name: 'list' })
            }}
          >
            <HomeIcon />
            <span>Home</span>
          </button>
          <button
            type="button"
            className={section === 'live' ? 'nav-item on' : 'nav-item'}
            onClick={() => {
              setSettingsOpen(null)
              openLive()
            }}
          >
            <LiveIcon />
            <span>Live</span>
          </button>
          <button
            type="button"
            className={section === 'dictate' ? 'nav-item on' : 'nav-item'}
            onClick={() => {
              setSettingsOpen(null)
              setView({ name: 'dictate' })
            }}
          >
            <MicIcon />
            <span>Dictate</span>
          </button>
          <div className="nav-rule" />
          <button
            type="button"
            className={section === 'calendar' ? 'nav-item on' : 'nav-item'}
            onClick={() => {
              setSettingsOpen(null)
              setView({ name: 'calendar' })
            }}
          >
            <CalendarIcon />
            <span>Calendar</span>
          </button>
          <button
            type="button"
            className={section === 'projects' ? 'nav-item on' : 'nav-item'}
            onClick={() => {
              setSettingsOpen(null)
              setView({ name: 'projects' })
            }}
          >
            <FolderIcon />
            <span>Projects</span>
          </button>
          <button
            type="button"
            className={section === 'actions' ? 'nav-item on' : 'nav-item'}
            onClick={() => {
              setSettingsOpen(null)
              setView({ name: 'actions' })
            }}
          >
            <CheckIcon />
            <span>Actions</span>
            {openActionCount > 0 ? <span className="nav-badge">{openActionCount}</span> : null}
          </button>
          <button
            type="button"
            className={section === 'people' ? 'nav-item on' : 'nav-item'}
            onClick={() => {
              setSettingsOpen(null)
              setView({ name: 'people' })
            }}
          >
            <PeopleIcon />
            <span>People</span>
          </button>
          <button
            type="button"
            className={section === 'automations' ? 'nav-item on' : 'nav-item'}
            onClick={() => {
              setSettingsOpen(null)
              setView({ name: 'automations' })
            }}
          >
            <BoltIcon />
            <span>Automations</span>
          </button>
          <button
            type="button"
            className={section === 'imports' ? 'nav-item on' : 'nav-item'}
            onClick={() => {
              setSettingsOpen(null)
              setView({ name: 'imports' })
            }}
          >
            <ImportIcon />
            <span>Import</span>
          </button>
          <button
            type="button"
            className={section === 'shortcuts' ? 'nav-item on' : 'nav-item'}
            onClick={() => {
              setSettingsOpen(null)
              setView({ name: 'shortcuts' })
            }}
          >
            <ShortcutIcon />
            <span>Shortcuts</span>
          </button>
        </nav>
        <div className="side-foot">
          <button type="button" className="site-link" onClick={openSite}>
            <LogoMark size={16} />
            <span>Visit site</span>
            <ExternalLinkIcon />
          </button>
          <div className={update.ready ? 'foot-connect has-update' : 'foot-connect'}>
          <button
            type="button"
            className="local-card connect-card"
            aria-current={section === 'connect' ? 'page' : undefined}
            onClick={() => {
              setSettingsOpen(null)
              setView({ name: 'connect' })
            }}
          >
            <span className="connect-card-head">
              <PlugIcon />
              <p className="local-title">Connect</p>
            </span>
            <p>Claude, ChatGPT, and Muse can read notes. Local or hosted.</p>
          </button>
          {update.ready ? (
            <button
              type="button"
              className="update-download"
              onClick={update.install}
              disabled={update.phase === 'downloading' || update.phase === 'downloaded'}
            >
              <DownloadIcon />
              <span>
                {update.phase === 'downloading'
                  ? `Downloading ${update.percent}%`
                  : update.phase === 'downloaded'
                    ? 'Installing…'
                    : 'Download update'}
              </span>
            </button>
          ) : null}
          </div>
          <div className="whoami">
            <span className="avatar" aria-hidden="true">
              {person ? profileInitials(person) : 'C'}
            </span>
            <span className="whoami-id">
              <strong title={person || undefined}>{person || 'This PC'}</strong>
              <small>Local</small>
            </span>
            <button
              type="button"
              className="gear-btn"
              aria-label="Settings"
              aria-haspopup="dialog"
              aria-expanded={settingsOpen !== null}
              onClick={() => {
                setSettingsOpen((current) => (current ? null : 'machine'))
              }}
            >
              <GearIcon className="gear-icon" />
            </button>
          </div>
        </div>
      </aside>
      <div className="stage">
      <main className="content">
        <div className="content-scroller">
        {due && view.name !== 'list' && !(view.name === 'live' && view.instanceKey === due.instanceKey) ? (
          <StartAsk
            event={due}
            now={now}
            onDismiss={() => dismiss(due.instanceKey)}
            onStart={() => beginFromCalendar(due, true)}
          />
        ) : null}
        <Suspense fallback={null}>
        {view.name === 'list' ? (
          <MeetingsScreen
            rows={rows}
            onOpen={openMeeting}
            onRemove={removeMeeting}
            onNew={() => setView({ name: 'live', fresh: true })}
            calendarOn={calendar.enabled}
            calendarError={calendar.error}
            calendarEmpty={
              calendar.source ? 'Nothing coming up in the next two weeks.' : meetingsCalendarEmpty(calendarDesktop, calendarSignIn)
            }
            upcoming={upcoming}
            due={due}
            now={now}
            onStartCalendar={(event) => beginFromCalendar(event, event.instanceKey === due?.instanceKey)}
            onDismissCalendar={dismiss}
            onOpenCalendar={() => setView({ name: 'calendar' })}
            saveToCloud={settings.saveToCloud}
            onSaveToCloud={settings.setSaveToCloud}
            onOpenCloudSettings={() => setSettingsOpen('cloud')}
          />
        ) : null}
        {view.name === 'live' ? (
          <LiveScreen
            key={view.fresh ? `start-${view.instanceKey ?? view.title ?? 'new'}` : (view.meetingId ?? 'idle')}
            title={view.title}
            meetingId={view.meetingId}
            autoStart={view.fresh}
            staggerCues={recording}
            speechId={settings.speechId}
            writerId={settings.writerId}
            coachId={settings.coachId}
            inputDevice={settings.input}
            onInputDeviceChange={settings.setInput}
            language={settings.language}
            showCues={settings.showCues}
            showMeetingIndicator={settings.showMeetingIndicator}
            overlayOpacity={settings.overlayOpacity}
            overlayPosition={settings.overlayPosition}
            cues={settings.cues}
            unlocked={license.unlocked}
            onUnlock={askForLicense}
            hasWriterKey={Boolean(settings.savedKeys[settings.writerId])}
            onBack={() => {
              void refreshDesk()
              setView({ name: 'list' })
            }}
            onFinished={(id) => {
              void refreshDesk().then(() => setView({ name: 'notes', id }))
              if (settings.saveToCloud) void uploadFinishedMeeting(id)
            }}
          />
        ) : null}
        {view.name === 'dictate' ? (
          <DictateScreen
            speechId={settings.speechId}
            chord={settings.shortcuts['dictate.global']}
            mode={settings.dictateMode}
          />
        ) : null}
        {view.name === 'notes' && notesMeeting ? (
          <NotesScreen
            key={notesMeeting.id}
            meeting={notesMeeting}
            notes={notesById[notesMeeting.id] ?? null}
            writerId={settings.writerId}
            hasWriterKey={Boolean(settings.savedKeys[settings.writerId])}
            unlocked={license.unlocked}
            onUnlock={askForLicense}
            folders={folders}
            folderId={folders.find((folder) => folder.meetingIds.includes(notesMeeting.id))?.id ?? ''}
            onFile={(folderId) => fileMeeting(notesMeeting.id, folderId)}
            onBack={() => setView({ name: 'list' })}
            onStart={() => setView({ name: 'live', fresh: true })}
            jumpNonce={noteJump && noteJump.meetingId === notesMeeting.id ? noteJump.nonce : 0}
            jumpLine={noteJump && noteJump.meetingId === notesMeeting.id ? noteJump.utteranceId : undefined}
            onSpeakerRenamed={() => void refreshDesk()}
          />
        ) : null}
        {view.name === 'calendar' ? <CalendarScreen onStart={(event) => beginFromCalendar(event, false)} /> : null}
        {view.name === 'shortcuts' ? (
          <ShortcutsScreen
            settings={settings}
            onHome={() => setView({ name: 'list' })}
            onNew={() => setView({ name: 'live', fresh: true })}
            onLive={openLive}
            onDictate={() => setView({ name: 'dictate' })}
            onSearch={() => {
              setSearchNonce((current) => current + 1)
              setView({ name: 'projects' })
            }}
            onCalendar={() => setView({ name: 'calendar' })}
            onProjects={() => setView({ name: 'projects' })}
            onConnect={() => setView({ name: 'connect' })}
            onSettings={(section) => setSettingsOpen(section)}
          />
        ) : null}
        {view.name === 'projects' ? (
          <ProjectsScreen
            rows={rows}
            folders={folders}
            onOpen={openMeeting}
            onAddFolder={addFolder}
            onNewMeeting={() => setView({ name: 'live', fresh: true })}
            searchNonce={searchNonce}
          />
        ) : null}
        {view.name === 'actions' ? (
          <ActionsScreen rows={rows} notesById={notesById} onOpen={openMeeting} />
        ) : null}
        {view.name === 'people' ? (
          <PeopleScreen rows={rows} folders={folders} notesById={notesById} onOpen={openMeeting} />
        ) : null}
        {view.name === 'automations' ? <AutomationsScreen /> : null}
        {view.name === 'imports' ? (
          <ImportsScreen
            speechId={settings.speechId}
            writerId={settings.writerId}
            hasWriterKey={Boolean(settings.savedKeys[settings.writerId])}
            language={settings.language}
            onImported={(id) => {
              void refreshDesk().then(() => setView({ name: 'notes', id }))
            }}
          />
        ) : null}
        {view.name === 'connect' ? <McpScreen /> : null}
        </Suspense>
        </div>
      </main>
      </div>
      <Suspense fallback={null}>
      {settingsOpen ? (
        <SettingsDialog
          section={settingsOpen}
          onSection={setSettingsOpen}
          onClose={() => setSettingsOpen(null)}
          settings={settings}
          name={profile.name}
          onName={(value) => saveProfile({ ...profile, name: value })}
          onRunSetup={runSetup}
          onRestore={restoreApp}
          license={license}
          onOpenHelp={() => {
            setSettingsOpen(null)
            setView({ name: 'shortcuts' })
          }}
        />
      ) : null}
      {licenseSheetOpen ? (
        <LicensePrompt
          soft
          refresh={async () => {
            const next = await license.refresh()
            if (next && (next.tier === 'unlock' || next.tier === 'trial')) setLicenseSheetOpen(false)
            return next
          }}
          onDismiss={() => setLicenseSheetOpen(false)}
        />
      ) : null}
      {setupOpen ? (
        <Onboarding
          profile={profile}
          replay={profile.onboarded}
          calendar={calendar}
          upcoming={upcoming}
          now={now}
          launchAtLogin={settings.launchAtLogin}
          onLaunchAtLogin={settings.setLaunchAtLogin}
          onSave={saveProfile}
          onFinish={finishSetup}
          onClose={() => setSetupOpen(false)}
        />
      ) : null}
      {!setupOpen ? (
        <FloatingAsk
          focus={askFocusFor(view)}
          rows={rows}
          folders={folders}
          upcoming={upcoming}
          writerId={settings.writerId}
          hasWriterKey={Boolean(settings.savedKeys[settings.writerId])}
          userName={person}
          hidden={settingsOpen !== null}
          demo={showAsk ? demoAsk : null}
          recording={recording}
          onOpenSettings={setSettingsOpen}
          onOpenMeeting={openFromAsk}
        />
      ) : null}
      </Suspense>
      <DictatePopup
        speechId={settings.speechId}
        open={dictateOpen}
        onOpenChange={setDictateOpen}
        chord={settings.shortcuts['dictate.global']}
        mode={settings.dictateMode}
      />
    </div>
  )
}

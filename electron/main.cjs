const { app, BrowserWindow, ipcMain, nativeImage, Notification, Tray, Menu, globalShortcut, clipboard, screen, shell, safeStorage, session, desktopCapturer } =
  require('electron')
const path = require('path')
const fs = require('fs')
const { execFile } = require('child_process')
const sidecar = require('./sidecar.cjs')
const { recordWebContents } = require('./frame-recorder.cjs')
const { createCalendarAccounts, loadClientIds } = require('./calendar-accounts.cjs')
const { createSiteAuth, supabaseConfig } = require('./site-auth.cjs')
const { readAutoJoinStatus, readBotPreferences, registerAutoJoin, saveBotPreference } = require('./calendar-auto-join.cjs')
const updates = require('./updates.cjs')
const license = require('./license.cjs')
const seat = require('./license-seat.cjs')
const trial = require('./license-trial.cjs')
const demoMode = require('./demo-mode.cjs')

const BUY_URL = 'https://annotated.click/buy'
const ACCOUNT_URL = 'https://annotated.click/account'

const devUrl = process.env.CRUNCHCALL_DEV_URL || 'http://127.0.0.1:5173/#app'
const iconPath = path.join(__dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png')
const trayIconPath = path.join(__dirname, process.platform === 'win32' ? 'icon-16.png' : 'icon.png')
const appIcon = nativeImage.createFromPath(iconPath)
const trayIcon = nativeImage.createFromPath(trayIconPath)

// Must match electron-builder.yml `appId`. Windows paints the taskbar from a
// Start Menu shortcut that carries this id — `electron .` is still electron.exe,
// so without that shortcut the taskbar keeps the Electron atom.
const APP_USER_MODEL_ID = 'click.annotated.desktop'

// The window chrome is drawn by the app itself: no OS title bar, just the
// native caption buttons floating on the same canvas colour as the sidebar.
const titleBarHeight = 40
const chromeThemes = {
  dark: { canvas: '#0c0c0e', symbol: '#a1a1aa' },
  light: { canvas: '#f0f0ec', symbol: '#5f5f5a' },
}

let win = null
let dictateWin = null
let tray = null
let watching = false
let quitting = false
let toldTray = false
let dictateArmed = false
let overlayWin = null
let overlaySession = null
let overlayExpanded = false
let overlayAnchor = 'center'
let loopbackArmed = false
let dictateMode = 'toggle'
let dictateAccelerator = process.platform === 'darwin' ? 'Control+Meta' : 'Control+Super'
let authenticity = license.describeAuthenticity({ packaged: app.isPackaged, signature: null })

const OVERLAY_WIDTH = 460
const OVERLAY_COLLAPSED_HEIGHT = 72
const OVERLAY_EXPANDED_HEIGHT = 380
const DICTATE_WIDTH = 280
const DICTATE_HEIGHT = 64

const demoOn = demoMode.demoRequested(process.argv, process.env)
const captureOut = demoMode.captureDirectory(process.argv)
const recordOut = demoMode.recordDirectory(process.argv)
const studio = Boolean(captureOut || recordOut)
if (demoOn) {
  const demoDir = demoMode.demoUserDataPath(app.getPath('appData'))
  app.setPath('userData', demoDir)
  // The engine reads this before LOCALAPPDATA\CrunchCall. Set it in this process
  // before the sidecar is spawned so a demo session cannot open the real notes.
  process.env.CRUNCHCALL_DATA_DIR = demoDir
}
if (studio) {
  app.commandLine.appendSwitch('force-device-scale-factor', '2')
}

app.setAppUserModelId(APP_USER_MODEL_ID)

function windowsLaunch() {
  if (app.isPackaged) {
    const cwd = path.dirname(process.execPath)
    return { cwd, args: '', command: `"${process.execPath}"` }
  }
  const cwd = app.getAppPath()
  const args = `"${cwd}"`
  return { cwd, args, command: `"${process.execPath}" ${args}` }
}

function removeStaleWindowsShortcuts(programs) {
  for (const name of ['Electron.lnk', 'CrunchCall.lnk']) {
    try {
      require('fs').unlinkSync(path.join(programs, name))
    } catch {
      // Already gone — Electron used to drop Electron.lnk when no AUMID was set.
    }
  }
}

function ensureWindowsTaskbarIcon() {
  if (process.platform !== 'win32') return
  const programs = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')
  removeStaleWindowsShortcuts(programs)
  // Packaged installs already ship annotated.exe with the embedded icon.
  if (app.isPackaged) return
  const { cwd, args } = windowsLaunch()
  const shortcutPath = path.join(programs, 'annotated.lnk')
  const details = {
    target: process.execPath,
    args,
    cwd,
    icon: iconPath,
    iconIndex: 0,
    appUserModelId: APP_USER_MODEL_ID,
    description: 'annotated',
  }
  try {
    // `create` no-ops when the .lnk already exists, so always replace.
    if (!shell.writeShortcutLink(shortcutPath, 'replace', details)) {
      shell.writeShortcutLink(shortcutPath, 'create', details)
    }
  } catch {
    // A missing shortcut only affects the taskbar glyph. Still open the app.
  }
}

function applyWindowsTaskbarIcon(window) {
  if (process.platform !== 'win32') return
  const { command } = windowsLaunch()
  window.setAppDetails({
    appId: APP_USER_MODEL_ID,
    appIconPath: iconPath,
    appIconIndex: 0,
    relaunchCommand: command,
    relaunchDisplayName: 'annotated',
  })
}

function notify(options) {
  if (!Notification.isSupported()) return null
  return new Notification({
    ...options,
    icon: appIcon.isEmpty() ? undefined : appIcon,
  })
}

function showMain() {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function trayTooltip() {
  return watching ? 'annotated is watching your calendar' : 'annotated'
}

let pendingTrayCommand = null
let flushBound = false
let tooltipTimer = null

function trayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Open annotated', click: showMain },
    { label: 'Open dashboard', click: () => openSection('dashboard') },
    { label: 'Start a meeting', click: () => openSection('meeting') },
    { label: dictateArmed ? 'Stop dictating' : 'Dictate', click: () => toggleDictateHotkey() },
    { type: 'separator' },
    { label: 'Calendar', click: () => openSection('calendar') },
    { label: 'Projects', click: () => openSection('projects') },
    { type: 'separator' },
    { label: 'Settings', click: () => openSection('settings') },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        quitting = true
        app.quit()
      },
    },
  ])
}

function rebuildTrayMenu() {
  if (!tray) return
  tray.setContextMenu(trayMenu())
}

function ensureTray() {
  if (tray) {
    tray.setToolTip(trayTooltip())
    return
  }
  const icon = trayIcon.isEmpty() ? appIcon : trayIcon
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon)
  tray.setToolTip(trayTooltip())
  rebuildTrayMenu()
  tray.on('click', showMain)
}

function openSection(command) {
  showMain()
  deliverCommand(command)
}

function deliverCommand(command) {
  pendingTrayCommand = command
  flushCommand()
}

function flushCommand() {
  const target = win
  if (!target || target.isDestroyed() || !pendingTrayCommand) return
  if (target.webContents.isLoading()) {
    if (flushBound) return
    flushBound = true
    target.webContents.once('did-finish-load', () => {
      flushBound = false
      flushCommand()
    })
    return
  }
  const next = pendingTrayCommand
  pendingTrayCommand = null
  target.webContents.send('app:command', next)
}

function loadSurface(target, hash) {
  const surface = String(hash).split('?')[0]
  const query = {}
  if (demoOn) query.demo = '1'
  if (recordOut) query.record = '1'
  if (!app.isPackaged && !studio) {
    try {
      const url = new URL(devUrl)
      if (demoOn) url.searchParams.set('demo', '1')
      if (recordOut) url.searchParams.set('record', '1')
      url.hash = surface
      target.loadURL(url.toString())
      return
    } catch {
      const params = new URLSearchParams(query).toString()
      target.loadURL(`http://127.0.0.1:5173/${params ? `?${params}` : ''}#${surface}`)
      return
    }
  }
  target.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), {
    hash: surface,
    query,
  })
}

function releaseLink(value) {
  let parsed
  try {
    parsed = new URL(String(value || ''))
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com') return null
  if (!parsed.pathname.startsWith('/keithsimkin/crunchcall')) return null
  return parsed.toString()
}

function announce(payload) {
  const title = payload && typeof payload.title === 'string' ? payload.title.slice(0, 120).trim() : ''
  if (!title) return
  const body = payload && typeof payload.body === 'string' ? payload.body.slice(0, 180).trim() : ''
  const url = payload && payload.url ? releaseLink(payload.url) : null
  if (tray) {
    tray.setToolTip(`${title}${body ? `. ${body}` : ''}`.slice(0, 120))
    clearTimeout(tooltipTimer)
    tooltipTimer = setTimeout(() => {
      if (tray) tray.setToolTip(trayTooltip())
    }, 5000)
  }
  if (payload && payload.focus) showMain()
  const note = notify({ title, body: body || title })
  if (!note) return
  if (url) note.on('click', () => shell.openExternal(url))
  note.show()
}

function anchorPoint(display, width, height, position) {
  const pad = 24
  const kind = position === 'top-right' || position === 'top-left' || position === 'bottom-center' ? position : 'center'
  if (kind === 'top-left') return { x: display.x + pad, y: display.y + pad }
  if (kind === 'top-right') return { x: display.x + display.width - width - pad, y: display.y + pad }
  if (kind === 'bottom-center') {
    return {
      x: display.x + Math.round((display.width - width) / 2),
      y: display.y + display.height - height - pad,
    }
  }
  return {
    x: display.x + Math.round((display.width - width) / 2),
    y: display.y + Math.round((display.height - height) / 2),
  }
}

function ensureDictateBar() {
  if (dictateWin && !dictateWin.isDestroyed()) return dictateWin
  const display = screen.getPrimaryDisplay().workArea
  const width = DICTATE_WIDTH
  const height = DICTATE_HEIGHT
  const spot = anchorPoint(display, width, height, 'center')
  dictateWin = new BrowserWindow({
    width,
    height,
    x: spot.x,
    y: spot.y,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  })
  dictateWin.setAlwaysOnTop(true, 'screen-saver')
  dictateWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  loadSurface(dictateWin, 'dictate-bar')
  dictateWin.on('closed', () => {
    dictateWin = null
    dictateArmed = false
    rebuildTrayMenu()
  })
  return dictateWin
}

function showDictateBar() {
  const bar = ensureDictateBar()
  const display = screen.getPrimaryDisplay().workArea
  const spot = anchorPoint(display, DICTATE_WIDTH, DICTATE_HEIGHT, 'center')
  bar.setBounds({ x: spot.x, y: spot.y, width: DICTATE_WIDTH, height: DICTATE_HEIGHT }, false)
  if (bar.isMinimized()) bar.restore()
  bar.showInactive()
  bar.moveTop()
}

function hideDictateBar() {
  dictateArmed = false
  rebuildTrayMenu()
  if (!dictateWin || dictateWin.isDestroyed()) return
  dictateWin.hide()
}

function toggleDictateHotkey() {
  const bar = ensureDictateBar()
  if (!dictateArmed) {
    dictateArmed = true
    showDictateBar()
    try {
      bar.focus()
    } catch {
      /* focus optional for hold release */
    }
    rebuildTrayMenu()
    bar.webContents.send('dictate:hotkey', 'start')
    return
  }
  if (dictateMode === 'hold') {
    // Hold mode finishes from the bar on keyup; a second press still stops.
  }
  dictateArmed = false
  bar.webContents.send('dictate:hotkey', 'stop')
  rebuildTrayMenu()
}

function acceleratorFromChord(chord) {
  if (!chord || typeof chord !== 'object') return null
  const parts = []
  if (chord.ctrl) parts.push('Control')
  if (chord.alt) parts.push('Alt')
  if (chord.shift) parts.push('Shift')
  if (chord.meta) parts.push(process.platform === 'darwin' ? 'Meta' : 'Super')
  const key = typeof chord.key === 'string' ? chord.key.trim().toLowerCase() : ''
  if (key) {
    const map = {
      ',': ',',
      '.': '.',
      '/': '/',
      ';': ';',
      "'": "'",
      '[': '[',
      ']': ']',
      '\\': '\\',
      '`': '`',
      '-': '-',
      '=': '=',
      space: 'Space',
      esc: 'Escape',
      enter: 'Enter',
      tab: 'Tab',
      backspace: 'Backspace',
      delete: 'Delete',
      up: 'Up',
      down: 'Down',
      left: 'Left',
      right: 'Right',
    }
    parts.push(map[key] || (key.length === 1 ? key.toUpperCase() : key))
  }
  return parts.length ? parts.join('+') : null
}

function registerDictateShortcut(chord, mode) {
  if (mode === 'hold' || mode === 'toggle') dictateMode = mode
  const next = acceleratorFromChord(chord) || (process.platform === 'darwin' ? 'Control+Meta' : 'Control+Super')
  try {
    globalShortcut.unregisterAll()
  } catch {
    /* ignore */
  }
  const tryRegister = (accelerator) => {
    try {
      return globalShortcut.register(accelerator, () => toggleDictateHotkey())
    } catch {
      return false
    }
  }
  let ok = tryRegister(next)
  let used = next
  if (!ok) {
    used = 'CommandOrControl+Alt+Space'
    ok = tryRegister(used)
  }
  dictateAccelerator = ok ? used : ''
  return { ok, accelerator: dictateAccelerator, mode: dictateMode }
}

function pasteText(text) {
  const value = String(text || '')
  if (!value) return Promise.resolve()
  clipboard.writeText(value)
  return new Promise((resolve) => {
    // Give the focused app a beat, then paste. Hide our bar first so focus returns.
    hideDictateBar()
    setTimeout(() => {
      if (process.platform === 'darwin') {
        execFile('osascript', ['-e', 'tell application "System Events" to keystroke "v" using command down'], () =>
          resolve(),
        )
        return
      }
      if (process.platform === 'win32') {
        execFile(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            "Start-Sleep -Milliseconds 120; (New-Object -ComObject WScript.Shell).SendKeys('^v')",
          ],
          () => resolve(),
        )
        return
      }
      execFile('xdotool', ['key', 'ctrl+v'], () => resolve())
    }, 80)
  })
}

function overlayHeight() {
  return overlayExpanded ? OVERLAY_EXPANDED_HEIGHT : OVERLAY_COLLAPSED_HEIGHT
}

function placeOverlay(target, forceAnchor = false) {
  const display = screen.getPrimaryDisplay().workArea
  const width = OVERLAY_WIDTH
  const height = overlayHeight()
  const spot = anchorPoint(display, width, height, overlayAnchor)
  if (forceAnchor) {
    target.setBounds({ x: spot.x, y: spot.y, width, height }, false)
    return
  }
  // Keep the user's drag when only the height changes (expand/collapse).
  const bounds = target.getBounds()
  const x = Number.isFinite(bounds.x)
    ? Math.min(Math.max(display.x, bounds.x), display.x + display.width - width)
    : spot.x
  const y = Number.isFinite(bounds.y)
    ? Math.min(Math.max(display.y, bounds.y), display.y + display.height - height)
    : spot.y
  target.setBounds({ x, y, width, height }, false)
}

function pushOverlaySession() {
  if (!overlayWin || overlayWin.isDestroyed()) return
  overlayWin.webContents.send('overlay:session', overlaySession)
}

function showOverlayWindow(forceAnchor = false) {
  const bar = ensureOverlay()
  if (!studio) bar.setContentProtection(true)
  placeOverlay(bar, forceAnchor || !bar.isVisible())
  pushOverlaySession()
  if (bar.isMinimized()) bar.restore()
  bar.showInactive()
  bar.moveTop()
  return bar
}

function hideOverlayWindow() {
  overlaySession = null
  overlayExpanded = false
  if (!overlayWin || overlayWin.isDestroyed()) return
  overlayWin.hide()
}

function ensureOverlay() {
  if (overlayWin && !overlayWin.isDestroyed()) return overlayWin
  const display = screen.getPrimaryDisplay().workArea
  const width = OVERLAY_WIDTH
  const height = overlayHeight()
  const spot = anchorPoint(display, width, height, overlayAnchor)
  overlayWin = new BrowserWindow({
    width,
    height,
    x: spot.x,
    y: spot.y,
    frame: false,
    transparent: !studio,
    resizable: false,
    movable: true,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    backgroundColor: studio ? '#f3f3ef' : '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  })
  overlayWin.setAlwaysOnTop(true, 'screen-saver')
  if (!studio) overlayWin.setContentProtection(true)
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  loadSurface(overlayWin, 'overlay')
  overlayWin.webContents.on('did-finish-load', () => {
    pushOverlaySession()
  })
  overlayWin.on('closed', () => {
    overlayWin = null
    overlaySession = null
    overlayExpanded = false
  })
  return overlayWin
}

function openInBrowser(value) {
  let parsed
  try {
    parsed = new URL(String(value))
  } catch {
    return
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return
  void shell.openExternal(parsed.toString())
}

function createWindow() {
  const isMac = process.platform === 'darwin'
  const chrome = chromeThemes.dark
  win = new BrowserWindow({
    width: studio ? 1440 : 1280,
    height: studio ? 900 : 840,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: chrome.canvas,
    title: 'annotated',
    icon: appIcon.isEmpty() ? undefined : appIcon,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac
      ? {}
      : { titleBarOverlay: { color: chrome.canvas, symbolColor: chrome.symbol, height: titleBarHeight } }),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      additionalArguments: demoOn ? ['--annotated-demo-isolated'] : [],
    },
  })

  applyWindowsTaskbarIcon(win)
  // Links (calendar setup pages, release notes) go to the PC's default browser,
  // never to a window inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openInBrowser(url)
    return { action: 'deny' }
  })
  win.once('ready-to-show', () => {
    if (!appIcon.isEmpty()) win.setIcon(appIcon)
    win.show()
  })
  win.on('close', (event) => {
    // Keep the process alive in the tray. Quit only from the tray menu.
    if (quitting) return
    event.preventDefault()
    win.hide()
    ensureTray()
    if (toldTray || !Notification.isSupported()) return
    toldTray = true
    notify({
      title: 'annotated is still running',
      body: watching
        ? 'You will get a prompt when a meeting starts. Quit from the tray icon to stop.'
        : 'Quit from the tray icon when you are done. Hold Ctrl+Win to dictate anywhere.',
    })?.show()
  })
  loadSurface(win, 'app')
}

function readableError(error) {
  if (error && error.name === 'AbortError') return 'The calendar took too long to answer.'
  return "Couldn't reach that calendar."
}

let calendarAccounts = null
let siteAuth = null

function siteAccount() {
  if (siteAuth) return siteAuth
  siteAuth = createSiteAuth({
    file: path.join(app.getPath('userData'), 'site-auth.json'),
    encrypt: (text) => {
      if (!safeStorage.isEncryptionAvailable()) return null
      return safeStorage.encryptString(text).toString('base64')
    },
    decrypt: (encoded) => safeStorage.decryptString(Buffer.from(encoded, 'base64')),
    env: process.env,
  })
  return siteAuth
}

function accounts() {
  if (calendarAccounts) return calendarAccounts
  calendarAccounts = createCalendarAccounts({
    file: path.join(app.getPath('userData'), 'calendar-accounts.json'),
    encrypt: (text) => {
      if (!safeStorage.isEncryptionAvailable()) return null
      return safeStorage.encryptString(text).toString('base64')
    },
    decrypt: (encoded) => safeStorage.decryptString(Buffer.from(encoded, 'base64')),
    openExternal: (url) => shell.openExternal(url),
    clientIds: loadClientIds(),
  })
  return calendarAccounts
}

function asProvider(value) {
  return value === 'google' || value === 'microsoft' ? value : null
}

function asCalendars(value) {
  if (!Array.isArray(value)) return []
  const chosen = []
  for (const item of value) {
    if (!item || typeof item.id !== 'string' || typeof item.name !== 'string') continue
    const id = item.id.trim()
    const name = item.name.replace(/\s+/g, ' ').trim()
    if (!id || id.length > 1024 || !name || name.length > 200) continue
    chosen.push({ id, name })
    if (chosen.length >= 20) break
  }
  return chosen
}

function asRange(value) {
  if (!value || typeof value.start !== 'number' || typeof value.end !== 'number') return null
  if (!Number.isFinite(value.start) || !Number.isFinite(value.end)) return null
  const span = value.end - value.start
  if (span <= 0 || span > 40 * 24 * 60 * 60 * 1000) return null
  return { start: value.start, end: value.end }
}

ipcMain.handle('site-auth:status', () => siteAccount().status())

ipcMain.handle('site-auth:sign-in', (_event, email) => siteAccount().signIn(String(email || '')))

ipcMain.handle('site-auth:cancel', () => {
  siteAccount().cancelSignIn()
})

ipcMain.handle('site-auth:sign-out', () => siteAccount().signOut())

ipcMain.handle('site-auth:token', () => siteAccount().accessToken())

ipcMain.handle('calendar:sign-in', () => accounts().status())

ipcMain.handle('calendar:connect', (_event, provider) => {
  const name = asProvider(provider)
  if (!name) return { ok: false, error: 'Choose Google or Outlook.' }
  return accounts().connect(name)
})

ipcMain.handle('calendar:choices', (_event, provider) => {
  const name = asProvider(provider)
  if (!name) return { ok: false, error: 'Choose Google or Outlook.' }
  return accounts().list(name)
})

ipcMain.handle('calendar:sync-account', (_event, provider, calendars, range) => {
  const name = asProvider(provider)
  if (!name) return { ok: false, error: 'Choose Google or Outlook.' }
  const chosen = asCalendars(calendars)
  const window = asRange(range)
  if (chosen.length === 0) return { ok: false, error: 'Choose at least one calendar.' }
  if (!window) return { ok: false, error: "Couldn't read that calendar window." }
  return accounts().sync(name, chosen, window)
})

ipcMain.handle('calendar:disconnect', (_event, provider) => {
  const name = asProvider(provider)
  if (!name) return
  accounts().disconnect(name)
})

ipcMain.handle('calendar:cancel-sign-in', () => {
  accounts().cancel()
})

function autoJoinSession() {
  const config = supabaseConfig(process.env)
  return { config }
}

ipcMain.handle('calendar:auto-join-enable', async () => {
  const cred = accounts().googleCredential()
  if (!cred) return { ok: false, error: 'Connect Google Calendar first.' }
  const { config } = autoJoinSession()
  const token = await siteAccount().accessToken()
  if (!token.ok) return { ok: false, error: 'Sign in to your annotated account first.' }
  return registerAutoJoin({
    env: process.env,
    supabaseUrl: config.url,
    anonKey: config.anonKey,
    accessToken: token.access_token,
    refreshToken: cred.refresh,
    accountEmail: cred.account,
  })
})

ipcMain.handle('calendar:auto-join-status', async () => {
  const { config } = autoJoinSession()
  const token = await siteAccount().accessToken()
  if (!token.ok) return { ok: true, connected: false, accountEmail: null, connectionId: null }
  return readAutoJoinStatus({
    env: process.env,
    supabaseUrl: config.url,
    anonKey: config.anonKey,
    accessToken: token.access_token,
  })
})

ipcMain.handle('calendar:auto-join-preferences', async () => {
  const { config } = autoJoinSession()
  const token = await siteAccount().accessToken()
  if (!token.ok) return { ok: true, preferences: {} }
  return readBotPreferences({
    env: process.env,
    supabaseUrl: config.url,
    anonKey: config.anonKey,
    accessToken: token.access_token,
  })
})

ipcMain.handle('calendar:auto-join-preference', async (_event, eventId, preference) => {
  const { config } = autoJoinSession()
  const token = await siteAccount().accessToken()
  if (!token.ok) return { ok: false, error: 'Sign in to your annotated account first.' }
  return saveBotPreference({
    env: process.env,
    supabaseUrl: config.url,
    anonKey: config.anonKey,
    accessToken: token.access_token,
    eventId: String(eventId || ''),
    preference: String(preference || ''),
  })
})

ipcMain.handle('calendar:fetch', async (_event, url) => {
  let parsed
  try {
    parsed = new URL(String(url))
  } catch {
    return { ok: false, error: 'That link is not a valid address.' }
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Use an https calendar link.' }
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  try {
    const response = await fetch(parsed, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { Accept: 'text/calendar, text/plain, */*', 'User-Agent': 'annotated' },
    })
    if (!response.ok) return { ok: false, error: `The calendar site returned ${response.status}.` }
    const text = await response.text()
    if (text.length > 5_000_000) return { ok: false, error: 'That calendar is too large to sync.' }
    return { ok: true, text }
  } catch (error) {
    return { ok: false, error: readableError(error) }
  } finally {
    clearTimeout(timer)
  }
})

ipcMain.handle('calendar:notify', (_event, payload) => {
  if (!payload || typeof payload.instanceKey !== 'string' || typeof payload.title !== 'string') return
  const note = notify({
    title: payload.title.slice(0, 120) || 'Meeting starting',
    body: typeof payload.body === 'string' ? payload.body.slice(0, 180) : 'Turn annotated on for this meeting?',
  })
  if (!note) return
  note.on('click', () => showMain())
  note.show()
})

ipcMain.handle('calendar:watching', (_event, on) => {
  watching = Boolean(on)
  if (tray) tray.setToolTip(trayTooltip())
})

ipcMain.handle('window:chrome', (event, theme) => {
  const target = BrowserWindow.fromWebContents(event.sender)
  if (!target || target.isDestroyed()) return
  const chrome = theme === 'light' ? chromeThemes.light : chromeThemes.dark
  target.setBackgroundColor(chrome.canvas)
  if (process.platform === 'darwin') return
  try {
    target.setTitleBarOverlay({ color: chrome.canvas, symbolColor: chrome.symbol, height: titleBarHeight })
  } catch {
    /* the window was created without a title bar overlay */
  }
})

ipcMain.handle('engine:call', async (_event, method, params) =>
  sidecar.call(String(method || ''), params && typeof params === 'object' ? params : {}),
)

ipcMain.handle('dictate:paste', async (_event, text) => {
  await pasteText(text)
})

ipcMain.handle('dictate:hide', () => {
  hideDictateBar()
})

ipcMain.handle('shortcuts:dictate', (event, payload) => {
  if (!fromMain(event) && !fromDictate(event)) return { ok: false }
  const chord = payload && typeof payload === 'object' ? payload.chord : null
  const mode = payload && typeof payload === 'object' ? payload.mode : 'toggle'
  return { ok: true, ...registerDictateShortcut(chord, mode) }
})

ipcMain.handle('app:update-settled', () => {})

ipcMain.handle('update:status', () => updates.updateStatus())

ipcMain.handle('update:install', () => updates.installUpdate())

ipcMain.handle('app:announce', (event, payload) => {
  if (!win || event.sender !== win.webContents) return
  announce(payload)
})

// Fixed destinations only — renderer cannot ask the shell to open an arbitrary address.
const CALENDAR_HELP_URLS = {
  google: 'https://calendar.google.com/calendar/u/0/r/settings/calendar',
  outlook: 'https://outlook.live.com/calendar/0/options/calendar/SharedCalendars',
  apple: 'https://support.apple.com/guide/calendar/share-a-calendar-icl1031/mac',
}

function isAllowedExternal(url) {
  let parsed
  try {
    parsed = new URL(String(url))
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (parsed.hostname === 'github.com' && parsed.pathname.startsWith('/keithsimkin/crunchcall')) {
    return parsed.toString()
  }
  for (const allowed of Object.values(CALENDAR_HELP_URLS)) {
    if (parsed.toString() === allowed) return allowed
  }
  return null
}

ipcMain.handle('shell:open', async (event, url) => {
  if (!fromMain(event)) return
  const allowed = isAllowedExternal(url)
  if (allowed) await shell.openExternal(allowed)
})

ipcMain.handle('calendar:help', async (event, provider) => {
  if (!fromMain(event)) return
  const url = CALENDAR_HELP_URLS[String(provider || '')]
  if (url) await shell.openExternal(url)
})

ipcMain.handle('audio:arm-loopback', () => {
  loopbackArmed = true
})

function fromMain(event) {
  return Boolean(win && event.sender === win.webContents)
}

function fromOverlay(event) {
  return Boolean(overlayWin && event.sender === overlayWin.webContents)
}

function fromDictate(event) {
  return Boolean(dictateWin && event.sender === dictateWin.webContents)
}

function licenseDir() {
  return app.getPath('userData')
}

function resolvedTrialView(dir, trialView) {
  if (trialView) return trialView
  const local = trial.readLocal(dir)
  if (!local) return { applicable: false, active: false, startedAt: 0, endsAt: 0, daysLeft: 0 }
  return trial.viewTrial(local.startedAt, Math.floor(Date.now() / 1000))
}

function currentLicenseStatus(trialView) {
  // Demo profile is always Unlock and must not touch seats or the device trial.
  if (demoOn) return demoMode.demoLicenseStatus()
  const dir = licenseDir()
  const stored = license.readStored(dir, license.bundledPublicKey())
  const base = license.publicStatus(stored, authenticity)
  let seated = base
  if (seat.seatRequired(base.order)) {
    const now = Math.floor(Date.now() / 1000)
    const deviceId = seat.currentDeviceId(dir)
    const view = seat.viewSeat(dir, base.order, deviceId, now)
    if (view.applicable && stored.ok && (view.stale || !view.ok) && view.seat !== 'blocked') {
      const token = seat.readToken(dir)
      if (token) {
        seat.scheduleRecheck({
          dir,
          token,
          order: stored.order,
          deviceId,
          deviceLabel: seat.deviceLabel(),
          now,
        })
      }
    }
    seated = seat.decorateStatus(base, view)
  } else {
    seated = seat.decorateStatus(base, { applicable: false, ok: true })
  }
  return trial.decorateStatus(seated, resolvedTrialView(dir, trialView))
}

async function answeredLicenseStatus() {
  if (demoOn) return demoMode.demoLicenseStatus()
  const dir = licenseDir()
  const now = Math.floor(Date.now() / 1000)
  const deviceId = seat.currentDeviceId(dir)
  const stored = license.readStored(dir, license.bundledPublicKey())
  if (stored.ok && seat.seatRequired(stored.order)) {
    const token = seat.readToken(dir)
    if (token && deviceId) {
      await seat.recheckIfDue({
        dir,
        token,
        order: stored.order,
        deviceId,
        deviceLabel: seat.deviceLabel(),
        now,
      })
    }
  }
  const trialView = await trial.ensureTrial({ dir, deviceId, now })
  return currentLicenseStatus(trialView)
}

async function refreshAuthenticity() {
  if (!app.isPackaged || process.platform !== 'win32') {
    authenticity = license.describeAuthenticity({ packaged: app.isPackaged, signature: null })
    return
  }
  try {
    const signature = await license.readAuthenticode(process.execPath)
    authenticity = license.describeAuthenticity({ packaged: true, signature })
  } catch {
    authenticity = license.describeAuthenticity({ packaged: true, signature: null })
  }
}

ipcMain.handle('license:status', () => answeredLicenseStatus())

ipcMain.handle('license:activate', async (event, token) => {
  if (!fromMain(event)) return { ok: false, message: 'Open the main window to add a license.' }
  const dir = licenseDir()
  const text = String(token || '').trim() || seat.readToken(dir)
  const verified = license.verifyLicense(text, license.bundledPublicKey())
  if (!verified.ok) return { ok: false, message: license.explainReason(verified.reason) }
  const previous = license.readStored(dir, license.bundledPublicKey())
  if (previous.ok && seat.seatRequired(previous.order) && previous.order !== verified.order) {
    const previousToken = seat.readToken(dir)
    if (previousToken) {
      await seat.releaseSeat({
        dir,
        token: previousToken,
        deviceId: seat.currentDeviceId(dir),
        now: Math.floor(Date.now() / 1000),
      })
    }
  }
  const deviceId = seat.currentDeviceId(dir)
  if (deviceId) {
    const claimed = await seat.claimSeat({
      dir,
      token: text,
      order: verified.order,
      deviceId,
      deviceLabel: seat.deviceLabel(),
      now: Math.floor(Date.now() / 1000),
    })
    const mustSeat = seat.seatRequired(verified.order) || claimed.reason === 'limit_reached'
    if (!claimed.ok && mustSeat) return { ok: false, message: claimed.message }
  } else if (seat.seatRequired(verified.order)) {
    return { ok: false, message: 'Could not identify this PC.' }
  }
  const saved = license.writeStored(dir, text, license.bundledPublicKey())
  if (!saved.ok) return { ok: false, message: license.explainReason(saved.reason) }
  return { ok: true, status: currentLicenseStatus() }
})

ipcMain.handle('license:deactivate', async (event) => {
  if (!fromMain(event)) return { ok: false, message: 'Open the main window to change the license.' }
  const dir = licenseDir()
  const stored = license.readStored(dir, license.bundledPublicKey())
  if (!stored.ok || !seat.seatRequired(stored.order)) {
    return { ok: false, message: 'This license is not an AppSumo code.' }
  }
  const token = seat.readToken(dir)
  const deviceId = seat.currentDeviceId(dir)
  const released = await seat.releaseSeat({
    dir,
    token,
    deviceId,
    now: Math.floor(Date.now() / 1000),
  })
  if (!released.ok) return { ok: false, message: released.message }
  license.clearStored(dir)
  if (overlaySession) {
    overlaySession = { ...overlaySession, cue: null }
    pushOverlaySession()
  }
  return { ok: true, status: currentLicenseStatus() }
})

ipcMain.handle('license:clear', async (event) => {
  if (!fromMain(event)) return currentLicenseStatus()
  const dir = licenseDir()
  const stored = license.readStored(dir, license.bundledPublicKey())
  if (stored.ok && seat.seatRequired(stored.order)) {
    const now = Math.floor(Date.now() / 1000)
    const deviceId = seat.currentDeviceId(dir)
    if (seat.viewSeat(dir, stored.order, deviceId, now).ok) {
      const released = await seat.releaseSeat({ dir, token: seat.readToken(dir), deviceId, now })
      if (!released.ok) return currentLicenseStatus()
    }
  }
  license.clearStored(dir)
  seat.clearCache(dir)
  // Drop coaching cue on the nub; keep the live indicator if a session is open.
  if (overlaySession) {
    overlaySession = { ...overlaySession, cue: null }
    pushOverlaySession()
  }
  return currentLicenseStatus()
})

ipcMain.handle('license:buy', async (event) => {
  if (!fromMain(event)) return
  await shell.openExternal(BUY_URL)
})

ipcMain.handle('license:account', async (event) => {
  if (!fromMain(event)) return
  await shell.openExternal(ACCOUNT_URL)
})

function normalizeOverlayCue(cue) {
  if (!cue || typeof cue !== 'object') return null
  const message = typeof cue.message === 'string' ? cue.message.trim() : ''
  if (!message) return null
  return {
    label: typeof cue.label === 'string' && cue.label.trim() ? cue.label.trim() : 'Live cue',
    message,
  }
}

function normalizeOverlayLines(lines) {
  if (!Array.isArray(lines)) return []
  return lines
    .slice(-3)
    .map((line, index) => {
      if (!line || typeof line !== 'object') return null
      const text = typeof line.text === 'string' ? line.text.trim() : ''
      if (!text) return null
      return {
        id: typeof line.id === 'string' && line.id ? line.id : `line-${index}`,
        speaker: typeof line.speaker === 'string' && line.speaker.trim() ? line.speaker.trim() : 'Speaker',
        text,
      }
    })
    .filter(Boolean)
}

function normalizeOverlayOpacity(value) {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return 0.94
  return Math.min(1, Math.max(0.35, Math.round(n * 100) / 100))
}

function normalizeOverlayPosition(value) {
  if (value === 'top-right' || value === 'top-left' || value === 'bottom-center' || value === 'center') return value
  return 'center'
}

function normalizeOverlaySession(payload) {
  if (!payload || typeof payload !== 'object') return null
  const title = typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim() : 'Live meeting'
  const meetingId = typeof payload.meetingId === 'string' ? payload.meetingId : ''
  return {
    meetingId,
    title,
    elapsed: typeof payload.elapsed === 'string' && payload.elapsed ? payload.elapsed : '0:00',
    listening: Boolean(payload.listening),
    opacity: normalizeOverlayOpacity(payload.opacity),
    position: normalizeOverlayPosition(payload.position),
    cue: normalizeOverlayCue(payload.cue),
    lines: normalizeOverlayLines(payload.lines),
  }
}

ipcMain.handle('overlay:session', (event, payload) => {
  if (!fromMain(event)) return { ok: false }
  const next = normalizeOverlaySession(payload)
  if (!next) {
    hideOverlayWindow()
    return { ok: true, active: false }
  }
  // Coaching cue body stays Unlock/trial-gated; the nub itself stays free.
  if (!trial.isUnlocked(currentLicenseStatus())) next.cue = null
  const positionChanged = next.position !== overlayAnchor
  overlayAnchor = next.position
  overlaySession = next
  showOverlayWindow(positionChanged)
  return { ok: true, active: true }
})

ipcMain.handle('overlay:set', (event, cue) => {
  if (!fromMain(event)) return { ok: false }
  const unlocked = trial.isUnlocked(currentLicenseStatus())
  const nextCue = unlocked ? normalizeOverlayCue(cue) : null
  if (!overlaySession) {
    if (!nextCue) return { ok: false, locked: !unlocked }
    // Legacy path: a cue alone still opens a minimal session.
    overlaySession = {
      meetingId: '',
      title: 'Live meeting',
      elapsed: '0:00',
      listening: true,
      opacity: 0.94,
      position: overlayAnchor,
      cue: nextCue,
      lines: [],
    }
    showOverlayWindow()
    return { ok: true }
  }
  overlaySession = { ...overlaySession, cue: nextCue }
  pushOverlaySession()
  return { ok: true, locked: !unlocked && Boolean(cue) }
})

ipcMain.handle('overlay:expand', (event, expanded) => {
  if (!fromOverlay(event) && !fromMain(event)) return { ok: false }
  overlayExpanded = Boolean(expanded)
  if (!overlayWin || overlayWin.isDestroyed()) return { ok: false }
  placeOverlay(overlayWin)
  overlayWin.webContents.send('overlay:expanded', overlayExpanded)
  return { ok: true, expanded: overlayExpanded }
})

ipcMain.handle('overlay:action', (event, action) => {
  if (!fromOverlay(event) && !fromMain(event)) return { ok: false }
  const kind = String(action || '')
  if (kind === 'open') {
    showMain()
    if (win && !win.isDestroyed()) win.webContents.send('overlay:action', 'open')
    return { ok: true }
  }
  if (kind === 'dismiss') {
    hideOverlayWindow()
    if (win && !win.isDestroyed()) win.webContents.send('overlay:action', 'dismiss')
    return { ok: true }
  }
  if (kind === 'end' || kind === 'pause' || kind === 'resume') {
    if (win && !win.isDestroyed()) win.webContents.send('overlay:action', kind)
    if (kind === 'end') hideOverlayWindow()
    return { ok: true }
  }
  return { ok: false }
})

ipcMain.handle('app:login-get', () => Boolean(app.getLoginItemSettings().openAtLogin))

ipcMain.handle('app:login-set', (_event, on) => {
  app.setLoginItemSettings({ openAtLogin: Boolean(on) })
})

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function runCapture(dir) {
  fs.mkdirSync(dir, { recursive: true })
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) console.error(`renderer: ${message}`)
  })
  win.webContents.on('did-fail-load', (_event, code, desc, url) => {
    console.error(`fail-load ${code} ${desc} ${url}`)
  })
  const start = Date.now()
  let ready = false
  while (Date.now() - start < 20000) {
    ready = Boolean(await win.webContents.executeJavaScript('typeof window.__annotatedCapture === "function"'))
    if (ready) break
    await delay(200)
  }
  if (!ready) {
    const where = await win.webContents.executeJavaScript(
      'JSON.stringify({ href: location.href, hash: location.hash, text: (document.body && document.body.innerText || "").slice(0, 400) })',
    ).catch((error) => String(error))
    throw new Error(`Demo capture did not start. ${where}`)
  }
  win.setContentSize(1440, 900)
  for (const name of demoMode.CAPTURE_SCREENS) {
    const ok = await win.webContents.executeJavaScript(`window.__annotatedCapture(${JSON.stringify(name)})`)
    if (!ok) throw new Error(`capture ${name} timed out before the screen finished painting`)
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.hide()
    const image = await win.webContents.capturePage()
    fs.writeFileSync(path.join(dir, `${name}.png`), image.toPNG())
  }
  overlayExpanded = true
  overlayAnchor = 'center'
  overlaySession = demoMode.demoOverlaySession()
  const overlay = showOverlayWindow(true)
  await new Promise((resolve) => {
    if (overlay.webContents.isLoading()) overlay.webContents.once('did-finish-load', () => setTimeout(resolve, 500))
    else setTimeout(resolve, 500)
  })
  placeOverlay(overlay, true)
  const overlayImage = await overlay.webContents.capturePage()
  fs.writeFileSync(path.join(dir, 'overlay.png'), overlayImage.toPNG())
  console.log(`captured ${demoMode.CAPTURE_SCREENS.length + 1} screens in ${dir}`)
  quitting = true
  app.exit(0)
}

async function runRecord(dir) {
  fs.mkdirSync(dir, { recursive: true })
  const chapters = []
  let started = 0
  ipcMain.on('tour:chapter', (_event, title) => {
    if (!started) return
    chapters.push({ t: demoMode.chapterStamp(started, Date.now()), title: String(title || '') })
  })
  ipcMain.handle('tour:overlay', async () => {
    if (!overlaySession) {
      overlayExpanded = true
      overlaySession = demoMode.demoOverlaySession()
    }
    overlayExpanded = true
    const overlay = showOverlayWindow(true)
    await delay(500)
    const clip = await recordWebContents(overlay.webContents, path.join(dir, 'overlay.webm'))
    await delay(7000)
    await clip.stop()
    fs.writeFileSync(
      path.join(dir, 'overlay.json'),
      `${JSON.stringify([{ t: 0, title: 'The meeting overlay' }], null, 2)}\n`,
    )
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.hide()
  })
  win.webContents.on('console-message', (event) => {
    const message = event && typeof event === 'object' && 'message' in event ? event.message : ''
    if (message) console.error(`renderer: ${message}`)
  })
  const start = Date.now()
  let ready = false
  while (Date.now() - start < 20000) {
    ready = Boolean(await win.webContents.executeJavaScript('typeof window.__annotatedTour === "function"'))
    if (ready) break
    await delay(200)
  }
  if (!ready) throw new Error('Demo tour did not start. Run bun run build, then record again.')
  win.setContentSize(1440, 900)
  const clip = await recordWebContents(win.webContents, path.join(dir, 'walkthrough.webm'))
  started = Date.now()
  const tourOk = await win.webContents.executeJavaScript('window.__annotatedTour()')
  if (tourOk === false) console.error('demo tour reported a failure')
  await clip.stop()
  fs.writeFileSync(path.join(dir, 'walkthrough.json'), `${JSON.stringify(chapters, null, 2)}\n`)
  console.log(`recorded ${chapters.map((item) => `${item.t}s ${item.title}`).join(' | ')}`)
  console.log(`walkthrough files in ${dir}`)
  quitting = true
  app.exit(0)
}

app.whenReady().then(() => {
  void refreshAuthenticity()
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    if (!loopbackArmed) {
      callback({})
      return
    }
    loopbackArmed = false
    desktopCapturer
      .getSources({ types: ['screen'] })
      .then((sources) => {
        if (!sources[0]) {
          callback({})
          return
        }
        callback({ video: sources[0], audio: 'loopback' })
      })
      .catch(() => callback({}))
  })
  if (process.platform === 'darwin' && !appIcon.isEmpty()) app.dock.setIcon(appIcon)
  ensureWindowsTaskbarIcon()
  updates.startUpdater(() => {
    quitting = true
  })
  createWindow()
  if (recordOut || captureOut) {
    win.webContents.once('did-finish-load', () => {
      const job = recordOut ? runRecord(recordOut) : runCapture(captureOut)
      void job.catch((error) => {
        console.error(error && error.stack ? error.stack : error)
        quitting = true
        app.exit(1)
      })
    })
  } else {
    void updates.checkForAppUpdate()
  }
  // Default Ctrl+Win / Ctrl+Cmd; renderer can rebind via shortcuts:dictate.
  registerDictateShortcut(
    { ctrl: true, shift: false, alt: false, meta: true, key: '' },
    'toggle',
  )
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})

app.on('before-quit', () => {
  quitting = true
  sidecar.stop()
})

app.on('window-all-closed', () => {
  app.quit()
})

import type { StartRunInput } from '../shared/types'
import { app, BrowserWindow, ipcMain, shell, dialog, Tray, Menu, nativeImage, protocol, Notification, safeStorage } from 'electron'
import { join, relative, resolve, sep } from 'node:path'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { EventEmitter } from 'node:events'
import { hostname } from 'node:os'
import { StudioAuth } from './cloud/auth'
import { SupabaseCloudClient } from './cloud'
import { CloudSync } from './cloud/sync'
import { RemoteControl, ownsAttachedDevice, resolveRemoteProject, type Capability } from './cloud/remote'
import { FileService, workspacePath } from './editor/files'
import { GitService } from './editor/git'
import type { TextFile, GitAction, SearchOptions } from '../shared/workspace'
import { registerRendererProtocol } from './core/renderer-protocol'
import { backgroundsDir, clearBackgroundFiles, copyBackgroundFile, allowedBackgroundExt } from './core/backgroundFiles'
import { supabaseUrl, supabaseKey, originOf, RENDERER_ORIGIN, RENDERER_SCHEME } from '../shared/auth-config'
import { Store, newId } from './core/store'
import { Credentials } from './core/credentials'
import { MemoryService } from './knowledge/memory'
import { SkillService } from './extensions/skills'
import { PrepareService } from './orchestration/prepare'
import { framable, openForReview, PreviewService } from './preview/preview'
import { Orchestrator } from './orchestration/orchestrator'
import { foldClarifications } from './orchestration/clarify'
import { npm } from './core/exec'
import type { Clarification } from '../shared/types'
import { runAutopilot, autopilotLine, autopilotAction } from './orchestration/autopilot'
import { guessIntent } from './orchestration/intent'
import { PlanningService } from './orchestration/planning'
import { folderName, freeFolder, isInside, isTooBroad } from './core/paths'
import { chatTranscriptMarkdown } from '../shared/transcript'
import { plainFailure } from '../shared/failover'
import { detectProviders, testEngine, defaultEndpoint, setOpenCodeDefault } from './engines/engines'
import { routeModel } from './orchestration/routing'
import { IPC } from '../shared/ipc'
import { TerminalService, shells } from './editor/terminal'
import { DebugSession } from './editor/debugger'
import { DapSession, type Debugger } from './editor/dap'
import { debuggerFor, launchConfigs, substitute, currentFileLaunch, javaLaunch } from './editor/launch'
import { LspService, findExecutable } from './editor/lsp'
import { ExtensionService } from './extensions/extensions'
import { TestService, detectRunners } from './editor/testrunner'
import { listTasks } from './editor/tasks'
import { HistoryService } from './editor/history'
import { github, githubAuth, gh } from './editor/github'
import { ErrorLog, issueUrl } from './core/errorlog'
import { baseCatalog, type Catalog } from '../shared/catalog'
import { askCode, changeFiles, completeCode } from './engines/code-agent'
import { projectTypes } from './editor/typeindex'
import { eslintFile, prettierFormat } from './editor/projecttools'
import { editorConfigFor } from './editor/editorconfig'
import { CheckpointService } from './core/checkpoint'
import { WorktreeService } from './orchestration/worktrees'
import { summarizeRuns } from './orchestration/runs'
import { validMcpServers, writeMcpConfig } from './extensions/mcp'
import { joinMcpServers, SafeStorageSecrets, splitMcpServers, migrateMcpSecrets } from './extensions/mcpSecrets'
import { normaliseAccent, normaliseScale, stepScale } from '../shared/accent'
import { CodeGraph } from './knowledge/codegraph'
import { GraphifyTool } from './knowledge/graphifyTool'
import { applyTemplate, type TemplateId } from './editor/templates'
import { Updater } from './core/updater'
import { spendBlock, startOfToday } from './orchestration/spend'
import { attachmentPaths, documentText, recentScreenshots, saveAttachment } from './core/attachments'
import { inspectMcp } from './extensions/mcpInspect'
import { installServer, searchRegistry } from './extensions/mcpRegistry'
import { PluginService } from './extensions/plugins'
import { listResources } from './core/resources'
import { parseManifest, toManifest } from '../shared/agents'
import { parseProviderManifest, parseWorkflowManifest, providersToManifest, workflowsToManifest } from '../shared/manifests'
import { scanProject } from './checks/securityScan'
import { scanComplianceProject } from './checks/complianceScan'
import { runA11yAudit } from './checks/a11yAudit'
import { isJurisdiction } from '../shared/compliance'
import { runMediaJob, mediaWriter, type MediaDeps } from './engines/media'
import { mediaProviders, MEDIA_ADAPTERS, type MediaJobRequest } from '../shared/media'
import { RemoteJobs, E2BProvider } from './cloud/remote'
import { ciDigest, fileMatches, prDigest, runWorkflow, triggerOf } from './orchestration/workflows'
import { BrowserAutomation } from './preview/browserAutomation'
import { moliVersion, MOLI_INSTALL } from './preview/moli'
import { studyReferences } from './orchestration/referenceStudy'
import { ResourceRegistry, githubTokenSource } from './knowledge/resourceRegistry'
import { searchCatalog, searchSources } from './extensions/skillsDiscovery'
import { readReviews, saveReview } from './extensions/mcpReviews'
import { exec, execFile } from 'node:child_process'
import { watch, type FSWatcher } from 'node:fs'
import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { createRateLimiter } from './cloud/webhookRateLimit'
import { WEBHOOK_PORT } from '../shared/types'
import { routeModels } from '../shared/routing'
import { entitlementsFor } from '../shared/edition'
import { NotebookService } from './editor/notebook'
import { hostStatus, deployPreview } from './cloud/hosting'
import type { GithubAction, CodeAskInput, CodeChangeInput, CodeCompleteInput, DebugBreakpoint, DebugEvent, DebugStartInput } from '../shared/workspace'
import type {
  Agent,
  AppSettings,
  AssignPromptInput,
  CreateAgentInput,
  EngineKind,
  MemoryDoc,
  ModelOption,
  ModelPrefs,
  Project,
  PromptDoc,
  AutopilotView,
  ProviderConfig,
  ProviderStatus,
  SessionRecord,
  SkillRecord,
  Workflow,
  RegistryServer,
  RemoteJobInput
} from '../shared/types'

const bus = new EventEmitter()
/** At most one run per workflow; the controller stops it. */
const workflowRuns = new Map<string, AbortController>()
/** Pending approval promises: key is `${runId}:${nodeId}`, value resolves when approved/rejected. */
const workflowApprovals = new Map<string, (approved: boolean) => void>()
const browser = new BrowserAutomation(
  () => join(app.getPath('userData'), 'browser', 'screens'),
  () => join(app.getPath('downloads'), 'Ventriee browser'),
  (r) => sendToProject(null, IPC.browserEvent, r)
)
/** Reviews get their own browser, kept in memory: they never touch the owner's tabs or sign-ins. */
const reviewBrowser = new BrowserAutomation(
  () => join(app.getPath('userData'), 'browser', 'screens'),
  () => join(app.getPath('userData'), 'browser', 'review-downloads'),
  (r) => sendToProject(null, IPC.browserEvent, r),
  'ventriee-review'
)
/** One entry per open window. The project id lives here, not in global kv. */
const windows = new Map<number, { win: BrowserWindow; projectId: string | null }>()
const terminals = new TerminalService()
/** One debug session per window. */
const debugSessions = new Map<number, Debugger>()
/** Plugin jars installed for a debugger (Java's java-debug), which its language server loads at start. */
const pluginDir = (id: string) => join(app.getPath('userData'), 'debug-plugins', id)
const pluginJars = (id: string) => { try { return readdirSync(pluginDir(id)).filter((f) => f.endsWith('.jar')).map((f) => join(pluginDir(id), f)) } catch { return [] } }
const catalog = (): Catalog => ({
  ...baseCatalog,
  languages: baseCatalog.languages.map((l) => {
    const d = baseCatalog.debuggers.find((x) => x.plugin && x.languages.includes(l.id))
    const jars = d ? pluginJars(d.id) : []
    return jars.length ? { ...l, servers: l.servers.map((s) => ({ ...s, initializationOptions: { ...(s.initializationOptions as Record<string, unknown> | undefined), bundles: jars } })) } : l
  })
})
const lsp = new LspService(catalog)
const notebooks = new NotebookService(() => join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources'), 'kernel_bridge.py'))
let tests: TestService
const stopDebug = (owner: number) => { debugSessions.get(owner)?.stop(); debugSessions.delete(owner) }
let tray: Tray | null = null
let quitting = false
let store: Store
let cloudSync: CloudSync
let creds: Credentials
let mcpSecrets: SafeStorageSecrets
/** True when MCP env/headers stay in plain text because safeStorage is unavailable. */
let mcpPlaintextFallback = false
let errors: ErrorLog | null = null
let memory: MemoryService
let skills: SkillService
let prepare: PrepareService
let registry: ResourceRegistry
let registryTimer: NodeJS.Timeout | null = null
let plugins: PluginService
let remoteJobs: RemoteJobs
let preview: PreviewService
let orchestrator: Orchestrator
let planning: PlanningService
/** A question to the planner's model that goes on to another one when it is at its limit. */
const askAny: PlanningService['ask'] = (...args) => planning.ask(...args)
let checkpoints: CheckpointService
const updater = new Updater(
  (state) => { for (const { win } of windows.values()) if (!win.isDestroyed()) win.webContents.send(IPC.updateChanged, state) },
  () => store.projects().some((p) => store.runningJob(p.id)) ? 'A run is still going. Stop it or let it finish, then restart to update.' : null
)
let scheduler: NodeJS.Timeout | null = null
let lastProviders: ProviderStatus[] = []
/** Discovered model options. Refreshed on demand, never hardcoded. */
let lastModels: ModelOption[] = []
const isDev = !app.isPackaged

// Isolated profile for automated runs, so tests never touch the owner's data.
// The data folder keeps its old name so renaming the product never loses projects.
app.setPath('userData', process.env.VENTRIEE_USERDATA || join(app.getPath('appData'), 'ventriee-studios'))

const rendererUrl = isDev && process.env.ELECTRON_RENDERER_URL ? process.env.ELECTRON_RENDERER_URL : `${RENDERER_ORIGIN}/`
const rendererOrigin = originOf(rendererUrl)!
const auth = new StudioAuth(supabaseUrl, supabaseKey, {
  get: () => creds.getKey('cred:supabase:session'),
  set: (value) => { try { creds.setKey('cred:supabase:session', value) } catch { /* Memory-only session without an OS keychain. */ } },
  clear: () => { store.db.kvDelete('cred:supabase:session') }
})
// Cloud data layer runs on the signed-in user's token; RLS enforces access.
const cloud = new SupabaseCloudClient(supabaseUrl, supabaseKey, () => auth.accessToken())
// "Jarvis" inbound remote control. Handlers close over the services assigned in
// whenReady; they only run during polling, which starts after sign-in. The allowlist
// is the whole safety boundary — no handler reaches a shell, so a remote peer can do
// nothing the desktop can't already do through these exact capabilities.
const remoteCapabilities = new Map<string, Capability>([
  ['project.status', { handler: async (cmd) => {
    const project = remoteProject(cmd)
    return { projectId: project.id, name: project.name, running: Boolean(store.runningJob(project.id)) }
  } }],
  ['run.start', { highRisk: true, handler: async (cmd) => {
    const project = remoteProject(cmd)
    const instruction = String((cmd.payload as { instruction?: unknown }).instruction ?? '')
    if (!instruction.trim()) throw new Error('run.start needs an instruction')
    return { jobId: await orchestrator.startRun(project.id, instruction) }
  } }],
  ['run.stop', { highRisk: true, handler: async (cmd) => { orchestrator.stopRun(remoteProject(cmd).id); return { stopped: true } } }],
  ['preview.open', { handler: async (cmd) => { const s = await preview.start(remoteProject(cmd)); return { url: s.url, status: s.status } } }]
])
const remote = new RemoteControl(cloud, remoteCapabilities, { appVersion: app.getVersion(), onError: (where, e) => errors?.record(`remote-${where}`, e instanceof Error ? e.message : String(e)) })
let remoteUserId: string | null = null
/** Find-or-create this desktop's device row for the signed-in user, then adopt it. Idempotent per user. */
async function syncRemoteDevice(session: { userId: string; activeOrgId: string | null } | null): Promise<void> {
  if (!session) { remote.detach(); remoteUserId = null; return }
  if (remoteUserId === session.userId && remote.deviceId) return
  const name = hostname() || 'This device'
  const platform = process.platform
  try {
    const mine = (await cloud.listDevices()).find((d) => d.user_id === session.userId && d.name === name && d.platform === platform)
    remote.attach(mine ?? await cloud.registerDevice({ name, platform, orgId: session.activeOrgId }))
    remoteUserId = session.userId
    await remote.reportVersion()
  } catch (e) { errors?.record('remote-register', e instanceof Error ? e.message : String(e)) }
}
/** Resolve the target project for a remote command; throws rather than guess. */
function remoteProject(cmd: { payload: Record<string, unknown> }): Project {
  // cloud sync links each local project to its cloud row; phones address that cloud id.
  // Filter to the signed-in user's links so rows from a previously signed-in account
  // can never resolve (same rule as cloud/sync.ts).
  const links = remoteUserId
    ? store.db.all<{ localId: string; cloudId: string }>(`SELECT localId, cloudId FROM cloud_sync WHERE kind = 'project' AND cloudId IS NOT NULL AND userId = ?`, [remoteUserId])
    : []
  const linkOf = new Map(links.map((l) => [l.localId, l.cloudId]))
  return resolveRemoteProject(cmd.payload, store.projects().map((p) => ({ ...p, cloudId: linkOf.get(p.id) ?? null })))
}
protocol.registerSchemesAsPrivileged([{ scheme: RENDERER_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }])

function windowProject(win: BrowserWindow): string | null {
  const entry = windows.get(win.webContents.id)
  if (!entry) return null
  if (entry.projectId && store.project(entry.projectId)) return entry.projectId
  // Unassigned windows (first run, no projects yet) take the last used project once one exists.
  // After the window is assigned it never follows another window's selection.
  return store.projects()[0]?.id ?? null
}

/** The project the sender's window is showing, for handlers that need a cwd. */
function projectOf(event: Electron.IpcMainInvokeEvent): string | null {
  const win = BrowserWindow.fromWebContents(event.sender)
  return win ? windowProject(win) : store.activeProjectId()
}

/** The project with this id, or a refusal. Every handler that needs one must have it. */
function projectFor(id: string): Project {
  const project = store.project(id)
  if (!project) throw new Error('Project not found')
  return project
}

/** The one place a project is brought up: memory, roster and preview follow it. */
function activateProject(project: Project) {
  memory.bootstrap(project)
  orchestrator.ensureRoster(project)
  preview.rescan(project)
}

function snapshotFor(projectId: string | null) {
  const project = projectId ? store.project(projectId) : null
  const previewState = preview.get(project?.id ?? null, project?.path)
  const snap = store.snapshot(lastProviders, previewState, lastModels, project?.id ?? null)
  snap.mcpPlaintext = mcpPlaintextFallback
  return snap
}

function sendSnapshot() {
  for (const { win, projectId } of windows.values()) {
    if (win.isDestroyed() || !auth.session(win.webContents.id)) continue
    win.webContents.send(IPC.patch, snapshotFor(windowProject(win) ?? projectId))
  }
  refreshTray()
}

/** Stream output only to windows showing that project. */
function sendToProject(projectId: string | null, channel: string, payload: unknown) {
  for (const { win } of windows.values()) {
    if (win.isDestroyed() || !auth.session(win.webContents.id)) continue
    if (projectId && windowProject(win) !== projectId) continue
    win.webContents.send(channel, payload)
  }
}

function debouncedNotify() {
  if (notifyTimer) return
  notifyTimer = setTimeout(() => {
    notifyTimer = null
    sendSnapshot()
  }, 120)
}
let notifyTimer: ReturnType<typeof setTimeout> | null = null

async function refreshProviders() {
  lastProviders = await detectProviders(creds)
  return lastProviders
}

/** Ask the real providers what they serve. A slow probe must not block the UI. */
async function refreshModels(projectId: string | null) {
  const project = projectId ? store.project(projectId) : null
  const cwd = project?.path ?? store.projects()[0]?.path ?? app.getPath('userData')
  lastModels = await planning.discoverModels(cwd)
  setOpenCodeDefault(() => {
    const s = store.settings()
    if (s.allowPaidModels) return ''
    try {
      return routeModel({ role: 'architect', models: lastModels.filter((m) => m.provider === 'cli-opencode' && m.model), costPreference: s.costPreference, freeOnly: true, privateOnly: !s.allowTrainingModels, profiles: s.modelProfiles })?.option.model ?? ''
    } catch { return '' }
  })
  debouncedNotify()
  return lastModels
}

// Packaged builds carry the icon in the exe; dev needs the PNG on disk.
const windowIcon = app.isPackaged
  ? join(process.resourcesPath, 'icon.png')
  : join(__dirname, '../../build/icon.png')

/** Tray menu: one entry per open window and one per project, so six windows stay reachable. */
function refreshTray() {
  if (!tray || tray.isDestroyed()) return
  const open = [...windows.values()].filter((w) => !w.win.isDestroyed())
  const running = store && auth.hasSession() ? store.projects().filter((p) => store.runningJob(p.id)).length : 0
  tray.setToolTip(
    `Ventriee — ${open.length} window${open.length === 1 ? '' : 's'}${running ? `, ${running} running` : ''}`
  )
  const menu = Menu.buildFromTemplate([
    { label: 'Ventriee', enabled: false },
    { type: 'separator' },
    ...open.map(({ win }, index) => ({
      label: `${auth.session(win.webContents.id) ? store.project(windowProject(win) ?? '')?.name ?? 'No project' : 'Sign in'}${index === 0 ? '  (1)' : ''}`,
      click: () => {
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
      }
    })),
    { type: 'separator' },
    {
      label: 'Open project in a new window',
      enabled: auth.hasSession(),
      submenu: (auth.hasSession() ? store.projects() : []).map((p) => ({
        label: p.name,
        click: () => createWindow(p.id)
      }))
    },
    { label: 'New window', click: () => createWindow() },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit() } }
  ])
  tray.setContextMenu(menu)
}

function createTray() {
  if (tray) return
  const image = nativeImage.createFromPath(windowIcon)
  tray = new Tray(image.isEmpty() ? windowIcon : image.resize({ width: 16, height: 16 }))
  tray.on('double-click', () => {
    const first = [...windows.values()][0]?.win
    if (first) { if (first.isMinimized()) first.restore(); first.show(); first.focus() } else createWindow()
  })
  refreshTray()
}

/** Draw every window at the owner's chosen size. */
function applyScale() {
  for (const { win } of windows.values()) if (!win.isDestroyed()) win.webContents.setZoomFactor(normaliseScale(store.settings().uiScale))
}

/** Each window owns its project, so several can run side by side. */
function createWindow(projectId?: string) {
  const win = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    backgroundColor: '#14161a',
    icon: windowIcon,
    // No separate OS title bar: the app's own top bar is the drag area; Windows/Linux keep their buttons overlaid on it.
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    ...(process.platform === 'darwin' ? {} : { titleBarOverlay: { color: '#00000000', symbolColor: '#c9c2d6', height: 54 } }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      // The preload only touches electron APIs (contextBridge + ipcRenderer), so the
      // renderer can run fully sandboxed; contextIsolation keeps the bridge narrow.
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  const initial = projectId ?? store.activeProjectId() ?? store.projects()[0]?.id ?? null
  // No File/Edit/View/Window bar: the studio has its own controls, and text editing shortcuts work without it.
  win.removeMenu()
  const windowId = win.webContents.id
  windows.set(windowId, { win, projectId: initial })
  win.on('closed', () => {
    terminals.closeOwner(windowId)
    stopDebug(windowId)
    lsp.closeOwner(windowId)
    notebooks.closeOwner(windowId)
    tests?.stop(windowId)
    auth.clear(windowId)
    windows.delete(windowId)
    refreshTray()
  })

  win.once('ready-to-show', () => win.show())
  win.webContents.on('did-finish-load', applyScale)
  // Ctrl + and Ctrl - as in a browser; there is no menu bar to bring them.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt || !['+', '=', '-', '0'].includes(input.key)) return
    event.preventDefault()
    const now = store.settings().uiScale
    store.saveSettings({ uiScale: input.key === '0' ? 1 : stepScale(now, input.key === '-' ? -1 : 1) })
    applyScale()
    debouncedNotify()
  })

  void win.loadURL(rendererUrl)

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  // Project previews must never navigate the privileged studio document.
  // A reload starts a new renderer that cannot reach the old shells; end them so they don't pile up to the limit.
  win.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) { terminals.closeOwner(windowId); stopDebug(windowId); lsp.closeOwner(windowId); notebooks.closeOwner(windowId) }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (originOf(url) !== rendererOrigin) event.preventDefault()
  })
  win.webContents.on('will-redirect', (event, url) => {
    if (event.isMainFrame && originOf(url) !== rendererOrigin) event.preventDefault()
  })
  // The app needs no camera, microphone, location or similar; Electron would otherwise allow them all.
  win.webContents.session.webRequest.onHeadersReceived({ urls: ['http://127.0.0.1/*', 'http://localhost/*'] }, (details, callback) =>
    callback(details.resourceType === 'subFrame' && details.responseHeaders ? { responseHeaders: framable(details.responseHeaders) } : {}))
  win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  return win
}

/** Set before the IPC handlers are registered; the build and the Code view share one map. */
let codeGraph: CodeGraph

function registerIpc() {
  const files = new FileService()
  const git = new GitService()
  tests = new TestService(files)
  const projectRoot = (event: Electron.IpcMainInvokeEvent, id: string) => {
    if (id !== projectOf(event)) throw new Error('Select this project before editing its files')
    const project = projectFor(id)
    return project.path
  }
  const handle = (channel: string, listener: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => unknown) => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!windows.has(event.sender.id) || event.senderFrame !== event.sender.mainFrame || originOf(event.senderFrame?.url ?? '') !== rendererOrigin) {
        throw new Error('IPC is only available to the studio window')
      }
      if (![IPC.authStatus, IPC.authSignIn, IPC.authClear, IPC.authRecover, IPC.authReset].includes(channel as any)) auth.requireSession(event.sender.id)
      return listener(event, ...args)
    })
  }
  /** One manifest file from a save dialog, or null when the owner cancels. */
  const saveManifest = async (event: Electron.IpcMainInvokeEvent, defaultPath: string, name: string, manifest: unknown) => {
    const parent = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showSaveDialog(parent ?? undefined!, { defaultPath, filters: [{ name, extensions: ['json'] }] })
    if (result.canceled || !result.filePath) return null
    writeFileSync(result.filePath, JSON.stringify(manifest, null, 2))
    return result.filePath
  }
  /** One JSON file from an open dialog, parsed, or null when the owner cancels. */
  const readManifest = async (event: Electron.IpcMainInvokeEvent, name: string, tooLarge: string): Promise<unknown | null> => {
    const parent = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showOpenDialog(parent ?? undefined!, { properties: ['openFile'], filters: [{ name, extensions: ['json'] }] })
    const file = result.canceled ? null : result.filePaths[0]
    if (!file) return null
    if (statSync(file).size > 2_000_000) throw new Error(tooLarge)
    try { return JSON.parse(readFileSync(file, 'utf8')) } catch { throw new Error('That file is not valid JSON') }
  }
  handle(IPC.filesList, (event, id: string, path = '') => files.list(projectRoot(event, id), path))
  handle(IPC.filesFind, (event, id: string, query: string) => files.find(projectRoot(event, id), query))
  handle(IPC.toolsFormat, (event, id: string, path: string, text: string) => prettierFormat(projectRoot(event, id), path, String(text)))
  handle(IPC.editorConfig, (event, id: string, path: string) => { const root = projectRoot(event, id); return editorConfigFor(root, workspacePath(root, path)) })
  handle(IPC.toolsLint, (event, id: string, path: string, text: string) => eslintFile(projectRoot(event, id), path, String(text)))
  handle(IPC.projectTypes, (event, id: string) => projectTypes(projectRoot(event, id), files))
  handle(IPC.filesSearch, (event, id: string, query: string, options?: SearchOptions) => files.search(projectRoot(event, id), query, options))
  handle(IPC.filesReplaceAll, (event, id: string, query: string, replacement: string, options?: SearchOptions) => files.replaceAll(projectRoot(event, id), query, replacement, options))
  handle(IPC.updateState, () => updater.state)
  handle(IPC.updateCheck, () => updater.check())
  handle(IPC.updateInstall, () => updater.install())
  handle(IPC.runsList, async (event, id: string) => {
    const root = projectRoot(event, id)
    const runs = summarizeRuns(store.jobs(id), store.sessions(id, 5000), store.agents(id), store.tasks(id))
    for (const run of runs) run.checkpoint = await checkpoints.has(id, root, run.jobId).catch(() => false)
    return runs
  })
  handle(IPC.runChanges, (event, id: string, jobId: string) => checkpoints.changes(id, projectRoot(event, id), jobId))
  handle(IPC.runUndo, async (event, id: string, jobId: string) => {
    const root = projectRoot(event, id)
    if (store.runningJob(id)) throw new Error('Stop the active run before undoing one')
    const changes = await checkpoints.restore(id, root, jobId)
    store.addEvent({ projectId: id, agentId: null, taskId: null, type: 'checkpoint', message: `Owner undid a run: ${changes.length} file(s) restored to the pre-run checkpoint` })
    debouncedNotify()
    return changes.length
  })
  handle(IPC.codeComplete, (event, id: string, input: CodeCompleteInput) => { projectRoot(event, id); return completeCode(event.sender.id, input, store.settings(), creds) })
  /** Editor AI calls stop at the spending caps too; they are not metered themselves. */
  const capCheck = (id: string) => { const cap = spendBlock((p) => store.spendSince(startOfToday(), p), store.settings(), id); if (cap) throw new Error(cap) }
  handle(IPC.spendToday, (event, id: string) => { projectRoot(event, id); const s = store.settings(); return { all: store.spendSince(startOfToday()), project: store.spendSince(startOfToday(), id), dailyBudgetUsd: s.dailyBudgetUsd, projectBudgetUsd: s.projectBudgetUsd } })
  handle(IPC.codeChange, (event, id: string, input: CodeChangeInput) => { projectRoot(event, id); capCheck(id); return changeFiles(store.project(id)!, input, store.settings(), creds, files, askAny) })
  handle(IPC.codeAsk,(event, id: string, input: CodeAskInput) => { projectRoot(event, id); capCheck(id); return askCode(store.project(id)!, input, store.settings(), creds, askAny) })
  handle(IPC.filesRead, (event, id: string, path: string) => files.read(projectRoot(event, id), path))
  handle(IPC.filesReadLarge, (event, id: string, path: string) => files.readLarge(projectRoot(event, id), path))
  handle(IPC.toolsDetect, () => {
    const c = catalog()
    const os = process.platform
    const install = (spec: { command?: unknown; url?: string } | undefined) => { const cmd = spec?.command as string | Record<string, string> | undefined; return (typeof cmd === 'string' ? cmd : cmd?.[os] ?? cmd?.default) ?? spec?.url }
    return {
      tools: ['node', 'npm', 'git', 'gh', 'python', 'go', 'cargo', 'java', 'dotnet', 'ollama'].map((name) => ({ name, found: Boolean(findExecutable(name)) })),
      languages: c.languages.map((l) => ({ id: l.id, name: l.name, server: l.servers.find((s) => findExecutable(s.command))?.name ?? null, install: install(l.install) })),
      debuggers: c.debuggers.map((d) => ({ id: d.id, name: d.name, found: Boolean(findExecutable(d.command)), install: install(d.install) }))
    }
  })
  // The owner pressed "Install it for me"; nothing is installed without that click.
  handle(IPC.toolsInstallBuilder, async () => {
    if (!findExecutable('npm')) return { ok: false, needsNode: true, detail: '' }
    const r = await npm(['install', '-g', 'opencode-ai'], app.getPath('home'), 5 * 60_000)
    await refreshProviders()
    debouncedNotify()
    return { ok: r.ok, needsNode: false, detail: r.ok ? '' : r.out.slice(-600) }
  })
  const history = new HistoryService(join(app.getPath('userData'), 'history'))
  handle(IPC.filesSave, async (event, id: string, file: TextFile) => {
    const root = projectRoot(event, id)
    // The version on disk before the first save we see is kept too, so the first change can be undone.
    if (!history.has(id, file.path)) { try { history.record(id, file.path, (await files.read(root, file.path)).text, Date.now() - 1) } catch { /* new file */ } }
    const saved = await files.save(root, file)
    try { history.record(id, file.path, file.text) } catch { /* history is best effort; the save succeeded */ }
    return saved
  })
  handle(IPC.historyList, (event, id: string, path: string) => { workspacePath(projectRoot(event, id), path); return history.list(id, path) })
  handle(IPC.historyRead, (event, id: string, path: string, version: string) => { workspacePath(projectRoot(event, id), path); return history.read(id, path, String(version)) })
  handle(IPC.filesCreate, (event, id: string, path: string, directory: boolean) => files.create(projectRoot(event, id), path, directory === true))
  handle(IPC.filesRename, (event, id: string, from: string, to: string) => files.rename(projectRoot(event, id), from, to))
  // To the Recycle Bin, so a mistaken delete can be undone outside the app.
  handle(IPC.filesTrash, (event, id: string, path: string) => shell.trashItem(workspacePath(projectRoot(event, id), path)))
  handle(IPC.gitStatus, (event, id: string) => git.status(projectRoot(event, id)))
  handle(IPC.gitDiff, (event, id: string, path: string, staged: boolean) => git.diff(projectRoot(event, id), path, staged === true))
  handle(IPC.gitLineChanges, (event, id: string, path: string) => git.lineChanges(projectRoot(event, id), path))
  handle(IPC.gitBlame, (event, id: string, path: string, line: number) => git.blame(projectRoot(event, id), path, Number(line)))
  handle(IPC.gitAction, (event, id: string, action: GitAction, path?: string, value?: string) => git.action(projectRoot(event, id), action, path, value))
  handle(IPC.graphifyStatus, (event, id: string) => codeGraph.status(projectRoot(event, id)))
  handle(IPC.graphifyBuild, (event, id: string) => codeGraph.build(projectRoot(event, id)))
  handle(IPC.graphifyQuery, (event, id: string, question: string) => codeGraph.query(projectRoot(event, id), String(question ?? '')))
  handle(IPC.clientList, () => store.clients())
  handle(IPC.clientCreate, (_e, input: { name: string; url: string; niche: string; notes: string }) => { const c = store.createClient(input); debouncedNotify(); return c })
  handle(IPC.clientUpdate, (_e, id: string, patch: Partial<import('../shared/types').Client>) => { const c = store.updateClient(id, patch); debouncedNotify(); return c })
  handle(IPC.clientDelete, (_e, id: string) => { store.deleteClient(id); debouncedNotify() })
  handle(IPC.analyticsOverview, (_e, sinceMs: number) => store.analyticsOverview(sinceMs))

  handle(IPC.githubAuth, () => githubAuth())
  handle(IPC.remoteList, () => remoteJobs.list())
  handle(IPC.remoteTest, (_e, host: string) => remoteJobs.test(String(host ?? '')))
  handle(IPC.remoteStart, (_e, input: RemoteJobInput) => {
    const e2bKey = store.settings().connectors.e2bKey
    return remoteJobs.start(input, input.provider === 'e2b' && e2bKey ? new E2BProvider(e2bKey) : undefined)
  })
  handle(IPC.remoteRefresh, (_e, id: string) => remoteJobs.refresh(String(id)))
  handle(IPC.remoteCancel, (_e, id: string) => remoteJobs.cancel(String(id)))
  handle(IPC.remotePatch, async (_e, id: string) => {
    const diff = await remoteJobs.patch(String(id))
    const dir = join(app.getPath('userData'), 'remote')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `${String(id).replace(/\W/g, '')}.patch`)
    writeFileSync(file, diff)
    return file
  })
  handle(IPC.remoteCleanup, (_e, id: string) => remoteJobs.cleanup(String(id)))
  handle(IPC.remoteForget, (_e, id: string) => remoteJobs.forget(String(id)))
  handle(IPC.pluginList, () => plugins.list())
  handle(IPC.agentFaces, () => plugins.faceSheets())
  handle(IPC.pluginPreview, (_e, source: { type: 'folder' | 'git'; value: string }) => {
    if (!source || (source.type !== 'folder' && source.type !== 'git') || typeof source.value !== 'string') throw new Error('Pick a folder or paste a Git address')
    return plugins.preview({ type: source.type, value: source.value.trim() })
  })
  handle(IPC.pluginInstall, (_e, token: string) => { const info = plugins.install(String(token)); syncWorkflowTriggers(); debouncedNotify(); return info })
  handle(IPC.pluginDiscard, (_e, token: string) => plugins.discard(String(token)))
  handle(IPC.pluginRemove, (_e, id: string) => { plugins.remove(String(id)); syncWorkflowTriggers(); debouncedNotify() })
  handle(IPC.resources, (_e, projectId: string | null) => {
    const project = typeof projectId === 'string' ? store.project(projectId) : null
    return listResources({
      skills: skills.scan(),
      plugins: plugins.list(),
      mcpServers: store.settings().mcpServers,
      workflows: store.workflows(),
      agents: store.agentCatalogue().templates.filter((t) => t.enabled),
      projectPath: project?.path ?? null
    })
  })
  handle(IPC.agentCatalogue, () => store.agentCatalogue())
  handle(IPC.agentTemplateSave, (_e, template: unknown, create: boolean) => { const t = store.saveAgentTemplate(template, create === true); debouncedNotify(); return t })
  handle(IPC.agentTemplateDelete, (_e, role: string) => { store.deleteAgentTemplate(String(role)); debouncedNotify() })
  handle(IPC.agentDepartmentsSave, (_e, departments: unknown) => store.saveDepartments(departments))
  handle(IPC.agentExport, async (event, pick: { role?: unknown; department?: unknown }) => {
    const manifest = toManifest(store.agentCatalogue(), { role: typeof pick?.role === 'string' ? pick.role : undefined, department: typeof pick?.department === 'string' ? pick.department : undefined })
    return saveManifest(event, `${pick?.role ?? pick?.department ?? 'agents'}.agents.json`, 'Agent manifest', manifest)
  })
  handle(IPC.agentImport, async (event) => {
    const raw = await readManifest(event, 'Agent manifest', 'That file is too large to be an agent manifest')
    if (raw === null) return null
    const parsed = parseManifest(raw, { skills: skills.scan().map((s) => s.id), mcpServers: store.settings().mcpServers.map((s) => s.name) })
    store.importAgents(parsed)
    debouncedNotify()
    return { added: parsed.templates.map((t) => t.role), missing: parsed.missing }
  })
  handle(IPC.workflowExport, async (event) => {
    const manifest = workflowsToManifest(store.workflows().map((w) => ({ name: w.name, nodes: w.nodes, edges: w.edges, scheduleMinutes: w.scheduleMinutes })))
    return saveManifest(event, 'workflows.manifest.json', 'Workflow manifest', manifest)
  })
  handle(IPC.workflowImport, async (event) => {
    const raw = await readManifest(event, 'Workflow manifest', 'That file is too large to be a workflow manifest')
    if (raw === null) return null
    const parsed = parseWorkflowManifest(raw)
    for (const wf of parsed) store.saveWorkflow({ ...wf, enabled: false })
    debouncedNotify()
    return { added: parsed.map((w) => w.name) }
  })
  handle(IPC.providerExport, async (event) => {
    const manifest = providersToManifest(store.providers().map((p) => ({ label: p.label, kind: p.kind, engine: p.engine, baseUrl: p.baseUrl, models: p.models })))
    return saveManifest(event, 'providers.manifest.json', 'Provider manifest', manifest)
  })
  handle(IPC.providerImport, async (event) => {
    const raw = await readManifest(event, 'Provider manifest', 'That file is too large to be a provider manifest')
    if (raw === null) return null
    const parsed = parseProviderManifest(raw)
    for (const entry of parsed) {
      store.addProvider({ id: newId('prv'), label: entry.label, kind: entry.kind, engine: entry.engine, baseUrl: entry.baseUrl || defaultEndpoint(entry.engine), models: entry.models, createdAt: Date.now() })
    }
    await refreshProviders()
    await refreshModels(store.activeProjectId())
    debouncedNotify()
    return { added: parsed.map((p) => p.label) }
  })
  handle(IPC.securityScan, async (_e, projectId: string) => {
    const project = store.project(String(projectId))
    if (!project) throw new Error('Open a project before scanning it')
    return scanProject(project.path)
  })
  handle(IPC.complianceScan, async (_e, projectId: string) => {
    const project = store.project(String(projectId))
    if (!project) throw new Error('Open a project before screening it')
    return scanComplianceProject(project.path, isJurisdiction(project.jurisdiction) ? project.jurisdiction : null)
  })
  // Media production costs money per output and uploads the brief to a provider,
  // so both go through the same spending cap as any other paid work.
  const mediaKey = (envName: string) => {
    if (envName === 'OPENAI_API_KEY') return creds.get('api-openai')
    // Video providers are not engines, so their key lives in process env only.
    return process.env[envName]?.trim() || null
  }
  const mediaDeps = (): MediaDeps => ({ key: mediaKey, write: mediaWriter })
  handle(IPC.mediaProviders, () => mediaProviders(Object.fromEntries(MEDIA_ADAPTERS.flatMap((a) => (a.envKey ? [[a.envKey, mediaKey(a.envKey) ?? undefined]] : [])))))
  // Accessibility is read-only on the rendered page, so it needs no spending cap or approval.
  handle(IPC.a11yAudit, async (_e, projectId: string) => {
    const project = store.project(String(projectId))
    if (!project) throw new Error('Open a project before auditing it')
    // An audit is only meaningful against a page that is actually served.
    const state = preview.stateForProject(project)
    return runA11yAudit(browser, state.url ?? '')
  })
  handle(IPC.mediaBrief, async (_e, projectId: string, job: MediaJobRequest) => {
    const project = store.project(String(projectId))
    if (!project) throw new Error('Open a project first')
    return runMediaJob(project.path, job, mediaDeps(), { dryRun: true })
  })
  handle(IPC.mediaGenerate, async (_e, projectId: string, job: MediaJobRequest) => {
    const project = store.project(String(projectId))
    if (!project) throw new Error('Open a project first')
    capCheck(project.id)
    return runMediaJob(project.path, job, mediaDeps())
  })
  handle(IPC.mcpSearch,(_e, query: string, cursor?: string) => searchRegistry(String(query ?? ''), typeof cursor === 'string' ? cursor : ''))
  handle(IPC.mcpInstall, (_e, server: RegistryServer, option: number, values: Record<string, string>) => {
    const choice = server?.installs?.[option]
    if (!choice) throw new Error('Pick how to install this server')
    const servers = store.settings().mcpServers
    const added = installServer(server, choice, values && typeof values === 'object' ? values : {}, servers.map((s) => s.name))
    if (!validMcpServers([added]).length) throw new Error('This server\'s details are not valid')
    const { public: pub, secrets } = splitMcpServers([added])
    // Seal first: if the keychain is unavailable this throws before the server
    // is persisted, so the secret values are never silently lost.
    if (pub[0]) mcpSecrets.set({ ...mcpSecrets.get(), ...secrets })
    store.saveSettings({ mcpServers: [...servers, pub[0]] })
    debouncedNotify()
    return added
  })
  handle(IPC.mcpInspect, (_e, name: string) => {
    const server = joinMcpServers(store.settings().mcpServers, mcpSecrets.get()).find((s) => s.name === name)
    if (!server) throw new Error(`No MCP server named ${name}`)
    return inspectMcp(server)
  })

  handle(IPC.workflowList, () => store.workflows())
  handle(IPC.workflowSave, (_e, input: Partial<Workflow> & { name: string }) => {
    if (!String(input?.name ?? '').trim()) throw new Error('Give the workflow a name')
    if (input.projectId) projectFor(input.projectId)
    const saved = store.saveWorkflow({ ...input, name: String(input.name).trim().slice(0, 80) })
    syncWorkflowTriggers()
    return saved
  })
  handle(IPC.workflowDelete, (_e, id: string) => { workflowRuns.get(id)?.abort(); store.deleteWorkflow(id); syncWorkflowTriggers() })
  handle(IPC.workflowRun, (_e, id: string) => ({ runId: startWorkflow(id).runId }))
  handle(IPC.workflowVersions, (_e, id: string) => store.workflowVersions(id))
  handle(IPC.workflowRestore, (_e, id: string, versionId: string) => {
    const result = store.restoreWorkflow(id, versionId)
    if (!result) throw new Error('Version not found')
    syncWorkflowTriggers()
    debouncedNotify()
    return result
  })
  handle(IPC.workflowApprove, (_e, runId: string, nodeId: string, approved: boolean) => {
    const key = `${runId}:${nodeId}`
    workflowApprovals.get(key)?.(Boolean(approved))
    workflowApprovals.delete(key)
  })
  handle(IPC.browserRun, (_e, script: string) => browser.run(String(script ?? '')))
  handle(IPC.browserLogs, () => browser.logs())
  handle(IPC.mcpReviews, () => readReviews(store.db))
  handle(IPC.mcpReview, (_e, name: string, stars: number, note: string) => saveReview(store.db, name, stars, note))
  handle(IPC.registryView, (_e, query: string) => registry.view(typeof query === 'string' ? query.slice(0, 200) : ''))
  handle(IPC.registryRefresh, () => registry.refreshNow())
  handle(IPC.registryPropose, (_e, url: string, reason: string) => registry.propose(String(url).trim(), String(reason ?? ''), 'owner'))
  handle(IPC.registryEvaluate, (_e, id: string) => registry.evaluate(String(id)))
  handle(IPC.registryDecide, async (_e, id: string, approve: boolean) => { const r = await registry.decide(String(id), approve === true); if (r.installed) debouncedNotify(); return r })
  handle(IPC.moliStatus, async (_e, fresh?: boolean) => ({ version: await moliVersion(!!fresh), install: process.platform === 'win32' ? MOLI_INSTALL.windows : MOLI_INSTALL.unix, repo: MOLI_INSTALL.repo }))
  handle(IPC.browserClose, () => { browser.close(); reviewBrowser.close() })
  handle(IPC.workflowStop, (_e, id: string) => { workflowRuns.get(id)?.abort() })
  handle(IPC.termShells, () => shells().map(({ id, label }) => ({ id, label })))
  handle(IPC.termOpen, (event, id: string, cols: number, rows: number, shell?: string, cwd?: string) => {
    const sender = event.sender
    const send = (channel: string, payload: unknown) => { if (!sender.isDestroyed()) sender.send(channel, payload) }
    const project = store.project(id)
    const root = projectRoot(event, id)
    const dir = typeof cwd === 'string' && cwd ? workspacePath(root, cwd) : root
    return terminals.open(sender.id, dir, cols, rows, (term, data) => send(IPC.termData, { id: term, data }), (term, code) => send(IPC.termExit, { id: term, code }), typeof shell === 'string' ? shell : undefined, project?.envVars)
  })
  handle(IPC.termWrite, (event, id: string, data: string) => terminals.write(event.sender.id, id, data))
  handle(IPC.termResize, (event, id: string, cols: number, rows: number) => terminals.resize(event.sender.id, id, cols, rows))
  handle(IPC.termClose, (event, id: string) => terminals.close(event.sender.id, id))
  // Debugging runs the owner's program with their permissions, like a terminal, started in the project folder.
  handle(IPC.debugConfigs, (event, id: string) => launchConfigs(projectRoot(event, id)).map((c) => ({ name: c.name, type: c.type, request: c.request })))
  handle(IPC.debugStart, async (event, id: string, input: DebugStartInput, breakpoints: Record<string, DebugBreakpoint[]>) => {
    const sender = event.sender
    const root = projectRoot(event, id)
    stopDebug(sender.id)
    const named = input?.config ? launchConfigs(root).find((c) => c.name === input.config) : null
    if (input?.config && !named) throw new Error(`No launch configuration named ${input.config}`)
    const config = named ? substitute(named, root, input.file || null) : null
    const kind = debuggerFor(catalog(), config, String(input?.language ?? ''))
    if (!kind) throw new Error(config ? `Debugging "${config.type}" configurations is not supported yet` : `No debugger is known for ${input?.language || 'this file'}`)
    const emit = (e: DebugEvent) => { if (!sender.isDestroyed()) sender.send(IPC.debugEvent, e); if (e.type === 'exited' && debugSessions.get(sender.id) === session) debugSessions.delete(sender.id) }
    const bps = breakpoints && typeof breakpoints === 'object' ? breakpoints : {}
    let session: Debugger
    if (kind === 'node') {
      const node = new DebugSession(root, emit)
      session = node
      debugSessions.set(sender.id, session)
      try {
        if (config?.request === 'attach') await node.attach(Number(config.port ?? 9229), bps)
        else await node.start(config ? relative(root, String(config.program ?? '')).split(sep).join('/') : input.file, bps)
      } catch (error) { stopDebug(sender.id); throw error }
      return
    }
    const spec = catalog().debuggers.find((d) => d.id === kind)!
    const dap = new DapSession(root, spec, emit)
    session = dap
    debugSessions.set(sender.id, session)
    try {
      if (spec.languageServerCommand) {
        const language = spec.languages[0]
        if (spec.plugin && !pluginJars(spec.id).length) {
          await extensions.pluginJars(spec.plugin.extension, spec.plugin.folder, pluginDir(spec.id))
          lsp.restart(sender.id, root, language)
          throw new Error(`${spec.name} is now installed. The ${language} language server is restarting to load it; press Debug again once it shows as ready.`)
        }
        const ask = (command: string, args: unknown[] = []) => lsp.request(sender.id, root, language, 'workspace/executeCommand', { command, arguments: args }, 120_000)
          .catch((e: Error) => { throw new Error(/not running/.test(e.message) ? `Open a ${language} file first so its language server starts` : e.message) })
        const { port, args } = await javaLaunch(spec, ask, root, input.file, config)
        await dap.start({ ...args, type: undefined, name: undefined, request: 'launch' }, bps, port)
        return
      }
      const args = config ?? await currentFileLaunch(spec, String(input?.language ?? ''), root, input.file)
      await dap.start({ ...args, type: undefined, name: undefined, request: args.request ?? 'launch' }, bps) } catch (error) { stopDebug(sender.id); throw error }
  })
  handle(IPC.debugVariables, (event, ref: number) => debugOf(event.sender.id).variables?.(Number(ref)) ?? [])
  handle(IPC.debugThread, (event, threadId: number) => debugOf(event.sender.id).selectThread?.(Number(threadId)))
  const debugOf = (owner: number) => { const s = debugSessions.get(owner); if (!s) throw new Error('No program is being debugged'); return s }
  handle(IPC.debugCommand, (event, action: 'continue' | 'over' | 'into' | 'out' | 'pause') => debugOf(event.sender.id).command(action))
  handle(IPC.debugEvaluate, (event, expression: string) => debugOf(event.sender.id).evaluate(String(expression)))
  handle(IPC.debugBreakpoints, (event, path: string, list: DebugBreakpoint[]) => debugSessions.get(event.sender.id)?.setBreakpoints(path, Array.isArray(list) ? list : []))
  handle(IPC.debugStop, (event) => stopDebug(event.sender.id))
  handle(IPC.toolCatalog, () => catalog())
  handle(IPC.tasksList, (event, id: string) => listTasks(projectRoot(event, id)))
  handle(IPC.errorReport, (_e, message: string, stack: string) => errors?.record('renderer', String(message).slice(0, 2000), String(stack ?? '').slice(0, 4000)))
  handle(IPC.errorLog, () => errors?.recent() ?? '')
  handle(IPC.errorClear, () => errors?.clear())
  handle(IPC.reportProblem, () => shell.openExternal(issueUrl('Dhruvbruhh/Ventriee_Studios', app.getVersion(), `${process.platform} ${process.arch}`, errors?.recent() ?? '')))
  // Settings sync: editor preferences and the extension list only; never keys, endpoints or MCP settings.
  handle(IPC.syncPush, async () => {
    const s = store.settings()
    const payload = { editorTheme: s.editorTheme, iconTheme: s.iconTheme, vimMode: s.vimMode, autoSave: s.autoSave, formatOnSave: s.formatOnSave, clickEffects: s.clickEffects, keybindings: s.keybindings, extensions: extensions.list().map((e) => e.id), syncedAt: Date.now() }
    await auth.saveSyncedData({ ventrieeSync: payload })
    return payload.syncedAt
  })
  handle(IPC.syncPull, async () => {
    const data = (await auth.syncedData()).ventrieeSync as { editorTheme?: unknown; iconTheme?: unknown; vimMode?: unknown; autoSave?: unknown; formatOnSave?: unknown; clickEffects?: unknown; keybindings?: unknown; extensions?: unknown; syncedAt?: number } | undefined
    if (!data) return null
    const keybindings = Array.isArray(data.keybindings) ? data.keybindings.filter((b): b is { key: string; command: string } => typeof b?.key === 'string' && typeof b?.command === 'string').slice(0, 500) : []
    store.saveSettings({ ...(typeof data.editorTheme === 'string' ? { editorTheme: data.editorTheme } : {}), ...(typeof data.iconTheme === 'string' ? { iconTheme: data.iconTheme } : {}), vimMode: data.vimMode === true, autoSave: data.autoSave === 'afterDelay' ? 'afterDelay' : 'off', formatOnSave: data.formatOnSave === true, clickEffects: data.clickEffects === true, keybindings })
    debouncedNotify()
    const have = new Set(extensions.list().map((e) => e.id))
    return { syncedAt: Number(data.syncedAt ?? 0), missingExtensions: (Array.isArray(data.extensions) ? data.extensions : []).filter((x): x is string => typeof x === 'string' && !have.has(x)).slice(0, 100) }
  })
  handle(IPC.github, (event, id: string, action: GithubAction) => github(projectRoot(event, id), action))
  handle(IPC.githubReview, async (event, id: string, number: number) => {
    const root = projectRoot(event, id)
    capCheck(id)
    const diff = String(await github(root, { kind: 'diff', number }))
    const clipped = diff.length > 59_000 ? `${diff.slice(0, 59_000)}\n… (diff cut at 59,000 characters)` : diff
    return askCode(store.project(id)!, { path: `pull request #${Number(number)}`, code: clipped, mode: 'ask',
      question: 'Review this pull request diff. List real problems first (bugs, security, data loss, missing tests), each with file and line, then smaller suggestions. Say plainly if it looks good.' }, store.settings(), creds, askAny)
  })
  // Tests run the owner's project code with their permissions, like a terminal, only when they press Run.
  handle(IPC.testsRunners, (event, id: string) => detectRunners(projectRoot(event, id), catalog()).map((r) => ({ id: r.id, name: r.name })))
  handle(IPC.testsRun, (event, id: string, runnerId: string, target: { file?: string; name?: string }) => {
    const sender = event.sender
    const root = projectRoot(event, id)
    const runner = detectRunners(root, catalog()).find((r) => r.id === runnerId)
    if (!runner) throw new Error('That test runner is not used by this project')
    const file = typeof target?.file === 'string' && target.file ? target.file : undefined
    if (file) workspacePath(root, file)
    return tests.run(sender.id, root, runner, { file, name: typeof target?.name === 'string' ? target.name.slice(0, 300) : undefined }, (e) => { if (!sender.isDestroyed()) sender.send(IPC.testsEvent, e) })
  })
  handle(IPC.testsStop, (event) => tests.stop(event.sender.id))
  // Open VSX extensions: only their data (themes, snippets, languages, grammars) is used; their code never runs.
  const extensions = new ExtensionService(join(app.getPath('userData'), 'extensions'))
  handle(IPC.extSearch, (_e, query: string) => extensions.search(String(query)))
  handle(IPC.extDetails, (_e, id: string) => extensions.details(String(id)))
  handle(IPC.extInstall, (_e, id: string) => extensions.install(String(id)))
  handle(IPC.extUninstall, (_e, id: string) => extensions.uninstall(String(id)))
  handle(IPC.extSetEnabled, (_e, id: string, enabled: boolean) => extensions.setEnabled(String(id), enabled === true))
  handle(IPC.extList, () => extensions.list())
  handle(IPC.extUpdates, () => extensions.updates())
  handle(IPC.extContributions, () => extensions.contributions())
  handle(IPC.extIconTheme, (_e, id: string) => extensions.iconTheme(String(id)))
  // Language servers are the owner's installed tools (found on PATH), run in the project folder like a terminal.
  handle(IPC.lspEnsure, (event, id: string, language: string) => {
    const sender = event.sender
    return lsp.ensure(sender.id, projectRoot(event, id), String(language), (e) => { if (!sender.isDestroyed()) sender.send(IPC.lspEvent, e) })
  })
  handle(IPC.notebookStart, (event, id: string, path: string) => {
    const sender = event.sender
    return notebooks.start(sender.id, projectRoot(event, id), String(path), (e) => { if (!sender.isDestroyed()) sender.send(IPC.notebookEvent, e) })
  })
  handle(IPC.notebookExecute, (event, id: string, path: string, cell: string, code: string) => notebooks.execute(event.sender.id, projectRoot(event, id), String(path), String(cell), code))
  handle(IPC.notebookInterrupt, (event, id: string, path: string) => notebooks.interrupt(event.sender.id, projectRoot(event, id), String(path)))
  handle(IPC.notebookRestart, (event, id: string, path: string) => notebooks.restart(event.sender.id, projectRoot(event, id), String(path)))
  handle(IPC.notebookShutdown, (event, id: string, path: string) => {
    notebooks.shutdown(event.sender.id, projectRoot(event, id), String(path))
  })
  handle(IPC.lspRequest, (event, id: string, language: string, method: string, params: unknown) => lsp.request(event.sender.id, projectRoot(event, id), String(language), String(method), params))
  handle(IPC.lspNotify, (event, id: string, language: string, method: string, params: unknown) => lsp.notify(event.sender.id, projectRoot(event, id), String(language), String(method), params))
  handle(IPC.authStatus, async (event) => {
    const session = await auth.restore(event.sender.id)
    void syncRemoteDevice(session)
    cloudSync.setSession(session)
    debouncedNotify()
    return session
  })
  handle(IPC.authSignIn, async (event, input: { email: string; password: string }, signup = false) => {
    const result = await auth.signIn(event.sender.id, input, signup === true)
    void syncRemoteDevice(result.session)
    cloudSync.setSession(result.session)
    debouncedNotify()
    return result
  })
  handle(IPC.cloudOrgs, () => cloud.listOrganizations())
  handle(IPC.cloudEntitlements, async (event) => {
    const session = auth.requireSession(event.sender.id)
    if (!session.activeOrgId) return entitlementsFor(null)
    // Role comes from the server under RLS; a network failure shows Basic, never a guessed role.
    const [role, orgs] = await Promise.all([
      cloud.myRole(session.activeOrgId, session.userId).catch(() => null),
      cloud.listOrganizations().catch(() => [])
    ])
    return entitlementsFor({ role, orgName: orgs.find((o) => o.id === session.activeOrgId)?.name ?? null })
  })
  handle(IPC.cloudWorkspace, (event, orgId: string | null) => {
    const session = auth.setWorkspace(event.sender.id, orgId === null ? null : String(orgId))
    cloudSync.setSession(session)
    return session
  })
  handle(IPC.cloudSyncStatus, () => cloudSync.status())
  handle(IPC.cloudSyncKeepDesktop, (_event, kind: string, localId: string) => {
    if (kind !== 'project' && kind !== 'task') throw new Error('Unknown sync item')
    cloudSync.keepDesktop(kind, String(localId))
    return cloudSync.status()
  })
  handle(IPC.remoteStatus, async (event) => {
    const session = auth.requireSession(event.sender.id)
    // The attached device belongs to whichever user signed in last; a second window
    // with a different live session must not see or touch it.
    if (!ownsAttachedDevice(session.userId, remoteUserId)) return { device: null, enabled: false, commands: [] }
    const { device, enabled } = remote.snapshot()
    const commands = device ? await cloud.listCommands({ deviceId: device.id, limit: 20 }).catch(() => []) : []
    return { device, enabled, commands }
  })
  /** One deploy per project at a time, so two clicks cannot race the same stage. */
  const deploying = new Set<string>()
  /** Each check starts three vendor CLIs, so the answer is kept until Settings asks for a fresh one. */
  let hostsSeen: ReturnType<typeof hostStatus> | null = null
  handle(IPC.hostingStatus, async (_e, fresh?: boolean) => {
    if (hostsSeen && !fresh) return hostsSeen
    const hosts = await (hostsSeen = hostStatus())
    store.db.kvSet('hostingConnected', JSON.stringify(hosts.filter((h) => h.connected).map((h) => h.id)))
    return hosts
  })
  handle(IPC.hostingDeploy, async (_e, projectId: string) => {
    const project = store.project(projectId)
    if (!project) throw new Error('Project not found')
    if (store.runningJob(projectId)) throw new Error('Stop the active run before putting this online')
    if (deploying.has(projectId)) throw new Error('A deploy is already running for this project')
    deploying.add(projectId)
    try {
      const url = await deployPreview({ name: project.name, path: project.path })
      store.db.kvSet(`hostingUrl:${projectId}`, url)
      debouncedNotify()
      return url
    } finally {
      deploying.delete(projectId)
    }
  })
  handle(IPC.hostingUrl, (_e, projectId: string) => store.db.kvGet(`hostingUrl:${projectId}`) ?? '')
  handle(IPC.remoteSetEnabled, async (event, on: boolean) => {
    const session = auth.requireSession(event.sender.id)
    if (!ownsAttachedDevice(session.userId, remoteUserId)) throw new Error('Not signed in as this device\u2019s owner')
    await remote.setEnabled(on === true)
    return remote.snapshot()
  })
  handle(IPC.authRecover, (_event, email: string) => auth.recover(email))
  handle(IPC.authReset, async (event, input: { email: string; code: string; password: string }) => {
    const result = await auth.resetPassword(event.sender.id, input)
    debouncedNotify()
    return result
  })
  handle(IPC.authClear, async () => {
    remote.detach(); remoteUserId = null
    cloudSync.setSession(null)
    const signingOut = auth.signOut()
    terminals.closeAll()
    for (const owner of [...debugSessions.keys()]) stopDebug(owner)
    lsp.closeAll()
    notebooks.closeAll()
    for (const project of store.projects()) {
      orchestrator.stopRun(project.id)
      preview.stop(project.id)
    }
    for (const { win } of windows.values()) {
      if (!win.isDestroyed()) win.webContents.send(IPC.authLocked)
    }
    refreshTray()
    await signingOut
  })
  handle(IPC.snapshot, async (event) => {
    await refreshProviders()
    const win = BrowserWindow.fromWebContents(event.sender)
    // snapshotFor (not store.snapshot) so the mcpPlaintext flag is set on the
    // initial full snapshot too, not only on later patch events.
    return snapshotFor(win ? windowProject(win) : store.activeProjectId())
  })

  handle(IPC.testEngine, async (_e, engine: EngineKind, model: string, endpoint: string) => {
    const result = await testEngine(engine, model, endpoint, creds)
    await refreshProviders()
    debouncedNotify()
    return result
  })

  handle(IPC.createProject, async (event, input: { name: string; path: string; description: string; template?: TemplateId; clientId?: string | null }) => {
    let path = input.path.trim() || freeFolder(join(app.getPath('home'), 'Ventriee Projects'), input.name, existsSync)
    if (isTooBroad(path, (['home', 'desktop', 'documents', 'downloads'] as const).map((name) => app.getPath(name)))) {
      const own = join(path, folderName(input.name))
      const options = {
        type: 'warning' as const, buttons: ['Make a new folder', 'Use it anyway', 'Cancel'], defaultId: 0, cancelId: 2,
        message: 'This folder holds your other files',
        detail: `Agents can read and change everything in ${path}. Ventriee can make a folder just for this project instead:\n${own}`
      }
      const parent = BrowserWindow.fromWebContents(event.sender)
      const { response } = await (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options))
      if (response === 2) throw new Error('No project was made. Pick another folder to start.')
      if (response === 0) path = own
    }
    if (!existsSync(path)) mkdirSync(path, { recursive: true })
    const empty = !readdirSync(path).length
    const brief = applyTemplate(path, input.template ?? 'empty')
    if (empty) await new WorktreeService(app.getPath('userData')).start(path).catch((error) => console.error('Git was not started for the new project:', (error as Error).message))
    const description = [input.description?.trim(), brief].filter(Boolean).join('\n\n')
    // A project made while an org workspace is active belongs to that org and sees its memory.
    const orgId = auth.session(event.sender.id)?.activeOrgId ?? null
    const project = store.createProject({ name: input.name.trim() || 'Untitled project', path, description, clientId: input.clientId ?? null, orgId })
    store.setActiveProject(project.id)
    // The window that created it switches to it; other windows keep theirs.
    const entry = windows.get(event.sender.id)
    if (entry) entry.projectId = project.id
    activateProject(project)
    await refreshProviders()
    debouncedNotify()
    return project
  })

  handle(IPC.pickFolder, async (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showOpenDialog(parent ?? undefined!, { properties: ['openDirectory', 'createDirectory'] })
    return result.canceled ? null : result.filePaths[0] ?? null
  })

  handle(IPC.pickImage, async (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showOpenDialog(parent ?? undefined!, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] }] })
    const file = result.canceled ? null : result.filePaths[0] ?? null
    if (!file) return null
    if (statSync(file).size > 10_000_000) throw new Error('That image is larger than 10 MB; pick a smaller one.')
    if (!allowedBackgroundExt(file)) throw new Error('That file is not a supported image type.')
    // Copy to <userData>/backgrounds and return a small URL; the old data-URL
    // approach pushed up to 10 MB into every IPC snapshot.
    return copyBackgroundFile(app.getPath('userData'), file)
  })

  handle(IPC.cloneProject, async (event, input: { url: string; parent: string }) => {
    const url = input.url.trim()
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && !/^git@/.test(url)) throw new Error('That does not look like a git repository URL.')
    const parent = input.parent.trim()
    if (!parent) throw new Error('Pick a folder to clone the repository into.')
    if (!existsSync(parent)) mkdirSync(parent, { recursive: true })
    const name = (url.replace(/\/$/, '').split('/').pop() || 'repo').replace(/\.git$/, '').replace(/[^A-Za-z0-9._-]/g, '_')
    const dest = join(parent, name)
    // The folder name comes from the URL, so refuse anything that would land outside the chosen parent.
    if (!name || name === '.' || name === '..' || !isInside(parent, dest) || dest === resolve(parent)) throw new Error('That repository URL does not give a usable folder name.')
    await new Promise<void>((resolve, reject) => {
      execFile('git', ['clone', '--depth', '1', '--', url, dest], { windowsHide: true, timeout: 300_000 }, (err, _out, stderr) => {
        if (err) reject(new Error(`git clone failed: ${String(stderr || err.message).trim().split('\n').at(-1)}`))
        else resolve()
      })
    })
    const orgId = auth.session(event.sender.id)?.activeOrgId ?? null
    const project = store.createProject({ name, path: dest, description: `Cloned from ${url}`, clientId: null, orgId })
    store.setActiveProject(project.id)
    const entry = windows.get(event.sender.id)
    if (entry) entry.projectId = project.id
    activateProject(project)
    await refreshProviders()
    debouncedNotify()
    return project
  })

  handle(IPC.selectProject, async (event, id: string) => {
    store.setActiveProject(id)
    // The window that asked switches project; other windows keep theirs.
    const win = BrowserWindow.fromWebContents(event.sender)
    const entry = win ? windows.get(win.webContents.id) : null
    if (entry) entry.projectId = id
    const project = store.project(id)
    if (project) activateProject(project)
    debouncedNotify()
  })

  handle(IPC.openProjectWindow, async (_e, projectId: string) => {
    const project = projectFor(projectId)
    activateProject(project)
    createWindow(projectId)
    debouncedNotify()
  })

  handle(IPC.updateProject, async (event, id: string, patch: Partial<Project>) => {
    // A project can join only the org this window is signed into (or leave to personal).
    if (patch.orgId && patch.orgId !== auth.session(event.sender.id)?.activeOrgId) throw new Error('Switch to that organization first')
    store.updateProject(id, patch)
    const project = store.project(id)
    if (project && 'orgId' in patch) memory.bootstrap(project)
    debouncedNotify()
  })

  handle(IPC.deleteProject, async (_e, id: string) => {
    store.deleteProject(id)
    memory.archive(id)
    debouncedNotify()
  })

  handle(IPC.createAgent, async (_e, input: CreateAgentInput) => {
    const agents = store.agents(input.projectId)
    const agent = {
      ...input,
      id: newId('agt'),
      endpoint: input.endpoint || defaultEndpoint(input.engine),
      skills: input.skills ?? [],
      mcpServers: input.mcpServers ?? [],
      concurrency: 1,
      desk: agents.length,
      enabled: true,
      status: 'idle' as const,
      currentTaskId: null,
      lastError: null,
      createdAt: Date.now()
    }
    store.insertAgent(agent)
    memory.bootstrapAgent(agent, store.project(input.projectId) ?? null)
    debouncedNotify()
    return agent
  })

  handle(IPC.updateAgent, async (_e, id: string, patch: Partial<Agent>) => {
    store.updateAgent(id, patch)
    debouncedNotify()
    return store.agent(id)
  })

  handle(IPC.deleteAgent, async (_e, id: string) => {
    orchestrator.stopAgent(id)
    store.deleteAgent(id)
    memory.deleteFilesFor(join('agents', id))
    debouncedNotify()
  })

  handle(IPC.duplicateAgent, async (_e, id: string) => {
    const source = store.agent(id)
    if (!source) throw new Error('Worker not found')
    const agents = store.agents(source.projectId)
    const copy = { ...source, id: newId('agt'), name: `${source.name} II`, desk: agents.length, status: 'idle' as const }
    store.insertAgent(copy)
    memory.bootstrapAgent(copy, store.project(source.projectId) ?? null)
    debouncedNotify()
    return copy
  })

  handle(IPC.screenshots, (event, id: string) => recentScreenshots(projectRoot(event, id)))
  handle(IPC.attachmentSave, (event, id: string, name: string, data: Uint8Array) => saveAttachment(projectRoot(event, id), name, data))
  handle(IPC.documentText, (_e, name: string, data: Uint8Array) => documentText(name, data))
  handle(IPC.clarifyBrief, async (_e, input: { projectId: string; brief: string }) => {
    await refreshProviders()
    return orchestrator.clarify(input.projectId, input.brief)
  })
  handle(IPC.prepGet, (_e, projectId: string) => prepare.get(String(projectId)))
  handle(IPC.prepAnalyze, (_e, input: { projectId: string; idea: string; answers?: Record<string, string> }) => {
    if (!store.project(input.projectId)) throw new Error('Project not found')
    return prepare.analyze(input.projectId, String(input.idea ?? ''), input.answers && typeof input.answers === 'object' ? input.answers : {})
  })
  handle(IPC.prepChoose, (_e, input: { projectId: string; layer: string; optionId: string }) =>
    prepare.choose(String(input.projectId), String(input.layer) as Parameters<PrepareService['choose']>[1], String(input.optionId)))
  handle(IPC.prepApprove, (_e, projectId: string) => {
    const state = prepare.approve(String(projectId))
    // The approved stack goes into the project's decision log, pinned, so every later plan sees it.
    memory.appendDecision(state.projectId, `Approved stack: ${state.recommendation.layers.map((l) => `${l.layer} ${l.pick.name}`).join(', ')}. Requirements in docs/ventriee/prd.md.`)
    return state
  })
  handle(IPC.prepDiscover, (_e, projectId: string) => prepare.discover(String(projectId)))
  handle(IPC.prepInstall, async (_e, input: { projectId: string; refs: string[] }) => {
    const state = await prepare.install(String(input.projectId), Array.isArray(input.refs) ? input.refs.map(String) : [])
    debouncedNotify()
    return state
  })
  handle(IPC.prepCheckResources, (_e, projectId: string) => prepare.checkResources(String(projectId)))
  handle(IPC.startRun, async (_e, input: StartRunInput) => {
    await refreshProviders()
    const project = store.project(input.projectId)
    if (project) preview.rescan(project)
    const jobId = await orchestrator.startRun(input.projectId, foldClarifications(input.instruction, input.clarifications), project ? attachmentPaths(project.path, input.attachments) : [], input.profile)
    debouncedNotify()
    return { jobId }
  })

  handle(IPC.previewStart, async (_e, projectId: string) => {
    const project = projectFor(projectId)
    // The owner clicked Start: from now on this project's dev script may auto-start
    // on open. Until this kv flag exists, rescan shows the manual state instead.
    store.db.kvSet(`preview:autoapproved:${projectId}`, '1')
    const state = await preview.start(project)
    debouncedNotify()
    return state
  })

  handle(IPC.previewInstall, async (_e, projectId: string) => {
    const project = projectFor(projectId)
    const state = await preview.install(project)
    debouncedNotify()
    return state
  })

  handle(IPC.previewStop, async (_e, projectId: string) => {
    preview.stop(projectId)
    debouncedNotify()
    const project = store.project(projectId)
    return project ? preview.stateForProject(project) : preview.get(projectId)
  })

  handle(IPC.previewRefresh, async (_e, projectId: string) => {
    const project = projectFor(projectId)
    preview.rescan(project)
    const state = preview.stateForProject(project)
    debouncedNotify()
    return state
  })

  handle(IPC.previewArtifact, async (_e, projectId: string, path: string) => {
    const project = projectFor(projectId)
    return preview.readArtifact(project, path)
  })

  handle(IPC.previewApiRequest, async (_e, input: {
    baseUrl: string
    method: string
    path: string
    body?: string
    timeoutMs?: number
  }) => {
    const method = String(input.method ?? 'GET').toUpperCase()
    const url = `${input.baseUrl.replace(/\/+$/, '')}/${String(input.path ?? '').replace(/^\/+/, '')}`
    // Only loopback targets: the preview harness must not be usable as a proxy
    // to arbitrary internet hosts from the renderer.
    if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?/i.test(url)) {
      return { ok: false, error: 'Only loopback preview URLs are allowed' }
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 15000)
    try {
      const res = await fetch(url, {
        method,
        signal: controller.signal,
        headers: input.body ? { 'content-type': 'application/json' } : undefined,
        body: input.body ? input.body : undefined
      })
      const text = await res.text()
      return {
        ok: true,
        status: res.status,
        statusText: res.statusText,
        contentType: res.headers.get('content-type') ?? '',
        body: text.slice(0, 200_000)
      }
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    } finally {
      clearTimeout(timer)
    }
  })

  // Autopilot (R12): one message runs the whole pre-build chain. Named steps first, so the
  // IPC handlers and the sequencer call exactly the same functions.
  const autopilotClarify = (projectId: string, brief: string) => orchestrator.clarify(projectId, brief)
  const autopilotCreatePrompt = async (projectId: string, choice: { engine: EngineKind; model: string; endpoint: string }) => {
    const project = projectFor(projectId)
    const doc = await planning.createPrompt(project, choice)
    debouncedNotify()
    return doc
  }
  const autopilotEnhance = async (projectId: string, promptId: string, choice: { engine: EngineKind; model: string; endpoint: string }) => {
    const project = projectFor(projectId)
    const s = store.settings()
    const optimizer = s.optimizerModel ? { engine: s.optimizerEngine, model: s.optimizerModel, endpoint: s.optimizerEndpoint } : choice
    const doc = await planning.enhancePrompt(project, promptId, optimizer)
    debouncedNotify()
    return doc
  }
  const autopilotAssign = async (projectId: string, promptId: string) => {
    // The planner's own build path: it splits the brief, picks roles and models, forecasts
    // the cost and refuses over budget before anything is queued.
    const result = await orchestrator.assignPrompt({ projectId, promptId, mode: 'orchestrator' })
    debouncedNotify()
    return result
  }

  /** The brief autopilot plans from: what the owner just said, plus the earlier ask so a short follow-up still has a subject. */
  const autopilotBrief = (projectId: string, text: string): string => {
    const said = text.trim()
    const earlier = store.chatMessages(projectId).filter((m) => m.role === 'owner' && m.content.trim() && m.content.trim() !== said)
    const first = earlier[0]
    return first ? `${said}\n\nAsked earlier: ${first.content.slice(0, 600)}` : said
  }

  handle(IPC.autopilotRun, async (_e, input: { projectId: string; text: string; engine: EngineKind; model: string; endpoint: string; confirmed?: boolean; answers?: Clarification[] }): Promise<AutopilotView> => {
    const project = projectFor(input.projectId)
    // A question is answered in the chat; it is not a build request, so nothing is planned.
    const answers = Array.isArray(input.answers) ? input.answers.slice(0, 5).map((a) => ({ question: String(a?.question ?? '').slice(0, 300), answer: String(a?.answer ?? '').slice(0, 300).trim() || 'You decide.' })) : null
    const intent = answers || input.confirmed ? 'feature' : guessIntent(input.text)
    if (autopilotAction(intent) === 'skip') return { reason: 'skipped', line: '', questions: [], brief: '' }
    capCheck(project.id)
    await refreshProviders()
    // A report of something broken is planned for repair, not for a second build of it.
    const brief = autopilotAction(intent) === 'fix' ? `${autopilotBrief(project.id, input.text)}\n\nWhat to do: fix the reported problem in the existing project. Do not rebuild it.` : autopilotBrief(project.id, input.text)
    // The brief is written from the conversation, so the answers have to be in it.
    if (answers?.length) {
      store.addChatMessage({ projectId: project.id, conversationId: store.conversation(project.id).id, role: 'owner', content: answers.map((a) => `${a.question}\n${a.answer}`).join('\n\n'), model: '', status: 'done' })
      debouncedNotify()
    }
    let taskCount = 0
    const result = await runAutopilot<PromptDoc>(
      {
        // Someone in Simple mode asking for a change to what is already built gets the change, not another round of questions.
        clarify: async () => answers || (store.settings().simpleMode && store.tasks(project.id).length) ? [] : autopilotClarify(project.id, brief),
        createPrompt: () => autopilotCreatePrompt(project.id, input),
        enhance: (doc) => autopilotEnhance(project.id, doc.id, input),
        assign: async (doc) => {
          taskCount = (await autopilotAssign(project.id, doc.id)).taskCount
          return doc
        },
        report: () => debouncedNotify()
      },
      { brief }
    )
    const line = autopilotLine(result)
    if (result.reason === 'questions') return { reason: 'questions', line, questions: result.questions, brief }
    if (result.reason === 'error') return { reason: 'error', line, detail: result.error, questions: [], brief }
    return { reason: 'done', line, questions: [], brief, taskCount }
  })

  handle(IPC.stopRun, async (_e, projectId: string) => {
    orchestrator.stopRun(projectId)
    debouncedNotify()
  })

  handle(IPC.resumeRun, async (_e, projectId: string) => {
    capCheck(projectId)
    await refreshProviders()
    const left = orchestrator.resumeRun(projectId)
    debouncedNotify()
    return left
  })

  handle(IPC.approveTask, async (_e, taskId: string) => {
    orchestrator.approveTask(taskId)
    debouncedNotify()
  })

  handle(IPC.rejectTask, async (_e, taskId: string, reason: string) => {
    orchestrator.rejectTask(taskId, reason)
    debouncedNotify()
  })

  handle(IPC.retryTask, async (_e, taskId: string) => {
    orchestrator.retryTask(taskId)
    debouncedNotify()
  })

  handle(IPC.deleteTask, async (_e, taskId: string) => {
    const task = store.task(taskId)
    if (!task) return
    // Refuse to delete a task that is actively running.
    if (task.status === 'running') throw new Error('Stop the worker before deleting a running task')
    store.deleteTask(taskId)
    debouncedNotify()
  })

  handle(IPC.stopAgent, async (_e, agentId: string) => {
    orchestrator.stopAgent(agentId)
    debouncedNotify()
  })

  handle(IPC.pauseAgent, async (_e, agentId: string) => {
    orchestrator.pauseAgent(agentId)
    debouncedNotify()
  })

  handle(IPC.resumeAgent, async (_e, agentId: string) => {
    orchestrator.resumeAgent(agentId)
    debouncedNotify()
  })

  handle(IPC.instructAgent, async (_e, agentId: string, text: string) => {
    await orchestrator.instruct(agentId, text)
    debouncedNotify()
  })

  handle(IPC.saveMemory, async (event, input: Partial<MemoryDoc> & { path: string; title: string; body: string }) => {
    // Org docs take the org from the signed-in session, never from the renderer.
    if (input.scope === 'org') {
      const orgId = auth.session(event.sender.id)?.activeOrgId
      if (!orgId) throw new Error('Switch to an organization workspace to save organization memory')
      const existing = input.id ? store.memory(input.id) : undefined
      if (existing && existing.orgId !== orgId) throw new Error('This memory belongs to another organization')
      if (input.path.includes('..')) throw new Error('Memory paths cannot contain ..')
      input = { ...input, orgId, projectId: null, path: existing?.path ?? `orgs/${orgId}/${input.path.replace(/^orgs\/[^/]+\//, '')}` }
    }
    const doc = memory.save({ ...input, source: 'owner' })
    debouncedNotify()
    return doc
  })

  handle(IPC.memoryVersions, async (_e, id: string) => store.memoryVersions(String(id)))

  handle(IPC.restoreMemoryVersion, async (_e, versionId: string) => {
    const version = store.memoryVersion(String(versionId))
    const doc = version ? store.memory(version.memoryId) : undefined
    if (!version || !doc) throw new Error('That version no longer exists')
    const restored = memory.save({ ...doc, title: version.title, body: version.body, source: `owner:restore ${new Date(version.createdAt).toISOString().slice(0, 16)}` })
    debouncedNotify()
    return restored
  })

  handle(IPC.deleteMemory, async (_e, id: string) => {
    const doc = store.memory(id)
    store.deleteMemory(id)
    if (doc) memory.deleteFilesFor(doc.path)
    debouncedNotify()
  })

  handle(IPC.pinMemory, async (_e, id: string) => {
    const doc = store.memory(id)
    if (!doc) return
    memory.save({ ...doc, pinned: !doc.pinned })
    debouncedNotify()
  })

  handle(IPC.searchMemory, async (event, query: string) => {
    const active = projectOf(event)
    const local = store.searchMemory(query, active)
    if (local.length) return local
    return memory.retrieve(active ?? '', query, 8, true)
  })

  handle(IPC.importSkill, async (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showOpenDialog(parent ?? undefined!, { properties: ['openDirectory'] })
    if (result.canceled || !result.filePaths[0]) return null
    const installed = await skills.vetImport(skills.installFrom(result.filePaths[0]))
    if (!installed.skill && !installed.removed) throw new Error('That folder has no SKILL.md')
    debouncedNotify()
    return { skill: installed.skill, report: installed.report, removed: installed.removed }
  })

  handle(IPC.toggleSkill, async (_e, id: string) => {
    const skill = skills.scan().find((s) => s.id === id)
    if (!skill) return
    if (!skill.enabled && skill.scan?.recommendation === 'DO NOT INSTALL') throw new Error(`"${skill.name}" is blocked by the skill security scan (${skill.scan.findings[0]?.title ?? 'serious findings'}). Fix it and rescan.`)
    store.setSkillEnabled(id, !skill.enabled)
    debouncedNotify()
  })

  handle(IPC.refreshSkills, async () => {
    const list = skills.scan()
    debouncedNotify()
    return list
  })
  handle(IPC.skillRead, (_e, id: string) => {
    const sk = store.skills().find((s) => s.id === id)
    if (!sk?.path) throw new Error('Skill not found')
    const mdPath = join(sk.path, 'SKILL.md')
    return readFileSync(mdPath, 'utf8')
  })
  handle(IPC.skillWrite, (_e, id: string, content: string) => {
    const sk = store.skills().find((s) => s.id === id)
    if (!sk?.path) throw new Error('Skill not found')
    const mdPath = join(sk.path, 'SKILL.md')
    writeFileSync(mdPath, content, 'utf8')
    skills.scan()
    debouncedNotify()
  })
  handle(IPC.skillInstallUrl, async (_e, url: string) => {
    const result = await skills.installFromUrl(String(url))
    debouncedNotify()
    return result
  })
  handle(IPC.mcpToolCalls, (_e, sessionId: string) => store.mcpToolCalls(sessionId))

  handle(IPC.saveSettings, async (_e, patch: Partial<AppSettings>) => {
    if (patch && 'mcpServers' in patch) {
      // env/header values are peeled off into the encrypted store; the settings
      // blob keeps only the non-secret shape.
      const { public: pub, secrets } = splitMcpServers(validMcpServers(patch.mcpServers))
      const kept = mcpSecrets.get()
      const merged = { ...kept, ...secrets }
      // Prune sealed entries whose server no longer exists in the settings blob.
      const names = new Set(pub.map((s) => s.name))
      mcpSecrets.set(Object.fromEntries(Object.entries(merged).filter(([n]) => names.has(n))))
      patch = { ...patch, mcpServers: pub }
    }
    if (patch && 'accent' in patch) patch = { ...patch, accent: normaliseAccent(patch.accent) }
    if (patch && 'uiScale' in patch) patch = { ...patch, uiScale: normaliseScale(patch.uiScale) }
    for (const key of ['dailyBudgetUsd', 'projectBudgetUsd'] as const) if (patch && key in patch) patch = { ...patch, [key]: Math.min(100_000, Math.max(0, Number(patch[key]) || 0)) }
    const before = store.settings().companyPack
    const next = store.saveSettings(patch)
    if (patch && 'uiScale' in patch) applyScale()
    if (patch?.planWhenFreeOut) orchestrator.wakeResting()
    // A preset (non-image) background means the copied custom image is no longer
    // wanted; drop it so the backgrounds folder does not grow.
    if ('background' in patch && !String(patch.background).startsWith('image:')) clearBackgroundFiles(app.getPath('userData'))
    debouncedNotify()
    // a new pack address installs right away, so a wrong address or missing access shows up here
    if (next.companyPack.trim() && next.companyPack !== before) { await plugins.syncPack(next.companyPack); skills.scan(); debouncedNotify() }
    return next
  })

  handle(IPC.saveCredential, async (event, engine: EngineKind, value: string) => {
    creds.set(engine, value.trim())
    await refreshProviders()
    // A new key can unlock models, so rediscover before the picker is opened again.
    await refreshModels(projectOf(event))
    debouncedNotify()
  })

  handle(IPC.clearCredential, async (event, engine: EngineKind) => {
    creds.clear(engine)
    await refreshProviders()
    await refreshModels(projectOf(event))
    debouncedNotify()
  })

  handle(IPC.credentials, async () => creds.list())

  handle(IPC.addAutomation, async (_e, input: { projectId: string; name: string; instruction: string; intervalMinutes: number }) => {
    const interval = Math.max(5, Math.round(input.intervalMinutes))
    const automation = {
      id: newId('aut'),
      projectId: input.projectId,
      name: input.name,
      instruction: input.instruction,
      intervalMinutes: interval,
      enabled: true,
      lastRunAt: null,
      nextRunAt: Date.now() + interval * 60_000
    }
    store.addAutomation(automation)
    debouncedNotify()
    return automation
  })

  handle(IPC.toggleAutomation, async (_e, id: string) => {
    const current = store.automations().find((a) => a.id === id)
    if (!current) return
    store.updateAutomation(id, {
      enabled: !current.enabled,
      nextRunAt: !current.enabled ? Date.now() + current.intervalMinutes * 60_000 : null
    })
    debouncedNotify()
  })

  handle(IPC.deleteAutomation, async (_e, id: string) => {
    store.deleteAutomation(id)
    debouncedNotify()
  })

  handle(IPC.openPath, async (_e, path: string) => {
    if (!isSafePath(path)) throw new Error('Path is outside the permitted workspace')
    await shell.openPath(path)
  })

  handle(IPC.openExternal, async (_e, url: string) => {
    if (!/^https?:\/\//.test(url)) throw new Error('Only http(s) links can be opened')
    await shell.openExternal(url)
  })

  handle(IPC.revealFile, async (_e, path: string) => {
    if (!isSafePath(path)) throw new Error('Path is outside the permitted workspace')
    shell.showItemInFolder(path)
  })

  // ---------------------------------------------------------------- planning
  handle(IPC.chatSessionNew, (_e, projectId: string) => {
    projectFor(projectId)
    store.createConversation(projectId)
    debouncedNotify()
  })
  handle(IPC.chatSessionSelect, (_e, projectId: string, conversationId: string) => {
    store.setActiveConversation(projectId, conversationId)
    debouncedNotify()
  })
  handle(IPC.chatBranch, (_e, projectId: string, messageId: string) => {
    projectFor(projectId)
    const branched = store.branchConversation(projectId, messageId)
    debouncedNotify()
    return branched
  })
  handle(IPC.chatTemplateSave, (_e, input: { id?: string; name: string; content: string }) => {
    const saved = store.saveChatTemplate(input)
    debouncedNotify()
    return saved
  })
  handle(IPC.chatTemplateDelete, (_e, id: string) => {
    store.deleteChatTemplate(String(id))
    debouncedNotify()
  })
  handle(IPC.chatExport, async (event, projectId: string, conversationId?: string) => {
    projectFor(projectId)
    const { title, messages } = store.exportConversation(projectId, typeof conversationId === 'string' ? conversationId : undefined)
    if (!messages.length) throw new Error('This session has no messages to export yet')
    const parent = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showSaveDialog(parent ?? undefined!, {
      defaultPath: `${title.replace(/[^\w-]+/g, '-') || 'session'}.md`,
      filters: [{ name: 'Markdown transcript', extensions: ['md'] }]
    })
    if (result.canceled || !result.filePath) return null
    writeFileSync(result.filePath, chatTranscriptMarkdown(title, messages))
    return result.filePath
  })
  handle(IPC.chatSend, async (_e, input: { projectId: string; text: string; engine: EngineKind; model: string; endpoint: string; images?: string[]; replaceFrom?: string }) => {
    const project = projectFor(input.projectId)
    capCheck(project.id)
    const result = await planning.sendChat(project, input.text, input, attachmentPaths(project.path, input.images), typeof input.replaceFrom === 'string' ? input.replaceFrom : undefined)
    debouncedNotify()
    return result.assistant
  })

  handle(IPC.promptCreate, async (_e, input: { projectId: string; engine: EngineKind; model: string; endpoint: string }) => {
    const project = projectFor(input.projectId)
    const doc = await planning.createPrompt(project, input)
    debouncedNotify()
    return doc
  })

  handle(IPC.promptEnhance, async (_e, input: { projectId: string; promptId: string; engine: EngineKind; model: string; endpoint: string }) => {
    const project = projectFor(input.projectId)
    const s = store.settings()
    const optimizer = s.optimizerModel ? { engine: s.optimizerEngine, model: s.optimizerModel, endpoint: s.optimizerEndpoint } : input
    const doc = await planning.enhancePrompt(project, input.promptId, optimizer)
    debouncedNotify()
    return doc
  })

  handle(IPC.promptSave, async (_e, input: { projectId: string; promptId: string; body: string; source: 'edited' | 'restored' }) => {
    const project = projectFor(input.projectId)
    if (!input.body.trim()) throw new Error('A prompt cannot be saved empty')
    const doc = planning.savePromptEdit(project, { id: input.promptId, body: input.body, source: input.source })
    debouncedNotify()
    return doc
  })

  handle(IPC.assignPrompt, async (_e, input: AssignPromptInput) => {
    const result = await orchestrator.assignPrompt(input)
    debouncedNotify()
    return result
  })

  // Pre-dispatch forecast: read-only, so the plan card can show the number and
  // the refusal before the owner commits. The dispatch path re-costs it anyway.
  handle(IPC.costForecast, (_e, projectId: string, roles: string[]) => {
    const project = store.project(String(projectId))
    if (!project) throw new Error('Open a project before forecasting its cost')
    return orchestrator.costForecast(project.id, Array.isArray(roles) ? roles.map(String) : [])
  })

  /**
   * Advisor side-chat: answers on the planner engine, with a summary of the
   * current project so it can give concrete improvement advice.
   */
  handle(IPC.chatAdvisor, async (_e, input: { projectId: string; text: string; history?: Array<{ role: 'user' | 'assistant'; text: string }>; images?: string[] }) => {
    const project = projectFor(input.projectId)
    const tasks = store.tasks(project.id).slice(-12).map((t) => `- [${t.status}] ${t.title} (${t.role}${t.attempts ? `, attempt ${t.attempts}` : ''})`)
    const latestPrompt = store.prompts(project.id).at(-1)
    const job = store.runningJob(project.id)
    const system = `You are the side chat inside Ventriee, a local multi-agent AI studio. The owner can talk to you about anything: what to build or do next, ideas, how something works, or general questions. You also know the state of their current project "${project.name}" (${project.description || 'no description'}) and can advise on prompts, splitting tasks, choosing models or reading failures. Be concrete and brief. You cannot start work or change files; say so if asked. Do not invent credentials or claim things ran that did not.

Current project state:
- Active run: ${job ? 'running' : 'none'}
- Tasks:${tasks.length ? '\n' + tasks.join('\n') : ' none yet'}
- Latest prompt revision: ${latestPrompt ? `"${latestPrompt.title}" (v${latestPrompt.version})` : 'none'}

Answer the owner's question directly.`
    const settings = store.settings()
    const result = await askAny(
      { engine: settings.plannerEngine, model: settings.plannerModel, endpoint: settings.plannerEndpoint },
      {
        system,
        prompt: [...(Array.isArray(input.history) ? input.history.slice(-12) : []).map((m) => `${m.role === 'user' ? 'Owner' : 'You'}: ${String(m.text).slice(0, 4000)}`), `Owner: ${input.text}`].join('\n\n') + '\n\nReply to the Owner\'s last message.',
        cwd: project.path,
        maxTokens: 8000,
        timeoutMs: 120_000,
        reasoning: 'auto',
        images: attachmentPaths(project.path, input.images)
      }
    )
    if (!result.ok) throw new Error(plainFailure(result.error))
    return { reply: result.text, model: result.used.model || 'default' }
  })

  handle(IPC.modelsDiscover, async (_e, projectId: string | null) => {
    return refreshModels(projectId ?? store.activeProjectId())
  })

  handle(IPC.modelPrefs, async (_e, patch: Partial<ModelPrefs>) => {
    const next = store.saveModelPrefs(patch)
    debouncedNotify()
    return next
  })

  handle(IPC.addProvider, async (_e, input: {
    label: string
    kind: 'openai' | 'anthropic' | 'gemini'
    engine: EngineKind
    baseUrl: string
    apiKey: string
    models: string[]
  }) => {
    const label = input.label.trim()
    if (!label) throw new Error('Give the provider a name')
    const config: ProviderConfig = {
      id: newId('prv'),
      label,
      kind: input.kind,
      engine: input.engine,
      baseUrl: input.baseUrl.trim() || defaultEndpoint(input.engine),
      models: input.models,
      createdAt: Date.now()
    }
    store.addProvider(config)
    // The key is stored under the provider id and never returned to the renderer.
    if (input.apiKey.trim()) {
      creds.setKey(`cred:provider:${config.id}`, input.apiKey.trim())
      // Back-compat for a single provider: seed the shared engine slot only when
      // it is empty, so two providers on the same engine never clobber each
      // other's key. Resolution prefers the per-provider key anyway.
      if (!creds.get(config.engine)) creds.set(config.engine, input.apiKey.trim())
    }
    await refreshProviders()
    await refreshModels(store.activeProjectId())
    debouncedNotify()
    return config
  })

  handle(IPC.updateProvider, async (_e, id: string, patch: Partial<ProviderConfig> & { apiKey?: string }) => {
    const existing = store.providers().find((p) => p.id === id)
    if (!existing) throw new Error('Provider not found')
    store.updateProvider(id, patch)
    if (patch.apiKey !== undefined) {
      creds.setKey(`cred:provider:${id}`, patch.apiKey.trim())
    }
    await refreshModels(store.activeProjectId())
    debouncedNotify()
    return store.providers().find((p) => p.id === id)!
  })

  handle(IPC.deleteProvider, async (_e, id: string) => {
    store.deleteProvider(id)
    await refreshModels(store.activeProjectId())
    debouncedNotify()
  })

  handle(IPC.testProvider, async (_e, input: {
    id?: string
    engine: EngineKind
    baseUrl: string
    apiKey?: string
    model: string
  }) => {
    const key = input.apiKey?.trim() || (input.id ? creds.getKey(`cred:provider:${input.id}`) : undefined)
    const result = await planning.testProviderConfig({
      engine: input.engine,
      baseUrl: input.baseUrl,
      apiKey: key ?? undefined
    })
    return result
  })
}

/** Renderer-supplied paths must sit inside an authorized project workspace. */
function isSafePath(target: string) {
  return store.projects().some((p) => isInside(p.path, target))
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Run a saved workflow in the background, streaming node progress to every window. */
function startWorkflow(id: string, input = '', depth = 0): { runId: string; done: Promise<string | null> } {
  const wf = store.workflow(id)
  if (!wf) throw new Error('Workflow not found')
  if (workflowRuns.has(id)) throw new Error('This workflow is already running')
  if (depth > 4) throw new Error('Workflows can call each other at most 4 deep')
  const project = wf.projectId ? store.project(wf.projectId) : null
  const cwd = project?.path ?? app.getPath('home')
  const controller = new AbortController()
  const runId = newId('wfr')
  workflowRuns.set(id, controller)
  store.markWorkflowRun(id, Date.now())
  const settings = store.settings()
  const done = runWorkflow(wf, {
    runWorkflow: async (name, childInput) => {
      const target = store.workflows().find((w) => w.name.toLowerCase() === name.toLowerCase())
      if (!target) throw new Error(`No workflow named "${name}"`)
      if (target.id === id) throw new Error('A workflow cannot run itself')
      const result = await startWorkflow(target.id, childInput, depth + 1).done
      if (result === null) throw new Error(`Workflow "${target.name}" failed`)
      return result
    },
    browser: async (steps, stepInput) => {
      const r = await browser.run(steps, stepInput)
      if (!r.ok) throw new Error(r.error ?? 'The browser steps failed')
      return r.results.map((x) => x.output).join('\n')
    },
    ai: async (prompt, system) => {
      const r = await askAny({ engine: settings.plannerEngine, model: settings.plannerModel, endpoint: settings.plannerEndpoint }, { system: system || 'You are a step in an automated workflow. Answer with the result only.', prompt, cwd, maxTokens: 4000, timeoutMs: 5 * 60_000, signal: controller.signal })
      if (!r.ok) throw new Error(r.error)
      return r.text
    },
    agent: async (instruction) => {
      if (!project) throw new Error('Pick a project for this workflow to run the agent team')
      if (store.runningJob(project.id)) throw new Error(`${project.name} already has a run in progress`)
      const jobId = await orchestrator.startRun(project.id, instruction)
      debouncedNotify()
      while (store.runningJob(project.id)?.id === jobId) {
        if (controller.signal.aborted) { orchestrator.stopRun(project.id); throw new Error('Stopped') }
        await wait(3000)
      }
      const job = store.jobs(project.id).find((j) => j.id === jobId)
      if (job?.status === 'failed') throw new Error(job.error ?? 'The agent run failed')
      return `Agent run ${job?.status ?? 'ended'}: ${instruction}`
    },
    shell: (command, input, timeoutMs) => new Promise((resolve, reject) => {
      const child = exec(command, { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 10 * 1024 * 1024, env: { ...process.env, VENTRIEE_INPUT: input } }, (error, stdout, stderr) => {
        const out = `${stdout}${stderr ? `\n${stderr}` : ''}`.trim()
        if (error) reject(new Error(out.slice(-1500) || error.message))
        else resolve(out)
      })
      controller.signal.addEventListener('abort', () => child.kill(), { once: true })
    }),
    fetch: (url, init) => fetch(url, { ...init, signal: controller.signal }),
    notify: (title, body) => {
      if (Notification.isSupported()) new Notification({ title, body }).show()
      if (project) store.addEvent({ projectId: project.id, agentId: null, taskId: null, type: 'automation', message: `${title}: ${body}` })
    },
    approve: (rId, nodeId, title) => new Promise((resolve) => {
      workflowApprovals.set(`${rId}:${nodeId}`, resolve)
      if (Notification.isSupported()) new Notification({ title: 'Approval required', body: title }).show()
      sendToProject(null, IPC.workflowEvent, { workflowId: id, runId: rId, nodeId, status: 'running', output: `Waiting for approval: ${title}`, at: Date.now() })
    })
  }, (e) => sendToProject(null, IPC.workflowEvent, e), runId, controller.signal, input)
    .catch((error) => { const message = (error as Error).message; errors?.record('workflow', message); sendToProject(null, IPC.workflowEvent, { workflowId: id, runId, nodeId: null, status: 'failed', output: message, at: Date.now() }); return null })
    .finally(() => { workflowRuns.delete(id); workflowFinishedAt.set(id, Date.now()); debouncedNotify() })
  return { runId, done }
}

const WATCH_COOLDOWN_MS = 5000
const fileWatchers = new Map<string, FSWatcher>()
const workflowFinishedAt = new Map<string, number>()
/** Last seen HEAD per project and last seen job per project, so git and run triggers fire on changes only. */
const gitHeads = new Map<string, string>()
const lastJobs = new Map<string, string>()
/** Last seen GitHub PR / CI signatures per project, so GitHub triggers fire on changes only. */
const lastGithub = new Map<string, string>()
/** A hung gh call (60 s timeout) must not let ticks overlap and double-fire triggers. */
let checkEventTriggersRunning = false

/** Start, or restart, the file watchers for files-triggered workflows. */
function syncWorkflowTriggers() {
  for (const w of fileWatchers.values()) w.close()
  fileWatchers.clear()
  for (const wf of store.workflows()) {
    const trigger = triggerOf(wf)
    const project = wf.projectId ? store.project(wf.projectId) : null
    if (!wf.enabled || trigger.on !== 'files' || !project) continue
    let pending = new Set<string>()
    let timer: NodeJS.Timeout | null = null
    try {
      const watcher = watch(project.path, { recursive: true }, (_event, file) => {
        if (!file || !fileMatches(String(file), trigger.filter)) return
        // A run's own edits must not start it again.
        if (workflowRuns.has(wf.id) || Date.now() - (workflowFinishedAt.get(wf.id) ?? 0) < WATCH_COOLDOWN_MS) return
        pending.add(String(file))
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => {
          const files = [...pending].slice(0, 50).join('\n')
          pending = new Set()
          try { startWorkflow(wf.id, `Changed files:\n${files}`) } catch (error) {
            if ((error as Error).message !== 'This workflow is already running') {
              const message = (error as Error).message
              errors?.record('workflow-trigger', message)
              sendToProject(null, IPC.workflowEvent, { workflowId: wf.id, runId: null, nodeId: null, status: 'failed', output: message, at: Date.now() })
            }
          }
        }, 3000)
      })
      watcher.on('error', () => watcher.close())
      fileWatchers.set(wf.id, watcher)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      errors?.record('workflow-trigger', `Could not watch ${project.path}: ${message}`)
      sendToProject(null, IPC.workflowEvent, { workflowId: wf.id, runId: null, nodeId: null, status: 'failed', output: `File watcher could not start: ${message}`, at: Date.now() })
    }
  }
}

/** Webhook triggers: POST http://127.0.0.1:<port>/hooks/<workflow id>/<token>, body becomes the Start input. */
function startWebhookServer() {
  const limiter = createRateLimiter()
  const server = createServer((req, res) => {
    const m = /^\/hooks\/([\w-]+)\/([\w-]+)$/.exec(req.url ?? '')
    const reply = (code: number, body: object) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
    if (req.method !== 'POST' || !m || !auth.hasSession()) return reply(404, { error: 'not found' })
    // Per remote address: at most 30 POSTs per minute; prune old entries on each call.
    const remote = req.socket.remoteAddress ?? 'unknown'
    if (!limiter.allow(remote)) return reply(429, { error: 'too many requests' })
    // Short tokens are rejected without a hint, so the endpoint stays discovery-proof.
    if (m[2].length < 24) return reply(404, { error: 'not found' })
    const wf = store.workflow(m[1])
    const trigger = wf ? triggerOf(wf) : null
    const sameToken = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
    if (!wf || !wf.enabled || trigger?.on !== 'webhook' || !trigger.token || !sameToken(trigger.token, m[2])) return reply(404, { error: 'not found' })
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk: string) => { body += chunk; if (body.length > 64 * 1024) req.destroy() })
    req.on('end', () => {
      try { reply(202, { runId: startWorkflow(wf.id, body).runId }) } catch (e) {
        const message = (e as Error).message
        errors?.record('workflow-webhook', message)
        sendToProject(null, IPC.workflowEvent, { workflowId: wf.id, runId: null, nodeId: null, status: 'failed', output: message, at: Date.now() })
        reply(409, { error: message })
      }
    })
  })
  server.on('error', (e) => errors?.record('webhooks', `Workflow webhooks unavailable on port ${WEBHOOK_PORT}: ${e.message}`))
  server.listen(WEBHOOK_PORT, '127.0.0.1')
}

/** Git-commit and run-finished triggers, checked on the scheduler tick. */
async function checkEventTriggers() {
  if (checkEventTriggersRunning) return
  checkEventTriggersRunning = true
  try {
  const flows = store.workflows().filter((w) => w.enabled && w.projectId)
  const wanted = new Map<string, ReturnType<typeof triggerOf>['on'][]>()
  for (const wf of flows) wanted.set(wf.projectId!, [...(wanted.get(wf.projectId!) ?? []), triggerOf(wf).on])
  for (const [projectId, kinds] of wanted) {
    const project = store.project(projectId)
    if (!project) continue
    const fire = (kind: string, input: string) => {
      for (const wf of flows) if (wf.projectId === projectId && triggerOf(wf).on === kind && !workflowRuns.has(wf.id)) {
        try { startWorkflow(wf.id, input) } catch (error) {
          if ((error as Error).message !== 'This workflow is already running') {
            const message = (error as Error).message
            errors?.record('workflow-trigger', message)
            sendToProject(null, IPC.workflowEvent, { workflowId: wf.id, runId: null, nodeId: null, status: 'failed', output: message, at: Date.now() })
          }
        }
      }
    }
    if (kinds.includes('git')) {
      const head = await new Promise<string>((resolve) => execFile('git', ['log', '-1', '--pretty=%H %s'], { cwd: project.path, windowsHide: true }, (err, out) => resolve(err ? '' : out.trim())))
      const before = gitHeads.get(projectId)
      if (head) gitHeads.set(projectId, head)
      if (head && before !== undefined && before !== head) fire('git', `New commit: ${head}`)
    }
    if (kinds.includes('run_done') || kinds.includes('run_failed')) {
      const job = store.jobs(projectId).at(-1)
      if (!job || job.status === 'running' || job.status === 'paused') continue
      const key = `${job.id}:${job.status}`
      const before = lastJobs.get(projectId)
      lastJobs.set(projectId, key)
      if (before === undefined || before === key) continue
      if (job.status === 'failed') fire('run_failed', `Run failed: ${job.instruction}\n${job.error ?? ''}`)
      else if (job.status === 'done') fire('run_done', `Run finished: ${job.instruction}`)
    }
    if (kinds.includes('github_pr') || kinds.includes('github_ci')) {
      // One gh call per kind per tick; failures (no gh, unsigned in, no repo) resolve to '' and never fire.
      const [prs, runs] = await Promise.all([
        kinds.includes('github_pr') ? gh(project.path, ['pr', 'list', '--json', 'number,title,updatedAt', '--limit', '30']).catch(() => '') : Promise.resolve(''),
        kinds.includes('github_ci') ? gh(project.path, ['run', 'list', '--json', 'databaseId,conclusion,displayTitle', '--limit', '20']).catch(() => '') : Promise.resolve('')
      ])
      for (const [kind, payload] of [['github_pr', prs], ['github_ci', runs]] as const) {
        if (!payload) continue
        const digest = kind === 'github_pr' ? prDigest(payload) : ciDigest(payload)
        const key = `${projectId}:${kind}`
        const before = lastGithub.get(key)
        lastGithub.set(key, digest.signature)
        if (digest.signature && before !== undefined && before !== digest.signature) fire(kind, digest.input)
      }
    }
  }
  } finally { checkEventTriggersRunning = false }
}

function startScheduler() {
  if (scheduler) clearInterval(scheduler)
  scheduler = setInterval(() => {
    if (!auth.hasSession()) return
    // Jarvis: heartbeat + drain the command bus. Both no-op when the device is
    // unregistered or remote control is off. Realtime subscribe is a future upgrade.
    void remote.heartbeat(); void remote.poll()
    const now = Date.now()
    for (const automation of store.automations()) {
      if (!automation.enabled || !automation.nextRunAt || automation.nextRunAt > now) continue
      const project = store.project(automation.projectId)
      if (!project) {
        store.updateAutomation(automation.id, { enabled: false, nextRunAt: null })
        continue
      }
      if (store.runningJob(project.id)) continue
      store.updateAutomation(automation.id, {
        lastRunAt: now,
        nextRunAt: now + automation.intervalMinutes * 60_000
      })
      store.addEvent({
        projectId: project.id,
        agentId: null,
        taskId: null,
        type: 'automation',
        message: `Scheduled run started: ${automation.name}`
      })
      void orchestrator.startRun(project.id, automation.instruction).catch((error) => {
        store.addEvent({
          projectId: project.id,
          agentId: null,
          taskId: null,
          type: 'error',
          message: `Automation failed: ${(error as Error).message}`
        })
      })
    }
    for (const wf of store.workflows()) {
      if (!wf.enabled || wf.scheduleMinutes <= 0 || workflowRuns.has(wf.id)) continue
      if ((wf.lastRunAt ?? wf.createdAt) + wf.scheduleMinutes * 60_000 > now) continue
      try { startWorkflow(wf.id) } catch { /* reported through the workflow's own events */ }
    }
    void checkEventTriggers().catch(() => {})
    void remoteJobs.refreshRunning().catch(() => {})
    debouncedNotify()
  }, 30_000)
  scheduler.unref?.()
}

function bootstrapData() {
  const userData = app.getPath('userData')
  codeGraph = new CodeGraph(undefined, process.env.VENTRIEE_NO_DOWNLOADS ? undefined : new GraphifyTool(userData))
  mkdirSync(userData, { recursive: true })
  store = new Store(join(userData, 'ventriee.db'))
  creds = new Credentials(store.db)
  mcpSecrets = new SafeStorageSecrets(store.db)
  // One-time move of plaintext MCP env/header values into encrypted storage.
  // With no OS keychain the values stay plaintext (previous behaviour) and the
  // settings UI says so.
  try {
    const before = store.settings().mcpServers
    const moved = migrateMcpSecrets(before, mcpSecrets)
    mcpPlaintextFallback = moved === 0
      && before.some((s) => s.env || s.headers)
      && !safeStorage.isEncryptionAvailable()
    // The migration sealed copies of the env/header values; scrub the
    // plaintext originals out of the settings blob too, or they would sit
    // unencrypted until the next manual save.
    if (moved > 0) store.saveSettings({ mcpServers: splitMcpServers(before).public })
  } catch { mcpPlaintextFallback = !safeStorage.isEncryptionAvailable() }
  // Desktop -> cloud mirror; store writes only queue work, so nothing waits on the network.
  cloudSync = new CloudSync(store, cloud, { secrets: () => creds.secretValues().filter((v): v is string => Boolean(v)), onStatus: debouncedNotify, deviceId: () => remote.deviceId, deviceOrgId: () => remote.deviceOrgId })
  store.onChange = (kind, id) => { try { cloudSync.markDirty(kind, id) } catch (e) { errors?.record('cloud-sync', e instanceof Error ? e.message : String(e)) } }
  memory = new MemoryService(store, userData)
  skills = new SkillService(store, userData)
  const github = githubTokenSource()
  prepare = new PrepareService(store, skills, async (queries) => (await Promise.all([searchSources(queries, github.fetcher), searchCatalog(queries)])).flat())
  registry = new ResourceRegistry(store.db, skills, github.fetcher, undefined, undefined, () => (github.signedIn() ? 2_100 : 7_000))
  // Hourly; the registry itself decides when discovery (daily) or a recheck batch is due.
  const registryTick = () => { if (store.settings().resourceIntel) void registry.tick().catch((e) => console.warn('[registry]', (e as Error).message)) }
  setTimeout(registryTick, 3 * 60_000)
  registryTimer = setInterval(registryTick, 60 * 60_000)
  skills.onChange = debouncedNotify
  plugins = new PluginService(store, skills, userData, app.getVersion(), {
    // Plugin-supplied MCP env/header values get the same encrypted-at-rest
    // treatment as owner-typed ones; envOf reads them back for updates.
    seal: (servers) => {
      const { public: pub, secrets } = splitMcpServers(servers)
      mcpSecrets.set({ ...mcpSecrets.get(), ...secrets })
      return pub
    },
    envOf: (name) => mcpSecrets.get()[name]?.env
  })
  remoteJobs = new RemoteJobs(store.db)
  checkpoints = new CheckpointService(userData)
  preview = new PreviewService(debouncedNotify, (projectId) => store.db.kvGet(`preview:autoapproved:${projectId}`) === '1')
  planning = new PlanningService(
    store,
    creds,
    memory,
    debouncedNotify,
    (payload) => {
      sendToProject(payload.projectId, IPC.chatChunk, payload)
    },
    // Chat failover candidates: the same ranked router the agents use, as planner-grade work.
    () => {
      const s = store.settings()
      try {
        return routeModels({ role: 'orchestrator', models: lastModels, costPreference: s.costPreference, freeOnly: !s.allowPaidModels, privateOnly: !s.allowTrainingModels, profiles: s.modelProfiles, outcomes: store.modelOutcomeStats() })
          .map((c) => {
            const cfg = store.providers().find((p) => p.id === c.option.provider)
            return { engine: (cfg?.engine ?? c.option.provider) as EngineKind, model: c.option.model, endpoint: cfg?.baseUrl ?? '' }
          })
      } catch {
        return []
      }
    }
  )

  skills.scan()
  memory.reindex()

  const activeProject = store.activeProjectId() ? store.project(store.activeProjectId()!) : null
  memory.bootstrap(activeProject ?? null)
  if (activeProject) preview.rescan(activeProject)

  const worktrees = new WorktreeService(userData)
  // Agent and verification checks run hidden when the setting is on; the owner's own scripts stay visible.
  const agentBrowser = {
    run: (script: string) => reviewBrowser.run(script, '', { headless: store.settings().browserHeadless }),
    logs: () => reviewBrowser.logs(),
    evaluate: (code: string) => reviewBrowser.evaluate(code),
    turn: () => reviewBrowser.turn()
  }
  orchestrator = new Orchestrator({
    store,
    codeGraph,
    memory,
    creds,
    emit: bus,
    notify: debouncedNotify,
    models: () => lastModels,
    providerConfigs: () => store.providers(),
    checkpoints,
    worktrees,
    mcpConfig: (filter?: string[]) => writeMcpConfig(userData, joinMcpServers(store.settings().mcpServers, mcpSecrets.get()), filter),
    openStatic: (p) => preview.openStatic(p),
    openForReview,
    prepBlock: (id) => {
      const p = store.project(id)
      const spec = prepare.get(id)?.spec
      const query = [p?.name, p?.description, spec?.category, ...(spec?.capabilities ?? [])].filter(Boolean).join(' ')
      return [prepare.planningBlock(id), registry.planningBlock(query)].filter(Boolean).join('\n\n')
    },
    studyDesign: (idea) => studyReferences(idea, store.db),
    findSkills: (id, instruction) => prepare.autoInstall(id, instruction),
    proposeTool: (url, reason) => { registry.propose(url, reason, 'conductor') },
    previewUrl: (id) => { const p = store.project(id); const s = p ? preview.stateForProject(p) : null; return s?.status === 'ready' || s?.status === 'external' ? s.url : null },
    browser: agentBrowser,
    a11yAudit: (id, reviewUrl) => {
      if (reviewUrl) return runA11yAudit(agentBrowser, reviewUrl)
      const p = store.project(id)
      const s = p ? preview.stateForProject(p) : null
      const url = s?.status === 'ready' || s?.status === 'external' ? s.url : null
      return runA11yAudit(agentBrowser, url ?? '')
    }
  })

  // Mark anything that was mid-flight at shutdown, so the UI never shows a stale spinner.
  for (const session of store.sessions()) {
    if (session.status === 'running') {
      store.updateSession(session.id, { status: 'failed', endedAt: Date.now(), exitCode: null })
    }
  }
  for (const project of store.projects()) {
    for (const agent of store.agents(project.id)) {
      if (agent.status === 'working' || agent.status === 'waiting') {
        store.updateAgent(agent.id, { status: 'idle', currentTaskId: null })
      }
    }
    for (const task of store.tasks(project.id)) {
      // A task waiting for approval is finished work: it keeps waiting for the owner.
      if (task.status === 'running' || task.status === 'review') {
        store.updateTask(task.id, { status: 'rework', review: 'Interrupted. The app restarted mid-task; retry when ready.' })
      }
    }
    for (const job of store.jobs(project.id)) {
      if (job.status !== 'running') continue
      store.updateJob(job.id, { status: 'failed', error: 'Interrupted by app restart' })
      const left = store.tasks(project.id).filter((t) => t.status !== 'done').length
      if (left) store.addMessage({ projectId: project.id, taskId: null, sender: 'orchestrator', recipient: 'owner', type: 'note', content: `The app closed in the middle of a run. ${left} task(s) are left and finished work is kept: press Resume to carry on.`, status: 'unread' })
    }
    // Task worktrees left by a crash or quit; unmerged task branches are kept for the owner.
    void worktrees.recover(project.id, project.path).then((kept) => {
      if (kept.length) store.addMessage({ projectId: project.id, taskId: null, sender: 'orchestrator', recipient: 'owner', type: 'note', content: `Unmerged task branches from an earlier run were kept: ${kept.join(', ')}. Merge or delete them in Source Control.`, status: 'unread' })
    }, () => undefined)
  }
}

app.whenReady().then(async () => {
  // Ties the window to the installed shortcut so the taskbar shows our icon, not Electron's.
  if (process.platform === 'win32') app.setAppUserModelId('com.ventriee.studios')
  registerRendererProtocol(join(__dirname, '../renderer'), supabaseUrl, backgroundsDir(app.getPath('userData')), isDev && Boolean(process.env.ELECTRON_RENDERER_URL))
  try {
    bootstrapData()
  } catch (error) {
    // Opening the data failed (newer data, or a migration that could not finish): say so and stop before anything writes.
    const dataDir = app.getPath('userData')
    dialog.showErrorBox('Ventriee cannot open your data', `${(error as Error).message}\n\nYour data folder is ${dataDir}. Backups taken before each update are next to ventriee.db (ventriee.db.v<N>.bak).`)
    app.quit()
    return
  }
  errors = new ErrorLog(join(app.getPath('userData'), 'errors.log'), () => store.settings().errorReports, () => creds.secretValues().filter((v): v is string => Boolean(v)))
  // Observe only: these listeners record, they do not change how errors are handled.
  process.on('uncaughtExceptionMonitor', (error) => errors?.record('main', error.message, error.stack))
  // A real handler keeps the app alive: record, then offer Restart (never auto-quit).
  let crashDialogOpen = false
  process.on('uncaughtException', (error) => {
    errors?.record('main', error.message, error.stack)
    if (!app.isReady() || crashDialogOpen) return
    crashDialogOpen = true
    dialog.showMessageBox({
      type: 'error',
      title: 'Ventriee',
      message: 'Ventriee hit an unexpected error',
      detail: String(error?.message ?? error),
      buttons: ['Keep working', 'Restart'],
      cancelId: 0,
      defaultId: 0,
      noLink: true
    }).then(({ response }) => {
      crashDialogOpen = false
      if (response === 1) { app.relaunch(); app.exit(0) }
    }).catch(() => { crashDialogOpen = false })
  })
  process.on('unhandledRejection', (reason) => errors?.record('main-promise', reason instanceof Error ? reason.message : String(reason), reason instanceof Error ? reason.stack : ''))
  app.on('render-process-gone', (_e, _contents, details) => errors?.record('renderer-gone', `${details.reason} (exit ${details.exitCode})`))
  app.on('child-process-gone', (_e, details) => errors?.record('process-gone', `${details.type} ${details.reason} (exit ${details.exitCode})`))
  registerIpc()
  bus.on('output', (payload: { sessionId: string; agentId: string; taskId: string | null; chunk: string }) => {
    // Only windows showing that project need the chunk.
    const agent = store.agents().find((a) => a.id === payload.agentId)
    sendToProject(agent?.projectId ?? null, IPC.output, payload)
  })
  await refreshProviders()
  createWindow()
  // Team pack: install or update it in the background; offline or no access just keeps what is installed.
  if (store.settings().companyPack.trim()) void plugins.syncPack(store.settings().companyPack).then(() => { skills.scan(); debouncedNotify() }).catch((error: Error) => errors?.record('company-pack', error.message))
  // Discover models in the background: without this the picker stayed empty until a manual Rescan.
  void refreshModels(store.activeProjectId()).catch((error: Error) => errors?.record('models', error.message, error.stack))
  updater.start()
  createTray()
  startScheduler()
  syncWorkflowTriggers()
  startWebhookServer()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  // With a tray the app keeps running until Quit is chosen there.
  if (process.platform === 'darwin' || !quitting) return
  app.quit()
})

app.on('before-quit', () => {
  quitting = true
  terminals.closeAll()
  for (const owner of [...debugSessions.keys()]) stopDebug(owner)
  lsp.closeAll()
  notebooks.closeAll()
  tests?.stopAll()
  if (scheduler) clearInterval(scheduler)
  if (registryTimer) clearInterval(registryTimer)
  tray?.destroy()
  for (const project of store?.projects?.() ?? []) {
    orchestrator?.stopRun(project.id)
    preview?.unwatch(project.id)
  }
})

export type { SessionRecord, SkillRecord }

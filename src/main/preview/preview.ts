import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { stripVTControlCharacters } from 'node:util'
import { dirname, extname, join, normalize, relative, resolve } from 'node:path'
import { profileProject, SERVERS, type ArtifactProfile } from './artifact'
import { npm } from '../core/exec'
import { isInside } from '../core/paths'
import type { PreviewState, Project } from '../../shared/types'

const WATCH_SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '__pycache__', 'venv', '.venv', '.cache'])
const PORT_PATTERNS = [
  /https?:\/\/(?:localhost|127\.0\.0\.1):(\d{2,5})/i,
  /listening (?:on|at) (?:port )?(\d{2,5})/i,
  /port (\d{2,5})/i
]

/** Debugger and DevTools ports some dev servers print first (Cloudflare's Vite plugin prints :9229). */
const NOT_THE_APP = /debugger|inspector|devtools|chrome:\/\/|:(9229|9222)\b/i

/** The app's address in one line of dev-server output, or null when the line names none. */
export function serverUrl(printed: string): string | null {
  // Vite colours the port on its own, which hides it from every pattern below.
  const line = stripVTControlCharacters(printed)
  if (NOT_THE_APP.test(line)) return null
  for (const pattern of PORT_PATTERNS) {
    const match = pattern.exec(line)
    if (match) return /https?:\/\/(?:localhost|127\.0\.0\.1):\d{2,5}/i.exec(line)?.[0] ?? `http://localhost:${match[1]}`
  }
  return null
}

export interface ReviewServer { url: string; close: () => Promise<void> }
/** The app was started and ended with an error: a fault in the work, unlike an app that has nothing to show. */
export interface ReviewCrash { crash: string }

/**
 * Run the app from a task's worktree for as long as a review looks at it, or say why it cannot be
 * shown. The checks already ran this project's scripts there; the owner's own preview still waits
 * for their first Start.
 */
export async function openForReview(root: string, timeoutMs = 60_000): Promise<ReviewServer | ReviewCrash | string> {
  const { kind, runCommand } = profileProject(root)
  let pkg: { scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> } = {}
  try { pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) } catch { /* no manifest: nothing to run */ }
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }
  if ((kind !== 'web' && kind !== 'node') || !runCommand) return 'the project has no page to serve'
  if (['electron', 'expo', 'react-native'].some((name) => name in deps)) return 'it opens in its own window, not in a browser'
  // With its own API server, the dev script often serves the pages alone and every request on them fails.
  const command = pkg.scripts?.start && SERVERS.some((name) => name in deps) ? 'npm run start' : runCommand
  // The copy has no local database (Git ignores it), so nobody could sign in: load the project's own demo data.
  // A failure shows in the review itself; an app that needs no data still opens.
  const seed = ['seed', 'db:seed'].find((name) => pkg.scripts?.[name])
  if (seed) await npm(['run', seed], root, 60_000)
  const port = await freePort()
  // Vite's colour library reads FORCE_COLOR=0 as "on", so NO_COLOR has to be there as well.
  const child = shellRun(command, root, { ...process.env, PORT: String(port), BROWSER: 'none', CI: '0', NO_COLOR: '1', FORCE_COLOR: '0' }, true)
  let ended = false
  let failed = false
  let log = ''
  let url: string | null = null
  const over = new Promise<void>((done) => { const end = () => { ended = true; done() }; child.on('close', (code) => { failed = Boolean(code); end() }); child.on('error', (error) => { log += error.message; end() }) })
  const read = (chunk: Buffer) => {
    log = (log + String(chunk)).slice(-4000)
    if (!url) for (const line of log.split(/\r?\n/)) if ((url = serverUrl(line))) break
  }
  child.stdout?.on('data', read)
  child.stderr?.on('data', read)
  const close = async () => {
    if (ended) return
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }).on('error', () => undefined)
    else try { process.kill(-child.pid!, 'SIGKILL') } catch { child.kill('SIGKILL') }
    await Promise.race([over, new Promise((done) => setTimeout(done, 5000))])
  }
  for (const until = Date.now() + timeoutMs; Date.now() < until && !ended;) {
    await new Promise((done) => setTimeout(done, 500))
    for (const at of [url, `http://127.0.0.1:${port}`]) {
      if (at && !ended && await fetch(at, { redirect: 'manual', signal: AbortSignal.timeout(2000) }).then(() => true, () => false)) return { url: at, close }
    }
  }
  const why = ended ? `"${command}" stopped by itself` : `"${command}" did not answer within ${Math.round(timeoutMs / 1000)} seconds`
  await close()
  // The error itself stands above its stack trace, which would fill the message on its own.
  const said = stripVTControlCharacters(log).split('\n').map((line) => line.trim()).filter((line) => line && !/^at /.test(line)).slice(-8).join(' ').slice(-600)
  const message = `${why}: ${said || 'no output'}`
  return failed ? { crash: message } : message
}

interface Running {
  child: ChildProcess | null
  command: string
  url: string | null
  server: Server | null
}

/**
 * Headers of a local page with the "never show me inside another page" rules removed. A well
 * secured site sends them, and the preview panel would stay blank. Everything else is kept.
 */
export function framable(headers: Record<string, string[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const [name, values] of Object.entries(headers)) {
    if (/^x-frame-options$/i.test(name)) continue
    out[name] = /^content-security-policy$/i.test(name) ? values.map((v) => v.split(';').filter((rule) => !/^\s*frame-ancestors\b/i.test(rule)).join(';')) : values
  }
  return out
}

export class PreviewService {
  private running = new Map<string, Running>()
  private state = new Map<string, PreviewState>()
  private watchers = new Map<string, ReturnType<typeof setInterval>>()
  private profiles = new Map<string, ArtifactProfile>()
  private fingerprint = new Map<string, string>()
  private autoStarted = new Set<string>()
  private installing = new Set<string>()
  private onChange: () => void
  private isAutoApproved: (projectId: string) => boolean

  constructor(onChange: () => void, isAutoApproved: (projectId: string) => boolean = () => false) {
    this.onChange = onChange
    this.isAutoApproved = isAutoApproved
  }

  profile(projectId: string, root: string): ArtifactProfile {
    const cached = this.profiles.get(projectId)
    if (cached) return cached
    const fresh = profileProject(root)
    this.profiles.set(projectId, fresh)
    return fresh
  }

  get(projectId: string | null, root?: string): PreviewState {
    if (!projectId) return emptyState()
    const current = this.state.get(projectId)
    if (current) return current
    if (!root) return emptyState(projectId)
    return fromProfile(projectId, this.profile(projectId, root))
  }

  /** Re-read the workspace and pick the right adapter. Cheap: only called on run events and selection. */
  rescan(project: Project) {
    this.profiles.delete(project.id)
    const profile = this.profile(project.id, project.path)
    // The project grew a server: plain files would show the pages, but every form on them would fail.
    if (this.running.get(project.id)?.server && profile.kind !== 'static') this.stop(project.id)
    const prev = this.state.get(project.id)
    const next: PreviewState = {
      ...fromProfile(project.id, profile),
      revision: prev?.revision ?? 0,
      logs: prev?.logs ?? []
    }
    // static sites still need the local server, so they wait for an explicit start
    if (profile.kind === 'image' || profile.kind === 'document') {
      next.status = profile.entry ? 'ready' : 'off'
    } else if (profile.kind === 'unknown') {
      next.status = 'off'
    } else {
      next.status = this.running.has(project.id) ? prev?.status ?? 'starting' : 'manual'
      if (this.running.has(project.id) && prev) {
        next.url = prev.url
        next.status = prev.status
        next.startedAt = prev.startedAt
      }
    }
    if (this.running.has(project.id)) next.logs = prev?.logs ?? []
    this.state.set(project.id, next)
    this.watch(project)
    // Start the earliest useful preview without waiting for a finished project.
    // Scripts and one-shot runs stay manual: opening a project must not execute code.
    const autoKind = profile.kind === 'web' || profile.kind === 'node' || profile.kind === 'static'
    // Running the project's own dev script executes its code, so it needs the
    // owner's explicit approval once per project; that is recorded in kv on the
    // first manual Start. Until then the preview waits for the click.
    if (autoKind && !profile.needsInstall && !this.running.has(project.id) && !this.autoStarted.has(project.id) && this.isAutoApproved(project.id)) {
      this.autoStarted.add(project.id)
      void this.start(project).catch(() => this.autoStarted.delete(project.id))
    }
    this.onChange()
  }

  private watch(project: Project) {
    if (this.watchers.has(project.id)) return
    const timer = setInterval(() => {
      const next = fingerprintTree(project.path)
      const prev = this.fingerprint.get(project.id)
      if (prev && prev !== next && this.state.has(project.id)) {
        const state = this.state.get(project.id)!
        if (state.kind === 'unknown') {
          // Something appeared: re-classify, then start the earliest useful preview.
          this.profiles.delete(project.id)
          const profile = this.profile(project.id, project.path)
          this.state.set(project.id, {
            ...state,
            kind: profile.kind,
            label: profile.label,
            detail: profile.notes,
            artifactPath: profile.entry,
            command: profile.runCommand ?? '',
            status: profile.kind === 'unknown' ? 'off' : profile.entry ? 'ready' : 'manual',
            revision: state.revision + 1
          })
          if (profile.kind === 'web' && profile.runCommand && !this.running.has(project.id) && this.isAutoApproved(project.id)) {
            void this.start(project).catch(() => this.autoStarted.delete(project.id))
            return
          }
        } else {
          this.state.set(project.id, { ...state, revision: state.revision + 1 })
        }
        this.onChange()
      }
      this.fingerprint.set(project.id, next)
    }, 2000)
    timer.unref?.()
    this.watchers.set(project.id, timer)
    this.fingerprint.set(project.id, fingerprintTree(project.path))
  }

  unwatch(projectId: string) {
    const timer = this.watchers.get(projectId)
    if (timer) clearInterval(timer)
    this.watchers.delete(projectId)
    this.stop(projectId)
  }

  stop(projectId: string) {
    const running = this.running.get(projectId)
    if (running) {
      if (running.server) running.server.close()
      if (running.child?.pid) {
        if (process.platform === 'win32') {
          spawn('taskkill', ['/pid', String(running.child.pid), '/T', '/F'], { windowsHide: true })
        } else {
          running.child.kill('SIGKILL')
        }
      }
      this.running.delete(projectId)
    }
    const state = this.state.get(projectId)
    if (state) this.state.set(projectId, { ...state, status: 'manual', url: null, startedAt: null })
    this.onChange()
  }

  /**
   * Serve a finished static site without a click, so it can be checked and linked. Only files are
   * served: anything that has to run the project's code still waits for the owner's first Start.
   */
  async openStatic(project: Project): Promise<void> {
    this.rescan(project)
    if (this.profile(project.id, project.path).kind === 'static') await this.start(project)
  }

  /** Start the artifact: dev server for web/node, one-shot run for scripts, viewer for files. */
  async start(project: Project): Promise<PreviewState> {
    const profile = this.profile(project.id, project.path)
    const base = this.get(project.id, project.path)
    if (profile.kind === 'image' || profile.kind === 'document') {
      const next: PreviewState = {
        ...base,
        status: profile.entry ? 'ready' : 'off',
        artifactPath: profile.entry,
        detail: profile.notes,
        revision: base.revision + 1
      }
      return this.publish(project.id, next)
    }
    if (profile.kind === 'static') {
      if (this.running.has(project.id)) return this.get(project.id, project.path)
      const port = await freePort()
      const server = createServer((req, res) => {
        let relativePath: string
        try {
          relativePath = decodeURIComponent((req.url ?? '/').split('?')[0])
        } catch {
          res.writeHead(400, { 'content-type': 'text/plain' })
          res.end('Bad request')
          return
        }
        // Read on every request: the site moves from src/ to dist/ when its first build runs.
        const site = resolve(project.path, dirname(this.profile(project.id, project.path).entry ?? 'index.html'))
        const asked = resolve(site, `.${normalize(relativePath)}`)
        // Hosts serve /rooms from rooms.html or rooms/index.html, so the preview does too.
        const target = /(^|[\\/])\.(?!well-known)/.test(relativePath) ? null : [asked, join(asked, 'index.html'), `${asked}.html`].find((file) => isInside(site, file) && existsSync(file) && statSync(file).isFile())
        if (!target) {
          res.writeHead(404, { 'content-type': 'text/plain' })
          res.end('Not found')
          return
        }
        res.writeHead(200, { 'content-type': mimeFor(target), 'cache-control': 'no-store' })
        const stream = createReadStream(target)
        stream.on('error', () => res.destroy())
        stream.pipe(res)
      })
      await new Promise<void>((done, reject) => {
        server.once('error', reject)
        server.listen(port, '127.0.0.1', done)
      })
      this.running.set(project.id, { child: null, command: 'static server', url: `http://127.0.0.1:${port}`, server })
      const next: PreviewState = {
        ...base,
        status: 'ready',
        kind: 'static',
        label: profile.label,
        url: `http://127.0.0.1:${port}`,
        command: 'static file server',
        artifactPath: profile.entry,
        detail: 'Served straight from the project folder. Refresh to pick up changes.',
        logs: [`Serving ${project.path} on http://127.0.0.1:${port}`],
        startedAt: Date.now(),
        revision: base.revision + 1
      }
      return this.publish(project.id, next)
    }
    if (!profile.runCommand) {
      const next: PreviewState = { ...base, status: 'off', detail: profile.notes }
      return this.publish(project.id, next)
    }
    if (this.running.has(project.id)) return this.get(project.id, project.path)

    // Declared packages but no node_modules: install before the first run, or the
    // dev server fails with "command not recognized". The command is in the state.
    if (profile.needsInstall) {
      const installed = await this.install(project)
      if (installed.status === 'error') return installed
      return this.start(project)
    }

    if (profile.kind === 'python' && !profile.devCommand) {
      return this.runOnce(project, profile)
    }

    const next: PreviewState = {
      ...base,
      status: 'starting',
      command: profile.runCommand,
      url: null,
      logs: [`$ ${profile.runCommand}`],
      startedAt: Date.now(),
      revision: base.revision + 1
    }
    this.state.set(project.id, next)
    this.onChange()

    // Many small servers never print their address, so a plain Node one gets a port to be found on.
    const port = profile.kind === 'node' ? await freePort() : null
    if (this.running.has(project.id)) return this.get(project.id, project.path)
    const child = shellRun(profile.runCommand, project.path, {
      ...process.env,
      ...(port ? { PORT: String(port) } : {}),
      BROWSER: 'none',
      CI: '0',
      NO_COLOR: '1', FORCE_COLOR: '0'
    })
    const entry: Running = { child, command: profile.runCommand, url: null, server: null }
    this.running.set(project.id, entry)
    if (port) void this.findServer(project.id, entry, `http://127.0.0.1:${port}`)

    const push = (chunk: Buffer) => {
      const current = this.state.get(project.id)
      if (!current) return
      const lines = String(chunk).split(/\r?\n/).filter(Boolean)
      const logs = [...current.logs, ...lines].slice(-300)
      let url = current.url
      let status = current.status
      if (!url) {
        for (const line of lines) {
          const found = serverUrl(line)
          if (found) { url = found; status = 'ready'; entry.url = url; break }
        }
      }
      if (/error|failed|cannot|EADDRINUSE/i.test(lines.join(' ')) && status === 'starting') {
        status = 'error'
      }
      this.state.set(project.id, { ...current, logs, url, status, detail: status === 'ready' ? `${profile.label} dev server` : current.detail })
      this.onChange()
    }
    child.stdout?.on('data', push)
    child.stderr?.on('data', push)
    child.on('error', (error) => {
      if (this.running.get(project.id) !== entry) return
      const current = this.state.get(project.id)
      if (!current) return
      this.state.set(project.id, { ...current, status: 'error', detail: error.message, logs: [...current.logs, error.message].slice(-300) })
      this.running.delete(project.id)
      this.onChange()
    })
    child.on('close', (code) => {
      if (this.running.get(project.id) !== entry) return
      this.running.delete(project.id)
      const current = this.state.get(project.id)
      if (!current) return
      const crashed = current.status === 'starting' || (code !== 0 && code !== null)
      this.state.set(project.id, {
        ...current,
        status: crashed ? 'error' : 'manual',
        url: null,
        detail: crashed ? `Preview stopped (exit ${code ?? 'killed'}). Check the log.` : 'Preview stopped.',
        logs: [...current.logs, `[process exited with code ${code ?? 'null'}]`].slice(-300)
      })
      this.onChange()
    })
    return next
  }

  /**
   * Install declared dependencies. Exposed on its own as well as called from
   * start(), because installing is a trust boundary: the owner sees the exact
   * command before it runs.
   */
  async install(project: Project): Promise<PreviewState> {
    const profile = this.profile(project.id, project.path)
    const base = this.get(project.id, project.path)
    if (!profile.installCommand) {
      const next: PreviewState = { ...base, needsInstall: false, detail: 'Nothing declared to install.' }
      return this.publish(project.id, next)
    }
    if (this.running.has(project.id) || this.installing.has(project.id)) return this.get(project.id, project.path)
    this.installing.add(project.id)
    const command = profile.installCommand
    const starting: PreviewState = {
      ...base,
      status: 'starting',
      command,
      needsInstall: true,
      detail: `Installing declared packages with ${command}.`,
      logs: [`$ ${command}`],
      startedAt: Date.now(),
      revision: base.revision + 1
    }
    this.state.set(project.id, starting)
    this.onChange()

    const child = shellRun(command, project.path, {
      ...process.env,
      CI: '1',
      NO_COLOR: '1', FORCE_COLOR: '0',
      npm_config_yes: 'true'
    })
    child.stdout?.on('data', (chunk: Buffer) => this.pushLog(project.id, chunk))
    child.stderr?.on('data', (chunk: Buffer) => this.pushLog(project.id, chunk))

    const code = await new Promise<number | null>((done) => {
      child.on('error', (error) => {
        this.pushLog(project.id, Buffer.from(error.message))
        done(null)
      })
      child.on('close', done)
    })
    this.installing.delete(project.id)

    // A fresh install changes what is on disk, so the classification is stale.
    this.profiles.delete(project.id)
    const current = this.state.get(project.id) ?? base
    const ok = code === 0 && existsSync(join(project.path, 'node_modules'))
    const next: PreviewState = {
      ...current,
      status: ok ? 'manual' : 'error',
      needsInstall: !ok && this.profile(project.id, project.path).needsInstall,
      installCommand: this.profile(project.id, project.path).installCommand,
      detail: ok ? 'Packages installed. Start the preview.' : `Install failed (exit ${code ?? 'killed'}). Read the log.`,
      logs: [...current.logs, `[install exited with code ${code ?? 'null'}]`].slice(-300)
    }
    return this.publish(project.id, next)
  }

  /** Append streamed output to the state without re-deriving anything else. */
  private pushLog(projectId: string, chunk: Buffer) {
    const current = this.state.get(projectId)
    if (!current) return
    this.state.set(projectId, {
      ...current,
      logs: [...current.logs, ...String(chunk).split(/\r?\n/).filter(Boolean)].slice(-300)
    })
    this.onChange()
  }

  /** Scripts and utilities: run once, stream real output. */
  private async runOnce(project: Project, profile: ArtifactProfile): Promise<PreviewState> {
    const base = this.get(project.id, project.path)
    const command = profile.runCommand!
    const next: PreviewState = {
      ...base,
      status: 'starting',
      command,
      logs: [`$ ${command}`],
      startedAt: Date.now(),
      revision: base.revision + 1
    }
    this.state.set(project.id, next)
    this.onChange()
    const child = shellRun(command, project.path, {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      NO_COLOR: '1', FORCE_COLOR: '0'
    })
    const running: Running = { child, command, url: null, server: null }
    this.running.set(project.id, running)
    const push = (chunk: Buffer) => {
      const current = this.state.get(project.id)
      if (!current) return
      this.state.set(project.id, {
        ...current,
        logs: [...current.logs, ...String(chunk).split(/\r?\n/).filter(Boolean)].slice(-300)
      })
      this.onChange()
    }
    child.stdout?.on('data', push)
    child.stderr?.on('data', push)
    child.on('error', (error) => {
      if (this.running.get(project.id) !== running) return
      this.running.delete(project.id)
      this.state.set(project.id, { ...this.get(project.id), status: 'error', detail: error.message })
      this.onChange()
    })
    child.on('close', (code) => {
      if (this.running.get(project.id) !== running) return
      this.running.delete(project.id)
      const current = this.state.get(project.id)
      if (!current) return
      this.state.set(project.id, {
        ...current,
        status: code === 0 ? 'ready' : 'error',
        detail: code === 0 ? 'Run finished with exit code 0.' : `Run failed with exit code ${code}. Read the log above.`,
        logs: [...current.logs, `[exit code ${code}]`].slice(-300)
      })
      this.onChange()
    })
    return next
  }

  /** File bytes for the artifact viewer, restricted to the project root. */
  readArtifact(project: Project, relativePath: string): { ok: boolean; data?: string; mime?: string; error?: string } {
    const target = resolve(project.path, relativePath)
    if (!isInside(project.path, target)) {
      return { ok: false, error: 'Path is outside the project' }
    }
    if (!existsSync(target)) return { ok: false, error: 'Artifact no longer exists' }
    const ext = extname(target).toLowerCase()
    const mime =
      ext === '.png' ? 'image/png'
        : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg'
          : ext === '.gif' ? 'image/gif'
            : ext === '.webp' ? 'image/webp'
              : ext === '.svg' ? 'image/svg+xml'
                : ext === '.pdf' ? 'application/pdf'
                  : ext === '.html' || ext === '.htm' ? 'text/html'
                    : 'text/plain'
    try {
      if (!statSync(target).isFile()) return { ok: false, error: 'Artifact is not a file' }
      if (statSync(target).size > 8 * 1024 * 1024) return { ok: false, error: 'Artifact is larger than 8 MB' }
      const buffer = readFileSync(target)
      if (buffer.length > 8 * 1024 * 1024) return { ok: false, error: 'Artifact is larger than 8 MB' }
      return { ok: true, data: buffer.toString('base64'), mime }
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    }
  }

  /** Ready as soon as the server answers on the port it was given, unless its log named an address first. */
  private async findServer(projectId: string, entry: Running, url: string) {
    for (let tries = 0; tries < 60; tries++) {
      await new Promise((done) => setTimeout(done, 500).unref?.())
      if (this.running.get(projectId) !== entry || entry.url) return
      const answered = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(2000) }).then(() => true, () => false)
      const current = this.state.get(projectId)
      if (!answered || !current || entry.url || this.running.get(projectId) !== entry) continue
      entry.url = url
      this.publish(projectId, { ...current, url, status: 'ready' })
      return
    }
  }

  /** Store a new state and tell the renderer once; every transition goes through here. */
  private publish(projectId: string, next: PreviewState): PreviewState {
    this.state.set(projectId, next)
    this.onChange()
    return next
  }

  stateForProject(project: Project): PreviewState {
    return this.get(project.id, project.path)
  }
}

export function emptyState(projectId: string | null = null): PreviewState {
  return {
    projectId,
    kind: 'unknown',
    label: 'No artifact yet',
    status: 'off',
    url: null,
    command: '',
    detail: 'The preview fills in as soon as this project contains something runnable or viewable.',
    artifactPath: null,
    artifactUrl: null,
    needsInstall: false,
    installCommand: null,
    logs: [],
    revision: 0,
    startedAt: null
  }
}

/** The empty state narrowed to what the artifact profile decided. */
function fromProfile(projectId: string, profile: ArtifactProfile): PreviewState {
  return {
    ...emptyState(projectId),
    kind: profile.kind,
    label: profile.label,
    detail: profile.notes,
    artifactPath: profile.entry,
    command: profile.runCommand ?? '',
    needsInstall: profile.needsInstall,
    installCommand: profile.installCommand
  }
}

function mimeFor(file: string): string {
  const ext = extname(file).toLowerCase()
  const map: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain; charset=utf-8',
    '.md': 'text/plain; charset=utf-8'
  }
  return map[ext] ?? 'application/octet-stream'
}

/** Run a shell command line verbatim. On Windows /s /c with an outer quote pair keeps inner quotes intact. */
function shellRun(command: string, cwd: string, env: NodeJS.ProcessEnv, detached = false): ChildProcess {
  if (process.platform === 'win32') {
    return spawn('cmd.exe', ['/d', '/s', '/c', `"${command}"`], { cwd, env, windowsHide: true, windowsVerbatimArguments: true })
  }
  return spawn('sh', ['-c', command], { cwd, env, detached })
}
function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const probe = createServer()
    probe.once('error', fail)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => done(port))
    })
  })
}

/** Cheap tree fingerprint: paths plus mtimes, ignoring dependency folders. */
function fingerprintTree(root: string, depth = 0, acc: string[] = []): string {  if (depth > 4 || acc.length > 600) return acc.join('|')
  let entries: string[]
  try {
    entries = readdirSync(root)
  } catch {
    return acc.join('|')
  }
  for (const entry of entries) {
    if (WATCH_SKIP.has(entry)) continue
    const full = join(root, entry)
    try {
      const st = statSync(full)
      if (st.isDirectory()) fingerprintTree(full, depth + 1, acc)
      else acc.push(`${relative(root, full)}:${st.mtimeMs}`)
    } catch {
      /* entry vanished mid-walk */
    }
  }
  return acc.join('|')
}

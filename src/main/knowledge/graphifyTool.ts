import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFile } from 'node:child_process'

/**
 * Ventriee's own copy of graphify, so the code map works on a computer without Python.
 * Everything is fixed: uv by its published SHA-256, graphify by version, and every package
 * it pulls in by date. It lives in Ventriee's data folder and touches nothing else.
 * To update: change the versions, the hashes (GitHub release "digest") and PACKAGES_UNTIL together.
 */
export const GRAPHIFY_VERSION = '0.9.124'
const PACKAGES_UNTIL = '2026-12-20T00:00:00Z'
const PYTHON = '3.13'
const UV_VERSION = '0.13.10'
export const UV_BUILDS: Record<string, { file: string; sha256: string }> = {
  'win32-x64': { file: 'uv-x86_64-pc-windows-msvc.zip', sha256: '297b3881fe1adfb922becc2c1613202abb41dc83ea5ff43d472aa087ca1f8683' },
  'win32-arm64': { file: 'uv-aarch64-pc-windows-msvc.zip', sha256: 'f223bcd3fa010174ffeeb885cc1d5334bb81388640c65baa5b8b42b47017337e' },
  'darwin-arm64': { file: 'uv-aarch64-apple-darwin.tar.gz', sha256: 'e419bf07533bdbf48795fc793601c834dd79db57a8c49ce8e25cfe3a8639958d' },
  'darwin-x64': { file: 'uv-x86_64-apple-darwin.tar.gz', sha256: '153e03197588204c04fc4c81cc4bafbfa4280222a385e4ee36a87aeec0ae63b4' },
  'linux-x64': { file: 'uv-x86_64-unknown-linux-gnu.tar.gz', sha256: 'bf65ac1a0af10f92c522d91ac096c7c0a39657647b155577e7836c2cbbb4526c' },
  'linux-arm64': { file: 'uv-aarch64-unknown-linux-gnu.tar.gz', sha256: '14590f644805a6234ffe071154340669e38137f38e60aa9629690119704107d2' }
}
/** After a failed try (no internet, usually) the next one waits this long. */
const RETRY_AFTER = 30 * 60_000

type Exec = (cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) => Promise<{ ok: boolean; out: string }>
const run: Exec = (cmd, args, cwd, env) => new Promise((resolve) => {
  execFile(cmd, args, { cwd, env, timeout: 10 * 60_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) =>
    resolve({ ok: !error, out: `${stdout ?? ''}${stderr ?? ''}${error ? error.message : ''}`.trim() }))
})

export class GraphifyTool {
  private installing: Promise<string | null> | null = null
  private failedAt = 0
  lastError = ''

  constructor(
    private dataDir: string,
    private fetcher: typeof fetch = fetch,
    private exec: Exec = run,
    private platform: string = `${process.platform}-${process.arch}`
  ) {}

  private get dir() { return join(this.dataDir, 'tools', `graphify-${GRAPHIFY_VERSION}`) }

  /** The program's path once a complete install is there. */
  path(): string | null {
    const file = join(this.dir, 'bin', this.platform.startsWith('win32') ? 'graphify.exe' : 'graphify')
    return existsSync(join(this.dir, 'ready')) && existsSync(file) ? file : null
  }

  /** Installs once, however many callers ask. `now` skips the wait after a failure (the owner pressed the button). */
  ensure(now = false): Promise<string | null> {
    const ready = this.path()
    if (ready) return Promise.resolve(ready)
    if (this.installing) return this.installing
    if (!now && Date.now() - this.failedAt < RETRY_AFTER) return Promise.resolve(null)
    this.installing = this.install()
      .then(() => { this.lastError = ''; return this.path() })
      .catch((e: Error) => { this.failedAt = Date.now(); this.lastError = e.message; return null })
      .finally(() => { this.installing = null })
    return this.installing
  }

  private async install() {
    const build = UV_BUILDS[this.platform]
    if (!build) throw new Error(`The code map has no build for ${this.platform}`)
    const dir = this.dir
    // Only an unfinished install can be here: a finished one returned before this.
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(join(dir, 'uv'), { recursive: true })
    const res = await this.fetcher(`https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/${build.file}`, { signal: AbortSignal.timeout(5 * 60_000) })
    if (!res.ok) throw new Error(`Could not download the code map tool (HTTP ${res.status})`)
    const bytes = Buffer.from(await res.arrayBuffer())
    if (createHash('sha256').update(bytes).digest('hex') !== build.sha256) throw new Error('The code map tool did not match its known fingerprint, so it was not used')
    writeFileSync(join(dir, build.file), bytes)
    // Windows' own tar reads zip files; another tar found first on PATH may not.
    const tar = this.platform.startsWith('win32') ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
    const unpacked = await this.exec(tar, ['-xf', build.file, '-C', 'uv', ...(build.file.endsWith('.zip') ? [] : ['--strip-components', '1'])], dir, process.env)
    if (!unpacked.ok) throw new Error(`Could not unpack the code map tool: ${unpacked.out.slice(-300)}`)
    // The owner's own uv or pip settings must not change what gets installed.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(UV|PIP|PYTHON)/i.test(k)))
    const r = await this.exec(join(dir, 'uv', this.platform.startsWith('win32') ? 'uv.exe' : 'uv'), [
      'tool', 'install', `graphifyy==${GRAPHIFY_VERSION}`, '--python', PYTHON, '--managed-python', '--no-build', '--no-config',
      '--exclude-newer', PACKAGES_UNTIL, '--default-index', 'https://pypi.org/simple'
    ], dir, { ...env, UV_TOOL_DIR: join(dir, 'tools'), UV_TOOL_BIN_DIR: join(dir, 'bin'), UV_PYTHON_INSTALL_DIR: join(dir, 'python'), UV_CACHE_DIR: join(dir, 'cache') })
    if (!r.ok) throw new Error(`Could not install the code map: ${r.out.slice(-300)}`)
    for (const leftover of [build.file, 'uv', 'cache']) { try { rmSync(join(dir, leftover), { recursive: true, force: true }) } catch { /* only takes space */ } }
    writeFileSync(join(dir, 'ready'), GRAPHIFY_VERSION)
  }
}

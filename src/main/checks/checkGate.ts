import { existsSync, readFileSync } from 'node:fs'
import { squeezeOutput } from '../orchestration/squeeze'
import { join } from 'node:path'
import { findExecutable, spawnTool } from '../editor/lsp'
import { collectFiles } from './securityScan'
import { ensurePackages } from './dependencies'

/** One project verification command, named the way its manifest names it. */
export interface ProjectCheck { label: string; command: string; args: string[] }
export interface CheckRun { label: string; ok: boolean; detail: string }
export interface CheckOutcome { ran: boolean; ok: boolean; runs: CheckRun[]; reason: string }

/** Run a command and return whether it exited cleanly plus its combined output. */
export type CheckExec = (command: string, args: string[], cwd: string, timeoutMs: number) => Promise<{ ok: boolean; out: string }>

/** The real runner: spawn through the same helper the test panel uses, which handles Windows .cmd shims. */
export const execCaptureTool: CheckExec = (command, args, cwd, timeoutMs) => new Promise((resolve) => {
  const file = findExecutable(command) ?? command
  let out = ''
  let settled = false
  const finish = (result: { ok: boolean; out: string }) => { if (!settled) { settled = true; resolve(result) } }
  let child: ReturnType<typeof spawnTool>
  try { child = spawnTool(file, args, cwd) } catch (error) { finish({ ok: false, out: (error as Error).message }); return }
  const timer = setTimeout(() => { child.kill(); finish({ ok: false, out: `${out}\nStopped after ${Math.round(timeoutMs / 1000)}s` }) }, timeoutMs)
  const relay = (chunk: Buffer) => { if (out.length < 200_000) out += chunk.toString() }
  child.stdout?.on('data', relay)
  child.stderr?.on('data', relay)
  child.on('error', (error) => { clearTimeout(timer); finish({ ok: false, out: `${out}${error.message}` }) })
  child.on('close', (code) => { clearTimeout(timer); finish({ ok: code === 0, out }) })
})

const read = (root: string, file: string) => existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : null

/** Where an executable is, or null. Injected so the derivation is testable without a toolchain. */
export type CheckLookup = (name: string) => string | null

/** Derived checks are capped so a huge tree cannot spawn hundreds of processes. */
const DERIVED_FILE_CAP = 40

const ESM_STATEMENT = /^\s*(?:import|export)\b/m

/**
 * R27: checks for a project that declares none. Only a compiler or interpreter that is
 * already installed is used, and only on what the project already contains, so nothing
 * is installed and no command can write to the project. `files` comes from the same walk
 * the security scan uses, so both see the project the same way.
 *
 * `full` adds the per-file syntax checks. The merge gate asks for the whole-project ones
 * only, because it runs once per code task and 40 process spawns per merge is not worth it.
 */
function derivedChecks(root: string, lookup: CheckLookup, full: boolean): ProjectCheck[] {
  const out: ProjectCheck[] = []
  const tsconfig = ['tsconfig.json', 'jsconfig.json'].find((f) => existsSync(join(root, f)))
  const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc')
  if (tsconfig && existsSync(tsc) && lookup('node')) out.push({ label: `tsc --noEmit -p ${tsconfig}`, command: 'node', args: [tsc, '--noEmit', '-p', tsconfig] })
  if (!full) return out

  const { files } = collectFiles(root)
  const withExt = (ext: string) => files.filter((f) => f.path.toLowerCase().endsWith(ext))
  const node = lookup('node')

  // A .js file written as a module cannot be syntax-checked as CommonJS, so only files
  // the runtime itself would treat as CommonJS are checked.
  let typeModule = false
  try { typeModule = (JSON.parse(read(root, 'package.json') ?? '{}') as { type?: string }).type === 'module' } catch { /* unparseable manifest: treat as CommonJS */ }
  const js = [...withExt('.cjs'), ...withExt('.mjs'), ...(typeModule ? withExt('.js') : withExt('.js').filter((f) => !ESM_STATEMENT.test(f.text)))].map((f) => f.path).sort()
  if (node) for (const file of js.slice(0, DERIVED_FILE_CAP)) out.push({ label: `node --check ${file}`, command: 'node', args: ['--check', file] })

  const python = lookup('python') ?? lookup('python3')
  if (python) {
    const py = withExt('.py').map((f) => f.path).slice(0, DERIVED_FILE_CAP)
    // compile() is the syntax check without py_compile's __pycache__ write.
    if (py.length) out.push({
      label: `python syntax check (${py.length} file${py.length === 1 ? '' : 's'})`,
      command: python,
      args: ['-c', 'import sys\nfor f in sys.argv[1:]:\n    compile(open(f, encoding="utf-8").read(), f, "exec")', ...py]
    })
  }
  return out
}

/**
 * The checks a project declares for itself, from its own manifest. Only commands the
 * project already ships (a script, a compiler) are used: nothing is invented and no
 * dependency is added. A project that declares nothing gets `derivedChecks` instead.
 *
 * `merge` is the gate before integration: typecheck and build only, because a project's
 * suite is often longer than a build and the task's own deliverable is what is being
 * merged. `repair` is the post-delivery pass (R18): the same checks plus the project's
 * own test command, which is exactly what a finished project should satisfy.
 */
export function detectChecks(root: string, scope: 'merge' | 'repair' = 'merge', lookup: CheckLookup = findExecutable): ProjectCheck[] {
  const out: ProjectCheck[] = []
  const pkg = read(root, 'package.json')
  if (pkg) {
    let scripts: Record<string, unknown> = {}
    try { scripts = (JSON.parse(pkg) as { scripts?: Record<string, unknown> }).scripts ?? {} } catch { scripts = {} }
    const names = scope === 'repair' ? ['typecheck', 'build', 'test', 'lint'] : ['typecheck', 'build']
    for (const name of names) {
      if (typeof scripts[name] === 'string' && (scripts[name] as string).trim()) out.push({ label: `npm run ${name}`, command: 'npm', args: ['run', name] })
    }
  }
  if (read(root, 'Cargo.toml')) out.push({ label: 'cargo check', command: 'cargo', args: ['check'] })
  if (read(root, 'go.mod')) out.push({ label: 'go build', command: 'go', args: ['build', './...'] })
  return out.length ? out : derivedChecks(root, lookup, scope === 'repair')
}

/**
 * A failure that came from the internet, not the project. Google Fonts, for one, now and then answers
 * with an address Next.js cannot read, and the same build passes a moment later.
 */
const OUTSIDE = /@next[\\/]font[\\/][^\n]*google|from Google Fonts|\b(ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN)\b|socket hang up/

/**
 * Run the project's own checks in a workspace before its work is merged. A failing
 * check stops the sequence at that command: later checks would repeat the same broken
 * state and cost the owner time. Never throws; a check that could not run at all is
 * reported as not run rather than as a pass. Declared packages that are missing are
 * installed first: without them every check fails for a reason no worker can fix.
 */
export async function runChecks(root: string, exec: CheckExec = execCaptureTool, timeoutMs = 300_000, scope: 'merge' | 'repair' = 'merge'): Promise<CheckOutcome> {
  const installed = await ensurePackages(root, exec, timeoutMs)
  if (installed && !installed.ok) return { ran: true, ok: false, runs: [installed], reason: `${installed.label} failed` }
  const checks = detectChecks(root, scope)
  if (!checks.length) return { ran: false, ok: true, runs: [], reason: scope === 'repair' ? 'the project declares no typecheck, build or test command, and none could be derived from what is installed' : 'the project declares no typecheck or build command, and none could be derived from what is installed' }
  const runs: CheckRun[] = []
  for (const check of checks) {
    let result: { ok: boolean; out: string }
    let tries = 0
    do {
      try {
        result = await exec(check.command, check.args, root, timeoutMs)
      } catch (error) {
        result = { ok: false, out: (error as Error).message }
      }
    } while (!result.ok && ++tries < 3 && OUTSIDE.test(result.out))
    runs.push({ label: check.label, ok: result.ok, detail: squeezeOutput(result.out, 1500) })
    if (!result.ok) break
  }
  const failed = runs.find((r) => !r.ok)
  return { ran: true, ok: !failed, runs, reason: failed ? `${failed.label} failed` : `${runs.map((r) => r.label).join(' and ')} passed` }
}

/** The failing output, shaped for a rework message and the task's review field. */
export function checkFailure(outcome: CheckOutcome): string {
  const failed = outcome.runs.filter((r) => !r.ok)
  if (!failed.length) return outcome.reason
  return failed.map((r) => `${r.label} failed:\n${r.detail || '(no output)'}`).join('\n\n')
}

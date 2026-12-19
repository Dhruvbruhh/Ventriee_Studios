import { execFile } from 'node:child_process'
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { execCaptureTool, type CheckExec } from './checkGate'
import { squeezeOutput } from './squeeze'

/**
 * The project's own tests, run before a task's code counts as done.
 * `none`: the project has no tests. `unrun`: it has some, but they could not be run
 * here, which is never reported as a pass.
 */
export interface TestOutcome { state: 'none' | 'passed' | 'failed' | 'unrun'; detail: string }

interface Manifest { scripts?: Record<string, unknown>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> }

function manifest(root: string): Manifest | null {
  try { return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as Manifest } catch { return null }
}

/** The project's test command; npm's "no test specified" placeholder is not one. */
export function testCommand(root: string): { command: string; args: string[] } | null {
  const script = manifest(root)?.scripts?.test
  if (typeof script === 'string' && script.trim() && !/no test specified/i.test(script)) return { command: 'npm', args: ['test'] }
  if (existsSync(join(root, 'Cargo.toml'))) return { command: 'cargo', args: ['test'] }
  if (existsSync(join(root, 'go.mod'))) return { command: 'go', args: ['test', './...'] }
  return null
}

/**
 * True when the tests never started because the test file itself is wrong. A missing app
 * module or export is not that: tests written first are supposed to miss those.
 */
export function brokenTests(detail: string): boolean {
  return /ERR_UNSUPPORTED_ESM_URL_SCHEME|requested module 'node:|ReferenceError: (describe|it|test|expect|jest|vi|before\w*|after\w*|require|__dirname) is not defined|SyntaxError: (?!The requested module)/.test(detail)
}

export function missingPackages(root: string): string[] {
  const m = manifest(root)
  return Object.keys({ ...m?.dependencies, ...m?.devDependencies }).filter((name) => !existsSync(join(root, 'node_modules', name)))
}

const OFFLINE = /ENOTFOUND|ETIMEDOUT|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ENOENT.*npm|is not recognized|Stopped after \d+s/i

/**
 * Install what package.json names and node_modules lacks. Package install scripts stay
 * off: a worker picked these packages and nobody has reviewed them. Dev packages are asked
 * for by name: the app runs with NODE_ENV=production, where npm silently skips them.
 */
export async function installMissing(root: string, exec: CheckExec = execCaptureTool): Promise<TestOutcome | null> {
  const missing = missingPackages(root)
  if (!missing.length) return null
  // A task worktree links the project's real node_modules. Drop the link (never its target) and install a private copy.
  const deps = join(root, 'node_modules')
  try { if (lstatSync(deps).isSymbolicLink()) unlinkSync(deps) } catch { /* none yet */ }
  const [command, args] = existsSync(join(root, 'pnpm-lock.yaml')) ? ['pnpm', ['install', '--ignore-scripts', '--prod=false', '--no-frozen-lockfile']]
    : existsSync(join(root, 'yarn.lock')) ? ['yarn', ['install', '--ignore-scripts', '--production=false']]
      : ['npm', ['install', '--ignore-scripts', '--include=dev', '--no-audit', '--no-fund', ...(existsSync(join(root, 'package-lock.json')) ? [] : ['--no-package-lock'])]]
  const result = await exec(command as string, args as string[], root, 300_000)
  if (result.ok) { hideDependencies(root); return null }
  const detail = `Could not install ${missing.slice(0, 8).join(', ')}:\n${squeezeOutput(result.out, 1200)}`
  return { state: OFFLINE.test(result.out) ? 'unrun' : 'failed', detail }
}

/**
 * Keep installed packages out of `git status` in a project with no rule for them. The
 * repository's own exclude list is used, which is never committed: the project's files stay as they are.
 */
export function hideDependencies(root: string) {
  try {
    const info = join(root, '.git', 'info')
    if (!lstatSync(join(root, '.git')).isDirectory()) return
    const ignore = existsSync(join(root, '.gitignore')) ? readFileSync(join(root, '.gitignore'), 'utf8') : ''
    const exclude = join(info, 'exclude')
    const current = existsSync(exclude) ? readFileSync(exclude, 'utf8') : ''
    if (/^\/?node_modules\/?\s*$/m.test(ignore) || /^\/?node_modules\/?\s*$/m.test(current)) return
    mkdirSync(info, { recursive: true })
    appendFileSync(exclude, `${current && !current.endsWith('\n') ? '\n' : ''}/node_modules/\n`)
  } catch { /* not a Git folder we can write: git status shows it, nothing breaks */ }
}

export async function runTests(root: string, exec: CheckExec = execCaptureTool, timeoutMs = 300_000): Promise<TestOutcome> {
  const test = testCommand(root)
  if (!test) return { state: 'none', detail: 'the project has no tests' }
  try {
    const install = await installMissing(root, exec)
    if (install) return install
    const result = await exec(test.command, test.args, root, timeoutMs)
    const label = [test.command, ...test.args].join(' ')
    if (result.ok) return { state: 'passed', detail: `${label} passed` }
    const unrun = /Stopped after \d+s\s*$/.test(result.out)
    return { state: unrun ? 'unrun' : 'failed', detail: `${label} ${unrun ? 'did not finish' : 'failed'}:\n${squeezeOutput(result.out, 1800)}` }
  } catch (error) {
    return { state: 'unrun', detail: (error as Error).message }
  }
}

/** What a task changed against the last commit, removals included, capped. Empty without Git. */
export async function taskDiff(cwd: string, maxChars = 12_000): Promise<string> {
  // A throwaway index: new files must show up, and the owner's own staging area must not change.
  const dir = mkdtempSync(join(tmpdir(), 'ventriee-diff-'))
  const env = { ...process.env, GIT_INDEX_FILE: join(dir, 'index') }
  const git = (args: string[]) => promisify(execFile)('git', args, { cwd, env, windowsHide: true, timeout: 60_000, maxBuffer: 16 * 1024 * 1024 }).then((r) => r.stdout)
  const skip = ['.', ':(exclude)node_modules', ':(exclude).ventriee', ':(exclude,glob)**/.env*', ':(exclude,glob)**/*lock*']
  try {
    await git(['read-tree', 'HEAD'])
    await git(['add', '-A', '--', ...skip])
    const diff = await git(['diff', '--cached', '--no-color', '--no-ext-diff', '--unified=25', 'HEAD', '--', ...skip])
    return diff.length > maxChars ? `${diff.slice(0, maxChars)}\n[diff cut here: ${diff.length - maxChars} more characters]` : diff
  } catch { return '' } finally { rmSync(dir, { recursive: true, force: true }) }
}

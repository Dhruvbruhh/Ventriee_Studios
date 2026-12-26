import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { CheckExec, CheckRun } from './checkGate'

/** Declared packages that are not on disk, looking upwards the way Node does. */
export function missingPackages(root: string): string[] {
  let pkg: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
  try { pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) } catch { return [] }
  // Yarn Plug'n'Play keeps packages out of node_modules on purpose.
  if (existsSync(join(root, '.pnp.cjs'))) return []
  const found = (name: string) => {
    for (let dir = resolve(root); ; dir = dirname(dir)) {
      if (existsSync(join(dir, 'node_modules', name))) return true
      if (dirname(dir) === dir) return false
    }
  }
  return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((name) => !found(name))
}

/** The install for this project's own package manager that leaves its manifest and lock file as they are. */
function installCommand(root: string): [string, string[]] {
  const has = (file: string) => existsSync(join(root, file))
  if (has('pnpm-lock.yaml')) return ['pnpm', ['install', '--frozen-lockfile']]
  if (has('yarn.lock')) return ['yarn', ['install', '--frozen-lockfile']]
  if (has('bun.lock') || has('bun.lockb')) return ['bun', ['install', '--frozen-lockfile']]
  // A changed lock file would count as the owner's uncommitted work and stop every later merge.
  return ['npm', ['install', '--no-save', '--no-audit', '--no-fund']]
}

const running = new Map<string, Promise<CheckRun | null>>()

/**
 * Install what the project declares but does not have, or null when nothing is missing.
 * node_modules is not in Git, so what one worker installs never reaches the project folder or
 * the next worktree, and every check there fails on a missing tool that no agent can fix.
 */
export function ensurePackages(root: string, exec: CheckExec, timeoutMs = 300_000): Promise<CheckRun | null> {
  const key = resolve(root)
  const now = running.get(key)
  if (now) return now
  if (!missingPackages(root).length) return Promise.resolve(null)
  const [command, args] = installCommand(root)
  const job = exec(command, args, root, timeoutMs)
    .catch((error: Error) => ({ ok: false, out: error.message }))
    .then((r) => ({ label: `${command} install`, ok: r.ok, detail: r.out.slice(-1500) }))
    .finally(() => running.delete(key))
  running.set(key, job)
  return job
}

import { resolve, sep, dirname, basename, join } from 'node:path'
import { chmodSync, readdirSync, realpathSync, rmSync } from 'node:fs'

function physicalPath(path: string): string {
  const absolute = resolve(path)
  try { return realpathSync(absolute) } catch {
    const parent = dirname(absolute)
    return parent === absolute ? absolute : join(physicalPath(parent), basename(absolute))
  }
}

/**
 * True when `target` really sits inside `root`.
 * A bare `startsWith` is not enough: `D:\work\site-evil` starts with
 * `D:\work\site` but is a sibling directory. Compare whole path segments.
 * Windows paths are compared case-insensitively.
 */
export function isInside(root: string, target: string): boolean {
  if (!root || !target) return false
  const normalize = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p)
  const base = normalize(physicalPath(root))
  const full = normalize(physicalPath(target))
  if (full === base) return true
  return full.startsWith(base.endsWith(sep) ? base : base + sep)
}

/**
 * Whether a folder is too broad to be a project: it is, or holds, one of `personal` (home, Desktop,
 * Documents, Downloads). Agents read the whole project folder and may change anything in it.
 */
export function isTooBroad(path: string, personal: string[]): boolean {
  return dirname(resolve(path)) === resolve(path) || personal.some((dir) => isInside(path, dir))
}

/** Delete a folder even when it holds read-only files, as every Git clone does; on Windows rmSync alone refuses. */
export function removeTree(dir: string) {
  try { rmSync(dir, { recursive: true, force: true }) } catch {
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) if (entry.isFile()) chmodSync(join(entry.parentPath, entry.name), 0o666)
    rmSync(dir, { recursive: true, force: true })
  }
}

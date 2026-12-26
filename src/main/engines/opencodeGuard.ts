import { appendFileSync, existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { openCodePermission } from '../../shared/commandGuard'

/**
 * OpenCode's command rules are kept in a config file, because a run handed to its background
 * service never sees our environment. So a writing run gets `.opencode/opencode.json` in the project for
 * its duration. An existing file is merged and put back afterwards. Runs in one folder
 * share one hold.
 */
const held = new Map<string, { count: number; original: string | null; dirCreated: boolean }>()

type Perm = Record<string, unknown>

function merged(original: string | null): string | null {
  const guard = openCodePermission()
  if (original === null) return JSON.stringify({ permission: guard }, null, 2)
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(original) as Record<string, unknown>
  } catch {
    // shortcut: a JSONC project config (comments) is left as is and that run has no guard, upgrade with a JSONC parser if projects ship one.
    return null
  }
  const perm = parsed.permission
  if (perm !== undefined && (typeof perm !== 'object' || perm === null)) return null
  const p = { ...(perm as Perm | undefined) }
  // The owner's own rule for a tool stays first; ours come last, so they win.
  const join2 = (own: unknown, ours: Record<string, string>) => (typeof own === 'string' ? { '*': own, ...ours } : { ...(own as Perm | undefined), ...ours })
  p.bash = join2(p.bash, guard.bash)
  p.edit = join2(p.edit, guard.edit)
  return JSON.stringify({ ...parsed, permission: p }, null, 2)
}

/** Put the guard in place for one run; call the returned function when the run ends. */
export function holdOpenCodeGuard(cwd: string): () => void {
  const dir = join(cwd, '.opencode')
  const file = join(dir, 'opencode.json')
  const current = held.get(file)
  if (current) {
    current.count += 1
    return () => release(file, dir)
  }
  try {
    const original = existsSync(file) ? readFileSync(file, 'utf8') : null
    const text = merged(original)
    if (text === null) return () => undefined
    const dirCreated = !existsSync(dir)
    mkdirSync(dir, { recursive: true })
    writeFileSync(file, text)
    held.set(file, { count: 1, original, dirCreated })
    if (original === null) excludeFromGit(cwd)
  } catch {
    return () => undefined
  }
  return () => release(file, dir)
}

function release(file: string, dir: string) {
  const h = held.get(file)
  if (!h) return
  h.count -= 1
  if (h.count > 0) return
  held.delete(file)
  try {
    if (h.original !== null) writeFileSync(file, h.original)
    else {
      rmSync(file, { force: true })
      if (h.dirCreated && existsSync(dir) && readdirSync(dir).length === 0) rmdirSync(dir)
    }
  } catch {
    /* the guard file is harmless if it stays */
  }
}

/** Keep the temporary file out of the worker's commits. */
function excludeFromGit(cwd: string) {
  const exclude = join(cwd, '.git', 'info', 'exclude')
  if (!existsSync(join(cwd, '.git', 'info'))) return
  const line = '.opencode/opencode.json'
  const text = existsSync(exclude) ? readFileSync(exclude, 'utf8') : ''
  if (!text.split(/\r?\n/).includes(line)) appendFileSync(exclude, `${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`)
}

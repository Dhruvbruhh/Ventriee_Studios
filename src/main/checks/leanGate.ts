import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Difficulty } from '../../shared/types'
import { collectFiles } from './securityScan'

const run = promisify(execFile)

/** One changed file: the lines this task added, and the package manifest on both sides. */
export interface LeanFile {
  path: string
  added: Array<{ n: number; text: string }>
  /** package.json only: its content before the change (null when it is new) and after. */
  before?: string | null
  after?: string | null
}
export type LeanRule = 'duplicate' | 'dead-code' | 'new-dependency' | 'oversized'
export interface LeanFinding { rule: LeanRule; severity: 'blocking' | 'advisory'; path: string; line: number | null; message: string }
export interface LeanReport { ran: boolean; ok: boolean; findings: LeanFinding[]; summary: string; reason: string }

/** Expected size of a change at each planner estimate; far beyond it is bloat. */
export const DIFFICULTY_LINES: Record<Difficulty, number> = { low: 200, medium: 400, high: 800 }

export interface LeanOptions {
  /** Planner's estimate for the task, so "far larger than the task" has a meaning. */
  difficulty?: Difficulty | null
  /**
   * Every text file in the project, joined, so "nothing uses it" can be proven rather
   * than guessed. Null or absent means the walk could not cover the project, and the
   * findings that depend on it stay advisory.
   */
  project?: string | null
  /** The task's own text, so a dependency the owner asked for is not called bloat. */
  task?: string
  /** Packages the installed ones need beside them (peer dependencies), used without an import. */
  peers?: string[]
}

/** Six significant consecutive lines repeated is a copy, not a coincidence. */
const WINDOW = 6
/** A change larger than this is split: no task in the seed plan needs more. */
export const OVERSIZE_LINES = 800
/** Never parse more than this; a generated bundle is not a code change worth screening. */
const MAX_ADDED = 6000
const MAX_FILE_BYTES = 512 * 1024
const SKIP = /(^|\/)(node_modules|\.ventriee|dist|build|\.next|coverage)\/|\.(png|jpe?g|gif|webp|ico|svgz?|woff2?|ttf|otf|mp4|webm|pdf|zip|gz|min\.js|map)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/i

/** Data, prose and generated schema files: repeated lines in them are not copied logic, and their length is not bloat. */
const DATA = /\.(jsonc?|sql|mdx?|txt|csv|ya?ml|toml|snap)$/i

/** A tag, its end, or one attribute of it. */
const MARKUP_LINE = /^(<\/?[A-Za-z>]|\/?>|[a-zA-Z-]+=["'{`])/
/** Tests repeat their setup on purpose, so a copy in one is worth a mention, never a rework round. */
const TEST = /(^|\/)(tests?|__tests__|e2e)\/|[._-](test|spec)\.[cm]?[jt]sx?$/i

const TRIVIAL = /^[\s{}()[\];,.:=<>/\\|&!+*'"`~-]*$/
/** One attribute with a fixed value, such as strokeWidth="1.8": markup every icon repeats, not logic. */
const ATTRIBUTE = /^[A-Za-z][\w:-]*=("[^"]*"|\{[\d.]+\})$/
const KEYWORD = /^(else|try|finally|break|continue|return|default)$/
/** An exported name is the file's public surface, so nothing inside the diff has to use it. */
const DECL = /^(\s*)(export\s+)?(?:default\s+)?(?:async\s+)?(?:function\s*\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/

/** A line worth comparing for duplication: real content, not a brace or a stray keyword. */
function significant(text: string): string | null {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length < 6 || TRIVIAL.test(t) || KEYWORD.test(t) || ATTRIBUTE.test(t)) return null
  return t
}

/** Packages the product itself ships with. */
function runtime(manifest: string): string[] {
  try { return Object.keys((JSON.parse(manifest) as { dependencies?: object }).dependencies ?? {}) } catch { return [] }
}

const identifiers = (text: string) => new Map((text.match(/[A-Za-z_$][\w$]*/g) ?? []).map((w) => [w, 1] as const).reduce((m, [w]) => m.set(w, (m.get(w) ?? 0) + 1), new Map<string, number>()))

const declaration = (line: string) => {
  const m = DECL.exec(line)
  return m ? { name: m[3]!, exported: Boolean(m[2]) } : null
}

/**
 * The lean-code screen (R17, extended by R25). Deterministic and offline: it reads the
 * diff this task produced and names bloat a worker can remove. Duplication blocks on the
 * diff alone. The other three block only when the evidence is whole: every project file
 * was read, so "nothing uses it" is proven rather than guessed. With a partial walk they
 * stay advisory, because a false block costs a whole rework round. Never throws; no
 * change is a pass.
 */
export function leanCheck(files: LeanFile[], options: LeanOptions = {}): LeanReport {
  const findings: LeanFinding[] = []
  const all = files.flatMap((f) => f.added.map((l) => l.text))
  const joined = all.join('\n')
  const counts = identifiers(joined)
  // The manifest's own text is not evidence that a package is used, so it is left out.
  const haystack = `${files.filter((f) => !/(^|\/)package\.json$/.test(f.path)).map((f) => [f.path, ...f.added.map((l) => l.text)].join('\n')).join('\n')}`
  // A whole-project text turns "nothing in this diff uses it" into "nothing uses it".
  const project = options.project ?? null
  const task = options.task ?? ''
  /** How many times `name` appears as a word in the project, declaration included. */
  const mentions = (name: string): number => project === null ? 0 : (project.match(new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')) ?? []).length

  // 1. Duplicated logic: the same run of significant lines added twice. The index is
  // shared across files, so a helper copy-pasted into a second file is caught too.
  const seen = new Map<string, { path: string; line: number }>()
  for (const file of files) {
    if (DATA.test(file.path)) continue
    const lines = file.added
      .map((l) => ({ text: significant(l.text), n: l.n }))
      .filter((l): l is { text: string; n: number } => l.text !== null)
    for (let i = 0; i + WINDOW <= lines.length; i++) {
      const win = lines.slice(i, i + WINDOW)
      const key = win.map((w) => w.text).join('\n')
      const first = seen.get(key)
      if (!first) { seen.set(key, { path: file.path, line: win[0].n }); continue }
      // Two cards with the same tags are layout, not copied logic. Sending finished pages back over it cost a 20-minute session.
      const markup = win.filter((w) => MARKUP_LINE.test(w.text)).length * 2 >= WINDOW
      findings.push({
        rule: 'duplicate', severity: markup || TEST.test(file.path) || TEST.test(first.path) ? 'advisory' : 'blocking', path: file.path, line: win[0].n,
        message: `${WINDOW} lines repeat ${first.path}:${first.line}; keep one copy and call it from both places`
      })
      // One finding per copied block: the overlapping windows that follow are the same copy.
      i += WINDOW - 1
    }
  }

  // 2. New dependencies. A package the task asked for is expected, so it is not a
  // finding at all. One nothing imports in the whole project blocks.
  for (const file of files) {
    if (!/(^|\/)package\.json$/.test(file.path) || file.after == null) continue
    for (const name of addedDependencies(file.before ?? null, file.after)) {
      if (haystack.includes(name) || task.includes(name)) continue
      // Used by the compiler or the framework, never imported.
      if (/^(@types\/|(typescript|react-dom|sharp)$)/.test(name) || options.peers?.includes(name)) continue
      // A build tool is run, not imported, so only a package the product ships can be proven unused.
      const unused = project !== null && mentions(name) === 0 && runtime(file.after).includes(name)
      findings.push({
        rule: 'new-dependency', severity: unused ? 'blocking' : 'advisory', path: file.path, line: null,
        message: unused
          ? `"${name}" was added to the dependencies but nothing in the project imports it and the task never asked for it; remove it`
          : `"${name}" was added to the dependencies but nothing in this change imports or mentions it`
      })
    }
  }

  // 3. Dead code: a declaration nothing references. An exported one is the file's public
  // surface, so it is never blocked. A private one that this change uses is fine. One that
  // nothing in the change uses blocks only when the whole project was read and the name
  // appears nowhere else either.
  for (const file of files) {
    for (const line of file.added) {
      const decl = declaration(line.text)
      if (!decl || decl.exported || (counts.get(decl.name) ?? 0) > 1) continue
      const uses = mentions(decl.name)
      if (project !== null && uses > 1) continue
      // uses === 1 is the declaration itself, so the file was read and nothing else
      // names it. uses === 0 means the walk never covered the file, so nothing is proven.
      const proven = project !== null && uses === 1
      findings.push({
        rule: 'dead-code', severity: proven ? 'blocking' : 'advisory', path: file.path, line: line.n,
        message: proven
          ? `"${decl.name}" is declared but nothing in the project uses it; remove it, or export it as real API`
          : `"${decl.name}" is declared but nothing in this change uses it; confirm a file outside the diff needs it`
      })
    }
  }

  // 4. Oversized: a change far larger than the task's own difficulty is bloat, and blocks
  // when the planner stated a difficulty; otherwise it advises splitting rather than
  // failing work whose size nobody estimated.
  // "high" has no upper size (a whole app foundation is one task), and a worker cannot split its own task.
  const expected = options.difficulty && options.difficulty !== 'high' ? DIFFICULTY_LINES[options.difficulty] : null
  const code = files.filter((f) => !DATA.test(f.path)).reduce((n, f) => n + f.added.length, 0)
  if (expected !== null && code > expected * 2) {
    findings.push({
      rule: 'oversized', severity: 'blocking', path: files[0]?.path ?? '', line: null,
      message: `this task added ${code} lines of code across ${files.length} file(s), more than twice the ${expected} expected of a ${options.difficulty} task; split it or cut what the task does not need`
    })
  } else if (code > OVERSIZE_LINES) {
    findings.push({
      rule: 'oversized', severity: 'advisory', path: files[0]?.path ?? '', line: null,
      message: `this task added ${code} lines of code across ${files.length} file(s); split work this size into smaller tasks`
    })
  }

  const blocking = findings.filter((f) => f.severity === 'blocking')
  const advisory = findings.length - blocking.length
  const named = findings.slice(0, 3).map((f) => `${f.path}${f.line ? `:${f.line}` : ''}: ${f.message}`).join('; ')
  return {
    ran: true,
    ok: blocking.length === 0,
    findings,
    summary: findings.length
      ? `lean check: ${blocking.length} blocking, ${advisory} advisory in ${all.length} added line(s) across ${files.length} file(s). ${named}`
      : `lean check: no bloat found in ${all.length} added line(s) across ${files.length} file(s)`,
    reason: ''
  }
}

/**
 * Dependency names present after the change and absent before it. Reading both whole
 * manifests is what tells a dependency apart from a field like "version" that also
 * looks like `"name": "value"`. An unreadable side makes "new" unknowable, so nothing
 * is reported rather than failing a task for the gate's own limitation.
 */
export function addedDependencies(before: string | null, after: string | null): string[] {
  const parse = (text: string | null): Record<string, string> | null => {
    if (text === null) return null
    try {
      const pkg = JSON.parse(text) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; peerDependencies?: Record<string, string> }
      return { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}), ...(pkg.peerDependencies ?? {}) }
    } catch {
      return null
    }
  }
  const next = parse(after)
  if (!next) return []
  // A manifest that did not exist before is genuinely all-new; one that exists but does
  // not parse makes the answer unknowable, so nothing is claimed.
  const old = before === null ? {} : parse(before)
  if (!old) return []
  return Object.keys(next).filter((name) => !(name in old))
}

/**
 * Parse a unified diff into added lines with their line numbers in the new file.
 * `+++ /dev/null` is a deletion, so it has no added lines and is dropped.
 */
export function parseDiff(raw: string): LeanFile[] {
  const out: LeanFile[] = []
  let current: LeanFile | null = null
  let next = 0
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('+++ ')) {
      const path = line.slice(4).replace(/^b\//, '').trim()
      current = path === '/dev/null' ? null : { path: path.replace(/\\/g, '/'), added: [] }
      if (current && !SKIP.test(current.path)) out.push(current)
      else current = null
      continue
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (hunk) { next = Number(hunk[1]); continue }
    if (!current) continue
    if (line.startsWith('+')) { current.added.push({ n: next, text: line.slice(1) }); next++ }
    else if (!line.startsWith('-')) next++
  }
  return out.filter((h) => h.added.length)
}

/**
 * The diff the task produced, read from the workspace's own git, screened against the
 * whole project so "nothing uses it" is a fact. Files the studio wrote are untracked in
 * the worker's workspace, and a diff cannot show them without staging files the owner
 * never asked to stage, so those are read whole. Not a git repository, or no text change
 * at all, comes back as ran:false with the reason, never as a pass.
 */
/** Paths in `git status --porcelain` output; an untracked folder keeps its trailing slash. */
export function porcelainPaths(status: string): string[] {
  // The status code is one or two characters and a space. Output that was trimmed has lost the
  // first line's leading space, so a fixed slice(3) cut "src/a.ts" to "rc/a.ts".
  return status.split(/\r?\n/).map((l) => /^[ MTADRCU?!]{1,2} (.+)$/.exec(l)?.[1]).filter((p): p is string => !!p?.trim())
    .map((p) => p.split(' -> ').pop()!.replace(/^"|"$/g, '').replace(/\\/g, '/'))
}

export async function leanGate(root: string, options: { difficulty?: Difficulty | null; task?: string; preexisting?: string[] } = {}): Promise<LeanReport> {
  const empty = (reason: string): LeanReport => ({ ran: false, ok: true, findings: [], summary: `lean check skipped: ${reason}`, reason })
  if (!existsSync(root)) return empty('the workspace does not exist')
  const git = (args: string[]) => run('git', args, { cwd: root, windowsHide: true, timeout: 30_000, maxBuffer: 32 * 1024 * 1024 })
  try {
    await git(['rev-parse', '--show-toplevel'])
  } catch {
    return empty('the project is not a Git repository, so there is no diff to screen')
  }

  let files: LeanFile[] = []
  try {
    const { stdout } = await git(['diff', '--unified=0', '--no-color', 'HEAD', '--', '.', ':(exclude)node_modules', ':(exclude).ventriee'])
    files = parseDiff(stdout)
  } catch { files = [] }

  try {
    const { stdout } = await git(['ls-files', '--others', '--exclude-standard', '--', '.', ':(exclude)node_modules', ':(exclude).ventriee'])
    for (const path of stdout.split(/\r?\n/).map((p) => p.trim().replace(/\\/g, '/')).filter(Boolean)) {
      if (files.some((f) => f.path === path) || SKIP.test(path)) continue
      const full = join(root, path)
      try {
        if (!existsSync(full)) continue
        const text = readFileSync(full, 'utf8')
        if (text.length > MAX_FILE_BYTES || text.includes('\u0000')) continue
        files.push({ path, added: text.split(/\r?\n/).map((line, i) => ({ n: i + 1, text: line })) })
      } catch { /* an unreadable file is not a finding */ }
    }
  } catch { /* a repository without an index still has the diff above */ }

  // Changes that were in the workspace before the task started are the owner's, not the task's.
  // Filtered before the size cap, so they cannot crowd out the task's own lines either.
  const mine = (path: string) => !(options.preexisting ?? []).some((p) => p.endsWith('/') ? path.startsWith(p) : path === p)
  files = files.filter((f) => mine(f.path))

  // The old and new manifest, so a dependency already present is not reported as new.
  for (const file of files) {
    if (!/(^|\/)package\.json$/.test(file.path)) continue
    try {
      file.after = readFileSync(join(root, file.path), 'utf8')
    } catch { continue }
    try {
      file.before = (await git(['show', `HEAD:${file.path}`])).stdout
    } catch { file.before = null }
  }

  const before = files.reduce((n, f) => n + f.added.length, 0)
  if (before > MAX_ADDED) {
    let left = MAX_ADDED
    for (const file of files) {
      file.added = file.added.slice(0, Math.max(0, left))
      left -= file.added.length
    }
  }
  files = files.filter((f) => f.added.length)
  if (!files.length) return { ran: true, ok: true, findings: [], summary: 'lean check: nothing to screen, the task changed no text files', reason: '' }
  // The whole project, so an unused declaration or dependency is proven unused rather
  // than merely unmentioned in the diff. A walk that hit its cap cannot prove it, so it
  // is reported as unknown and those findings stay advisory.
  const walk = collectFiles(root)
  // The manifests are left out: a package naming itself in package.json is not a use.
  const project = walk.truncated ? null : walk.files.filter((f) => !/(^|\/)package\.json$/.test(f.path)).map((f) => f.text).join('\n')
  // Installed packages say which others they need beside them; those are used without an import.
  const peers = files.flatMap((f) => addedDependencies(f.before ?? null, f.after ?? null)).flatMap((name) => {
    try {
      return Object.keys((JSON.parse(readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8')) as { peerDependencies?: object }).peerDependencies ?? {})
    } catch { return [] }
  })
  const report = leanCheck(files, { difficulty: options.difficulty ?? null, task: options.task ?? '', project, peers })
  const capped = before > MAX_ADDED ? ` (screened the first ${MAX_ADDED} added lines)` : ''
  const partial = project === null ? ' (the project is too large to read whole, so unused code is advisory)' : ''
  return capped || partial ? { ...report, summary: `${report.summary}${capped}${partial}` } : report
}

/** Blocking findings, shaped for the rework message and the task's review field. */
export function leanFailure(report: LeanReport): string {
  const blocking = report.findings.filter((f) => f.severity === 'blocking')
  if (!blocking.length) return report.summary
  return blocking.map((f) => `${f.path}${f.line ? `:${f.line}` : ''}: ${f.message}`).join('\n')
}

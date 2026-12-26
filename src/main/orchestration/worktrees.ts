import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { stopStrays } from './strays'

const run = promisify(execFile)
const BRANCH_PREFIX = 'ventriee/task-'
/** Where the work of an attempt that was not merged waits for the next one. Not a branch, so the owner's list stays clean. */
const savedRef = (taskId: string) => `refs/ventriee/saved/${taskId}`
/** Never committed from a task worktree: studio mail, Freebuff's own folder and the linked dependencies folder. */
const PRIVATE = ['.ventriee', '.freebuff', 'node_modules']
const EXCLUDE = PRIVATE.map((path) => `:(exclude)${path}`)
const same = (a: string, b: string) => { const n = (p: string) => realpathSync.native(p); return process.platform === 'win32' ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b) }

/** Unlink the node_modules link first, so deleting a worktree can never reach into the project's real dependencies. */
function deleteTree(path: string) {
  const deps = join(path, 'node_modules')
  try { if (lstatSync(deps).isSymbolicLink()) unlinkSync(deps) } catch { /* not linked */ }
  rmSync(path, { recursive: true, force: true })
}

/** Delete a worktree, stopping what still runs in it when that is what holds the folder. */
async function clearTree(path: string) {
  try { deleteTree(path) } catch {
    await stopStrays(path)
    // Windows lets go of a folder a moment after the program in it ends.
    await new Promise((done) => setTimeout(done, 500))
    deleteTree(path)
  }
}

export interface TaskWorktree {
  path: string; branch: string; taskId: string; keepBranch?: boolean
  /** The last attempt's files are in it, with the files where they clash with newer work. */
  restored?: { conflicts: string[] }
}
export type MergeResult =
  | { ok: true; merged: boolean; detail: string }
  | { ok: false; conflicts: string[]; detail: string }

/**
 * One git worktree per code-writing task, under the app's data folder, so parallel
 * workers never write the same files. Finished work is merged back into the project's
 * checked-out branch one task at a time; a conflict is aborted, never forced.
 */
export class WorktreeService {
  /** Merges into one project run one after another. */
  private merging = new Map<string, Promise<unknown>>()

  constructor(private dataDir: string) {}

  private async git(cwd: string, args: string[]) {
    const { stdout } = await run('git', ['-c', 'user.name=Ventriee', '-c', 'user.email=worktrees@ventriee.local', '-c', 'commit.gpgsign=false', ...args],
      { cwd, windowsHide: true, timeout: 120_000, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
    return stdout
  }

  private dir(projectId: string, taskId = '') {
    if (!/^[A-Za-z0-9_-]+$/.test(projectId) || (taskId && !/^[A-Za-z0-9_-]+$/.test(taskId))) throw new Error('Invalid id')
    return join(this.dataDir, 'worktrees', projectId, taskId)
  }

  /** Owner changes the studio did not make; .ventriee is studio mail and never counts. */
  private async dirty(root: string) {
    return (await this.git(root, ['status', '--porcelain', '--', '.', ...EXCLUDE])).trim()
  }

  /** Why this project cannot use worktrees, or null when it can. */
  async unavailable(root: string): Promise<string | null> {
    try {
      const top = (await this.git(root, ['rev-parse', '--show-toplevel'])).trim()
      if (!same(top, root)) return 'the project is inside another repository'
    } catch { return 'the project is not a Git repository' }
    if (!(await this.git(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).then(() => true, () => false))) return 'the repository has no commits yet'
    // shortcut: uncommitted owner work means fall back; stashing it with the owner's approval is not built yet.
    if (await this.dirty(root)) return 'the project has uncommitted changes'
    return null
  }

  /**
   * Give a brand-new project folder a repository with one commit, so its tasks get their own
   * copies from the first run. Only for a folder that was empty: older work stays the owner's to commit.
   */
  async start(root: string) {
    if (await this.unavailable(root) !== 'the project is not a Git repository') return
    const ignore = join(root, '.gitignore')
    if (!existsSync(ignore)) writeFileSync(ignore, 'node_modules/\n.env\n.ventriee/\n', 'utf8')
    await this.git(root, ['init', '--quiet'])
    await this.git(root, ['add', '-A'])
    await this.git(root, ['commit', '--quiet', '-m', 'Start'])
  }

  /**
   * Commit files the studio itself wrote, and only those. Left uncommitted they count as the
   * owner's changes: tasks then share one folder, and a task's own copy would not have them.
   */
  async record(root: string, files: string[], message: string) {
    if (!same((await this.git(root, ['rev-parse', '--show-toplevel'])).trim(), root)) return
    await this.git(root, ['add', '--', ...files])
    await this.git(root, ['commit', '--quiet', '-m', message, '--only', '--', ...files])
  }

  async create(projectId: string, root: string, taskId: string): Promise<TaskWorktree> {
    let path = this.dir(projectId, taskId)
    let branch = `${BRANCH_PREFIX}${taskId}`
    // A leftover from an earlier attempt of the same task: start clean from the current HEAD.
    mkdirSync(this.dir(projectId), { recursive: true })
    try {
      await this.remove(root, { path, branch, taskId })
      await this.git(root, ['worktree', 'add', '--quiet', '-b', branch, path, 'HEAD'])
    } catch {
      // A program that outlived the last attempt still holds the old folder (Windows locks it): use a new one.
      const again = `${taskId}-${Date.now().toString(36)}`
      path = this.dir(projectId, again)
      branch = `${BRANCH_PREFIX}${again}`
      await this.git(root, ['worktree', 'add', '--quiet', '-b', branch, path, 'HEAD'])
    }
    const restored = await this.restore(path, taskId)
    // Workers run the project's typecheck and tests; reinstalling dependencies per task would take minutes.
    if (existsSync(join(root, 'node_modules')) && !existsSync(join(path, 'node_modules'))) {
      try { symlinkSync(join(root, 'node_modules'), join(path, 'node_modules'), 'junction') } catch { /* the worker can install */ }
    }
    return { path, branch, taskId, ...(restored ? { restored } : {}) }
  }

  /** Put the last attempt's files into a new worktree, staged, on top of the project as it is now. */
  private async restore(path: string, taskId: string): Promise<TaskWorktree['restored']> {
    const saved = await this.git(path, ['rev-parse', '--verify', '--quiet', savedRef(taskId)]).then((sha) => sha.trim(), () => '')
    if (!saved) return undefined
    let conflicts: string[] = []
    try { await this.git(path, ['cherry-pick', '--no-commit', saved]) } catch {
      conflicts = (await this.git(path, ['diff', '--name-only', '--diff-filter=U'])).split('\n').filter(Boolean)
      if (!conflicts.length) { await this.git(path, ['reset', '--hard', '--quiet']); return undefined }
      await this.git(path, ['add', '-A'])
    }
    return { conflicts }
  }

  /** Whether an earlier attempt of this task is already merged; Git remembers it across restarts. */
  async landed(root: string, taskId: string): Promise<boolean> {
    return !!(await this.git(root, ['log', '-1', '--format=%h', '--merges', '--fixed-strings', `--grep=(${BRANCH_PREFIX}${taskId}`]).catch(() => '')).trim()
  }

  /** Keep what this attempt wrote for the next one; forget it once it is merged. */
  async save(root: string, wt: TaskWorktree) {
    await this.commit(wt, `Unmerged attempt: ${wt.taskId}`)
    const base = (await this.git(root, ['merge-base', 'HEAD', wt.branch])).trim()
    if (!(await this.git(root, ['diff', '--name-only', base, wt.branch])).trim()) {
      await this.git(root, ['update-ref', '-d', savedRef(wt.taskId)])
      return
    }
    const sha = (await this.git(root, ['commit-tree', `${wt.branch}^{tree}`, '-p', base, '-m', `Unmerged attempt: ${wt.taskId}`])).trim()
    await this.git(root, ['update-ref', savedRef(wt.taskId), sha])
  }

  private async commit(wt: TaskWorktree, message: string) {
    await this.git(wt.path, ['add', '-A'])
    await this.git(wt.path, ['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', ...PRIVATE])
    if ((await this.git(wt.path, ['diff', '--cached', '--name-only'])).trim()) await this.git(wt.path, ['commit', '--quiet', '-m', message])
  }

  /** Commit the task's changes on its branch and merge them into the project's current branch. */
  async integrate(root: string, wt: TaskWorktree, title: string): Promise<MergeResult> {
    const key = resolve(root).toLowerCase()
    const next = (this.merging.get(key) ?? Promise.resolve()).then(() => this.mergeNow(root, wt, title))
    this.merging.set(key, next.catch(() => undefined))
    return next
  }

  private async mergeNow(root: string, wt: TaskWorktree, title: string): Promise<MergeResult> {
    if (wt.restored?.conflicts.length) {
      const open = (await this.git(wt.path, ['grep', '-lE', '^(<<<<<<<|>>>>>>>) ', '--', ...wt.restored.conflicts]).catch(() => '')).split('\n').filter(Boolean)
      if (open.length) return { ok: false, conflicts: open, detail: `conflict markers are still in ${open.join(', ')}` }
    }
    await this.commit(wt, `Ventriee task: ${title.slice(0, 160)}`)
    const ahead = Number((await this.git(root, ['rev-list', '--count', `HEAD..${wt.branch}`])).trim())
    if (!ahead) return { ok: true, merged: false, detail: 'nothing to merge' }
    // An aborted merge can lose uncommitted edits, so never merge over the owner's work: keep the branch instead.
    if (await this.dirty(root)) {
      wt.keepBranch = true
      return { ok: false, conflicts: [], detail: `the project has uncommitted changes; the task's work is kept on branch ${wt.branch}` }
    }
    try {
      await this.git(root, ['merge', '--no-ff', '--no-edit', '-m', `Merge ${title.slice(0, 160)} (${wt.branch})`, wt.branch])
      return { ok: true, merged: true, detail: `merged ${wt.branch}` }
    } catch (error) {
      const conflicts = (await this.git(root, ['diff', '--name-only', '--diff-filter=U']).catch(() => '')).split('\n').filter(Boolean)
      await this.git(root, ['merge', '--abort']).catch(() => undefined)
      if (!conflicts.length) wt.keepBranch = true
      return { ok: false, conflicts, detail: conflicts.length ? `conflicts in ${conflicts.join(', ')}` : `merge failed (${(error as Error).message.slice(0, 300)}); kept on branch ${wt.branch}` }
    }
  }

  /** Remove the worktree and, unless its work is being kept for the owner, its branch. */
  async remove(root: string, wt: TaskWorktree) {
    if (existsSync(wt.path)) await clearTree(wt.path)
    await this.git(root, ['worktree', 'prune']).catch(() => undefined)
    if (!wt.keepBranch) await this.git(root, ['branch', '-D', wt.branch]).catch(() => undefined)
  }

  /**
   * After a crash or restart: drop every task worktree of this project and the task
   * branches that hold nothing unmerged. A branch with unmerged commits is kept and
   * returned, since only the owner may throw that work away.
   */
  async recover(projectId: string, root: string): Promise<string[]> {
    const base = this.dir(projectId)
    if (existsSync(base)) for (const name of readdirSync(base)) {
      try { await clearTree(join(base, name)) } catch { /* still in use; the next start removes it */ }
    }
    let listed: string
    try {
      await this.git(root, ['worktree', 'prune'])
      listed = await this.git(root, ['branch', '--list', `${BRANCH_PREFIX}*`, '--format=%(refname:short)'])
    } catch { return [] }
    const branches = listed.split('\n').map((b) => b.trim()).filter(Boolean)
    const kept: string[] = []
    for (const branch of branches) {
      const merged = await this.git(root, ['branch', '-d', branch]).then(() => true, () => false)
      if (!merged) kept.push(branch)
    }
    return kept
  }
}

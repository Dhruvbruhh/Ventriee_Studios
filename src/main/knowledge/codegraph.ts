import { execFile } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Code map from graphify (pip install graphifyy): an AST graph of the project, built
 * with no model calls, queried per brief or task so planners and workers see which
 * files and symbols connect. Optional: when graphify is not installed every call
 * returns '' and nothing else changes.
 */

const STALE_MS = 10 * 60_000
const OUT = 'graphify-out'

type Run = (args: string[], cwd: string, timeoutMs: number) => Promise<{ ok: boolean; out: string }>

const execRun: Run = (args, cwd, timeoutMs) =>
  new Promise((resolve) => {
    const [cmd, ...rest] = args
    execFile(cmd, rest, { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }, (error, stdout) => {
      resolve({ ok: !error, out: String(stdout ?? '') })
    })
  })

export class CodeGraph {
  private launcher: string[] | null | undefined
  private building = new Set<string>()

  constructor(private run: Run = execRun) {}

  /** `graphify` on PATH, else `python -m graphify`, else null (cached after the first look). */
  async available(): Promise<string[] | null> {
    if (this.launcher !== undefined) return this.launcher
    for (const candidate of [['graphify'], ['python', '-m', 'graphify'], ['py', '-m', 'graphify']]) {
      const probe = await this.run([...candidate, '--help'], process.cwd(), 15_000)
      if (probe.ok && /graphify/i.test(probe.out)) return (this.launcher = candidate)
    }
    return (this.launcher = null)
  }

  /**
   * Rebuild the graph in the background when it is missing or older than STALE_MS.
   * Never awaited by callers that are about to plan: a missing graph just means no map yet.
   */
  refresh(projectPath: string): Promise<void> {
    if (this.building.has(projectPath)) return Promise.resolve()
    const graph = join(projectPath, OUT, 'graph.json')
    if (existsSync(graph) && Date.now() - statSync(graph).mtimeMs < STALE_MS) return Promise.resolve()
    this.building.add(projectPath)
    return (async () => {
      try {
        const launcher = await this.available()
        if (!launcher) return
        keepOutOfGit(projectPath)
        await this.run([...launcher, 'update', '.'], projectPath, 3 * 60_000)
      } finally {
        this.building.delete(projectPath)
      }
    })()
  }

  /** The graph's answer for this question, as a prompt block; '' when there is no graph or no answer. */
  async context(projectPath: string, question: string, maxChars = 3000): Promise<string> {
    void this.refresh(projectPath)
    const graph = join(projectPath, OUT, 'graph.json')
    if (!existsSync(graph)) return ''
    const launcher = await this.available()
    if (!launcher) return ''
    const q = question.replace(/\s+/g, ' ').trim().slice(0, 300)
    if (!q) return ''
    const result = await this.run([...launcher, 'query', q, '--graph', graph, '--budget', '800'], projectPath, 20_000)
    return result.ok ? codeMapBlock(result.out, maxChars) : ''
  }
}

/** Keep only the graph lines (NODE/EDGE and the summary), drop tips, cap the size. */
export function codeMapBlock(raw: string, maxChars = 3000): string {
  const lines = raw.split(/\r?\n/).filter((l) => /^(Graph:|NODE |EDGE |\S+ --)/.test(l.trim()))
  if (!lines.some((l) => l.startsWith('NODE'))) return ''
  let body = ''
  for (const line of lines) {
    if (body.length + line.length + 1 > maxChars) break
    body += `${line}\n`
  }
  return `Code map (graphify: files and symbols related to this work; src= is the file, loc= the line):\n${body.trimEnd()}`
}

/** graphify-out/ is a local cache: add it to .git/info/exclude so it never shows as a change. */
function keepOutOfGit(projectPath: string) {
  try {
    const info = join(projectPath, '.git', 'info')
    if (!existsSync(join(projectPath, '.git'))) return
    mkdirSync(info, { recursive: true })
    const exclude = join(info, 'exclude')
    const current = existsSync(exclude) ? readFileSync(exclude, 'utf8') : ''
    if (!current.split(/\r?\n/).includes(`${OUT}/`)) appendFileSync(exclude, `${current && !current.endsWith('\n') ? '\n' : ''}${OUT}/\n`)
  } catch {
    // a worktree's .git is a file; the map still works, it just may show as untracked
  }
}

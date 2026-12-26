import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { GraphifyTool } from './graphifyTool'

/**
 * Code map from graphify: a graph of the project's files and symbols, built on this computer
 * with no model calls, queried per brief or task so planners and workers see which files and
 * symbols connect. Never a gate: until graphify is ready every call returns '' and nothing
 * else changes.
 */

/** A rebuild only reads changed files (about 3 seconds), so the map may follow each task. */
const STALE_MS = 60_000
/** The longest a plan or task waits for a fresh map; a bigger project keeps building behind it. */
const WAIT_MS = 15_000
const OUT = 'graphify-out'

type Run = (args: string[], cwd: string, timeoutMs: number) => Promise<{ ok: boolean; out: string }>

const execRun: Run = (args, cwd, timeoutMs) =>
  new Promise((resolve) => {
    const [cmd, ...rest] = args
    // No AI keys and no question log: the map never leaves this computer.
    const env: NodeJS.ProcessEnv = { ...process.env, PYTHONIOENCODING: 'utf-8', GRAPHIFY_QUERY_LOG_DISABLE: '1' }
    delete env.GEMINI_API_KEY
    delete env.GOOGLE_API_KEY
    execFile(cmd, rest, { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024, env }, (error, stdout, stderr) => {
      resolve({ ok: !error, out: String(stdout ?? '') || String(stderr ?? '') })
    })
  })

const graphFile = (projectPath: string) => join(projectPath, OUT, 'graph.json')

export class CodeGraph {
  private own: string[] | null | undefined
  private building = new Map<string, Promise<void>>()

  constructor(private run: Run = execRun, private tool?: Pick<GraphifyTool, 'path' | 'ensure' | 'lastError'>) {}

  /** Ventriee's own graphify; while that is still installing, one the owner installed. */
  async available(): Promise<string[] | null> {
    const ready = this.tool?.path()
    if (ready) return [ready]
    void this.tool?.ensure()
    if (this.own !== undefined) return this.own
    for (const candidate of [['graphify'], ['python', '-m', 'graphify'], ['py', '-m', 'graphify']]) {
      const probe = await this.run([...candidate, '--help'], process.cwd(), 15_000)
      if (probe.ok && /graphify/i.test(probe.out)) return (this.own = candidate)
    }
    return (this.own = null)
  }

  /** Rebuild the map when it is missing or older than STALE_MS; callers at the same time share one build. */
  refresh(projectPath: string): Promise<void> {
    const running = this.building.get(projectPath)
    if (running) return running
    const graph = graphFile(projectPath)
    if (existsSync(graph) && Date.now() - statSync(graph).mtimeMs < STALE_MS) return Promise.resolve()
    const work = (async () => {
      const launcher = await this.available()
      if (launcher) await this.update(launcher, projectPath)
    })().finally(() => this.building.delete(projectPath))
    this.building.set(projectPath, work)
    return work
  }

  private update(launcher: string[], projectPath: string) {
    keepOutOfGit(projectPath)
    return this.run([...launcher, 'update', '.'], projectPath, 15 * 60_000)
  }

  /** The map's answer for this question, as a prompt block; '' when there is no map or no answer. */
  async context(projectPath: string, question: string, maxChars = 3000): Promise<string> {
    let timer: NodeJS.Timeout | undefined
    await Promise.race([this.refresh(projectPath).catch(() => undefined), new Promise((r) => { timer = setTimeout(r, WAIT_MS) })])
    clearTimeout(timer)
    const result = await this.query(projectPath, question)
    return result.ok ? codeMapBlock(result.out, maxChars) : ''
  }

  async query(projectPath: string, question: string): Promise<{ ok: boolean; out: string }> {
    const q = question.replace(/\s+/g, ' ').trim().slice(0, 300)
    if (!q) return { ok: false, out: 'Empty question' }
    const graph = graphFile(projectPath)
    const launcher = existsSync(graph) ? await this.available() : null
    if (!launcher) return { ok: false, out: 'There is no code map yet' }
    return this.run([...launcher, 'query', q, '--graph', graph, '--budget', '800'], projectPath, 20_000)
  }

  /** The owner pressed Build: installs graphify first when needed. */
  async build(projectPath: string): Promise<{ ok: boolean; out: string }> {
    await this.tool?.ensure(true)
    const launcher = await this.available()
    if (!launcher) return { ok: false, out: this.tool?.lastError || 'The code map could not be set up. Check your internet connection and try again.' }
    await this.building.get(projectPath)
    const r = await this.update(launcher, projectPath)
    return !r.ok && /No code files found/i.test(r.out) ? { ok: false, out: 'There is no code in this project yet' } : r
  }

  async status(projectPath: string): Promise<{ installed: boolean; indexed: boolean; nodes: number }> {
    const graph = graphFile(projectPath)
    const indexed = existsSync(graph)
    let nodes = 0
    if (indexed) {
      try {
        const parsed = JSON.parse(readFileSync(graph, 'utf8'))
        nodes = Array.isArray(parsed?.nodes) ? parsed.nodes.length : 0
      } catch { /* unreadable: shown as 0 */ }
    }
    return { installed: Boolean(this.tool?.path() ?? this.own), indexed, nodes }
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

/** The map is a local cache. Its folder ignores itself, which also holds when git is set up later. */
function keepOutOfGit(projectPath: string) {
  try {
    const file = join(projectPath, OUT, '.gitignore')
    if (existsSync(file)) return
    mkdirSync(join(projectPath, OUT), { recursive: true })
    writeFileSync(file, '*\n')
  } catch { /* the map still works, it just may show as untracked */ }
}

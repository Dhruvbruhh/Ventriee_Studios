import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findExecutable, spawnTool } from './lsp'

/** One project verification command, named the way its manifest names it. */
export interface ProjectCheck { label: string; command: string; args: string[] }
export interface CheckRun { label: string; ok: boolean; detail: string }
export interface CheckOutcome { ran: boolean; ok: boolean; runs: CheckRun[]; reason: string }

/** Run a command and return whether it exited cleanly plus its combined output. */
export type CheckExec = (command: string, args: string[], cwd: string, timeoutMs: number) => Promise<{ ok: boolean; out: string }>

/** The real runner: spawn through the same helper the test panel uses, which handles Windows .cmd shims. */
const execCaptureTool: CheckExec = (command, args, cwd, timeoutMs) => new Promise((resolve) => {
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

/**
 * The checks a project declares for itself, from its own manifest. Only commands the
 * project already ships (a script, a compiler) are used: nothing is invented and no
 * dependency is added.
 *
 * `merge` is the gate before integration: typecheck and build only, because a project's
 * suite is often longer than a build and the task's own deliverable is what is being
 * merged. `repair` is the post-delivery pass (R18): the same checks plus the project's
 * own test command, which is exactly what a finished project should satisfy.
 */
export function detectChecks(root: string, scope: 'merge' | 'repair' = 'merge'): ProjectCheck[] {
  const out: ProjectCheck[] = []
  const pkg = read(root, 'package.json')
  if (pkg) {
    let scripts: Record<string, unknown> = {}
    try { scripts = (JSON.parse(pkg) as { scripts?: Record<string, unknown> }).scripts ?? {} } catch { scripts = {} }
    const names = scope === 'repair' ? ['typecheck', 'build', 'test'] : ['typecheck', 'build']
    for (const name of names) {
      if (typeof scripts[name] === 'string' && (scripts[name] as string).trim()) out.push({ label: `npm run ${name}`, command: 'npm', args: ['run', name] })
    }
  }
  if (read(root, 'Cargo.toml')) out.push({ label: 'cargo check', command: 'cargo', args: ['check'] })
  if (read(root, 'go.mod')) out.push({ label: 'go build', command: 'go', args: ['build', './...'] })
  return out
}

/**
 * Run the project's own checks in a workspace before its work is merged. A failing
 * check stops the sequence at that command: later checks would repeat the same broken
 * state and cost the owner time. Never throws; a check that could not run at all is
 * reported as not run rather than as a pass.
 */
export async function runChecks(root: string, exec: CheckExec = execCaptureTool, timeoutMs = 300_000, scope: 'merge' | 'repair' = 'merge'): Promise<CheckOutcome> {
  const checks = detectChecks(root, scope)
  if (!checks.length) return { ran: false, ok: true, runs: [], reason: scope === 'repair' ? 'the project declares no typecheck, build or test command' : 'the project declares no typecheck or build command' }
  const runs: CheckRun[] = []
  for (const check of checks) {
    let result: { ok: boolean; out: string }
    try {
      result = await exec(check.command, check.args, root, timeoutMs)
    } catch (error) {
      result = { ok: false, out: (error as Error).message }
    }
    runs.push({ label: check.label, ok: result.ok, detail: result.out.trim().slice(0, 1500) })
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

import type { CheckOutcome } from '../checks/checkGate'
import { SECURITY_GATE, SITE_GATE, type GateProblems } from '../checks/qualityGates'

/**
 * R18: self-repair of a delivered project.
 *
 * After a run finishes, the project's own checks are run again in the project
 * folder itself, not in a worktree. Everything that fails becomes a fix task
 * carrying the command and its output as evidence, is dispatched through the
 * normal queue (so it is budget-gated and retry-limited like any other task),
 * and the checks are run again. The loop stops when the checks pass, when a round
 * leaves the failure exactly as it was, when the round limit is reached, or when the owner stops the run, and never reports a
 * pass it did not observe.
 */

/** One failure, as the check that found it reported it. */
export interface RepairFinding {
  /** Which check failed, e.g. `npm run typecheck`. */
  label: string
  /** One line the owner can act on. */
  title: string
  /** The command's own output, trimmed to what a worker needs. */
  evidence: string
}

/** A fix task in the shape the orchestrator's own task rows take. */
export interface RepairTask {
  key: string
  title: string
  description: string
  acceptance: string
  role: string
  phase: string
}

export interface RepairReport {
  /** The checks actually ran. False means there was nothing to run, not that it passed. */
  ran: boolean
  ok: boolean
  /** Repair rounds that dispatched at least one task. */
  rounds: number
  /** Checks that failed at first and pass at the end. Proven, not claimed. */
  fixed: string[]
  /** Checks still failing, with the first line of their output. */
  stillFailing: string[]
  /** Why the loop stopped early, when it did. Empty means it ran to a conclusion. */
  why: string
  summary: string
}

/** What the loop needs from the outside, so its logic is testable without a store or Git. */
export interface RepairPorts {
  /** Run the project's checks (including its test script) in the project folder. */
  check: () => Promise<CheckOutcome>
  /** Insert fix tasks and run them through the queue; returns how many were queued. */
  fix: (tasks: RepairTask[]) => Promise<number>
  /** Roles this project can actually staff. */
  roles: () => string[]
  /** True once the owner stopped the run. */
  stopped: () => boolean
}

const EVIDENCE_CAP = 2000

/** Which gate a failing check belongs to, from the label the project gave it. */
export function gateOf(label: string): string {
  if (label === PAGES_CHECK) return 'pages'
  if (label === SECURITY_GATE) return 'security'
  if (label === SITE_GATE) return 'site'
  if (/visual/i.test(label)) return 'visual'
  if (/test/i.test(label)) return 'tests'
  if (/build/i.test(label)) return 'build'
  if (/typecheck|tsc|cargo|go build/i.test(label)) return 'typecheck'
  return 'check'
}

/**
 * Fold an unrendered or broken page into the same shape as a failing command, so
 * visual QA is repaired by the same loop and not by a second mechanism. A clean
 * render adds nothing. A rendering problem on a project with no command checks
 * still counts as a check that ran: the page was looked at.
 */
export function withVisual(outcome: CheckOutcome, problems: readonly string[]): CheckOutcome {
  if (!problems.length) return outcome
  return {
    ...outcome,
    ran: true,
    ok: false,
    runs: [...outcome.runs, { label: 'visual QA', ok: false, detail: problems.join('\n') }],
    reason: outcome.ok ? 'visual QA failed' : outcome.reason
  }
}

export const PAGES_CHECK = 'planned pages'

/** Pages the plan names that nobody built join the same loop; see checks/plannedPages.ts. */
export function withPages(outcome: CheckOutcome, missing: readonly string[]): CheckOutcome {
  if (!missing.length) return outcome
  return {
    ...outcome,
    ran: true,
    ok: false,
    runs: [...outcome.runs, { label: PAGES_CHECK, ok: false, detail: missing.join('\n') }],
    reason: outcome.ok ? `the plan names ${missing.length} page${missing.length === 1 ? '' : 's'} that nobody built` : outcome.reason
  }
}

/** Security and site faults join the same loop: one task each, so five faults do not cost five agents. */
export function withGates(outcome: CheckOutcome, found: GateProblems): CheckOutcome {
  const runs = ([[SECURITY_GATE, found.security], [SITE_GATE, found.site]] as const)
    .filter(([, problems]) => problems.length).map(([label, problems]) => ({ label, ok: false, detail: problems.join('\n') }))
  if (!runs.length) return outcome
  return { ...outcome, ran: true, ok: false, runs: [...outcome.runs, ...runs], reason: outcome.ok ? `${runs.map((r) => r.label).join(' and ')} failed` : outcome.reason }
}

/** The failing checks, each with its own evidence. A passing check yields nothing. */
export function findingsFromChecks(outcome: CheckOutcome): RepairFinding[] {
  return outcome.runs
    .filter((run) => !run.ok)
    .map((run) => {
      const detail = run.detail.trim()
      const firstLine = detail.split('\n').map((line) => line.trim()).find(Boolean) ?? 'no output'
      return {
        label: run.label,
        title: `${gateOf(run.label)} fails: ${firstLine.slice(0, 140)}`,
        evidence: detail.slice(0, EVIDENCE_CAP) || '(the check produced no output)'
      }
    })
}

const GATE_ROLE: Record<string, string> = { typecheck: 'backend', tests: 'backend', build: 'backend', visual: 'frontend', site: 'frontend', security: 'security', pages: 'frontend' }

const GATE_TEXT: Record<string, { found: string; done: string }> = {
  security: {
    found: 'A read-only scan of the finished project found these security faults:',
    done: 'Every fault listed is fixed at its cause, nothing else was rewritten, and the project still builds. A key that was in the code is read from the environment, and the answer has an "OWNER MUST:" line asking for that key to be replaced.'
  },
  site: {
    found: 'Ventriee checked the finished pages and found these faults:',
    done: 'Every fault listed is fixed, the pages otherwise look the same, and the project still builds. Text and images come from the brief: nothing about the business is made up.'
  }
}

/** The best real worker for a failure: the mapped role, else the general agent, else whatever exists. */
export function repairRole(label: string, available: string[]): string {
  const wanted = GATE_ROLE[gateOf(label)]
  if (wanted && available.includes(wanted)) return wanted
  if (wanted === 'security' && available.includes('backend')) return 'backend'
  if (available.includes('assistant')) return 'assistant'
  return available[0] ?? 'assistant'
}

/**
 * One fix task per failing check. `remaining` is how many attempts are left in
 * the loop, and it is stated in the brief so the worker knows this is a bounded
 * repair rather than an invitation to redesign the project.
 */
export function tasksFromFindings(findings: RepairFinding[], remaining: number, available: string[]): RepairTask[] {
  return findings.map((finding, i) => finding.label === PAGES_CHECK ? {
    key: `fix${i + 1}`,
    title: 'Build the pages the plan names',
    description: [
      'docs/03-Sitemap.md names these pages and no code serves them:',
      finding.evidence,
      '',
      'Build each one completely: its route, what each role may see and do there (docs/04-User-Roles-Permissions.md), its saved data, a link in the menu, and a test. Follow the structure of the pages that are there.',
      'When a page already exists under another address, or the owner ruled it out, build nothing for it and correct that line of docs/03-Sitemap.md.'
    ].join('\n'),
    acceptance: 'Every page listed opens for the roles allowed to use it, refuses the others, does what the project documents say, and is covered by a test. The project\'s own checks pass.',
    role: repairRole(finding.label, available),
    phase: 'fix'
  } : ({
    key: `fix${i + 1}`,
    title: `Fix: ${finding.label} fails`,
    description: [
      gateOf(finding.label) === 'visual'
        ? 'The app renders with problems. Its visual QA output:'
        : GATE_TEXT[gateOf(finding.label)] ? GATE_TEXT[gateOf(finding.label)]!.found
        : `The project's own check \`${finding.label}\` fails in the project folder. Its output:`,
      '```',
      finding.evidence,
      '```',
      '',
      `Fix the cause, not the check. Do not delete, skip or weaken a test, and do not change the command.`,
      `There ${remaining === 1 ? 'is 1 attempt' : `are ${remaining} attempts`} left: if the cause is not fixable inside this project, say so and stop instead of trying a different design.`
    ].join('\n'),
    acceptance: gateOf(finding.label) === 'visual'
      ? `The page renders at desktop and phone widths with no console error and no empty body, and the problems above are gone.`
      : GATE_TEXT[gateOf(finding.label)] ? GATE_TEXT[gateOf(finding.label)]!.done
      : `\`${finding.label}\` runs clean in the project folder, the same error no longer appears, and nothing unrelated was rewritten.`,
    role: repairRole(finding.label, available),
    phase: 'fix'
  }))
}

const failedLabels = (outcome: CheckOutcome) => outcome.runs.filter((run) => !run.ok).map((run) => run.label)

/** The account of the loop, in words the owner can check against the check output. */
export function repairSummary(report: Omit<RepairReport, 'summary'>): string {
  if (!report.ran) return `No automatic repair: ${report.why || 'the project declares no checks to run'}.`
  if (report.ok && !report.fixed.length) return `The project's own checks all passed after delivery, so nothing needed repair (${report.why || 'checks passed'}).`
  if (report.ok) {
    return `Self-repair: ${report.fixed.join(' and ')} failed after delivery, ${report.rounds === 1 ? 'was' : 'were'} fixed in ${report.rounds} round${report.rounds === 1 ? '' : 's'}, and the project's checks now pass.`
  }
  const lines = [`Self-repair did not finish: ${report.stillFailing.length} check${report.stillFailing.length === 1 ? '' : 's'} still failing.`]
  if (report.fixed.length) lines.push(`Fixed: ${report.fixed.join(', ')}.`)
  lines.push('Still failing:')
  for (const line of report.stillFailing) lines.push(`- ${line}`)
  if (report.why) lines.push(`Stopped because ${report.why}.`)
  return lines.join('\n')
}

/**
 * Run the checks, dispatch one fix task per failure, run them again, up to
 * `rounds` times. Never throws: a check that could not run, or a fix task that
 * could not be queued, ends the loop with the reason in the report.
 */
export async function selfRepair(ports: RepairPorts, rounds = 3): Promise<RepairReport> {
  const limit = Number.isFinite(rounds) && rounds >= 1 ? Math.floor(rounds) : 3

  const check = async (): Promise<CheckOutcome | null> => {
    try { return await ports.check() } catch (error) {
      return { ran: false, ok: false, runs: [], reason: `the checks could not run: ${(error as Error).message}` }
    }
  }

  const first = await check()
  if (!first) return finish({ ran: false, ok: false, rounds: 0, fixed: [], stillFailing: [], why: 'the checks could not run' })
  if (!first.ran) return finish({ ran: false, ok: true, rounds: 0, fixed: [], stillFailing: [], why: first.reason })
  if (first.ok) return finish({ ran: true, ok: true, rounds: 0, fixed: [], stillFailing: [], why: first.reason })

  let current = first
  let used = 0
  let why = ''

  for (let round = 1; round <= limit; round++) {
    if (ports.stopped()) { why = 'the run was stopped'; break }
    const tasks = tasksFromFindings(findingsFromChecks(current), limit - round + 1, ports.roles())
    if (!tasks.length) { why = 'no fix task could be built from the failures'; break }
    let queued = 0
    try { queued = await ports.fix(tasks) } catch (error) { why = `a fix task could not be queued: ${(error as Error).message}`; break }
    if (queued < 1) { why = 'no fix task could be queued'; break }
    used++
    const next = await check()
    if (!next) { why = 'the checks could not run again'; break }
    // Timings differ on every run; any other number may be progress (5 failing tests, then 2).
    const text = (o: CheckOutcome) => JSON.stringify(findingsFromChecks(o)).replace(/\d+(\.\d+)?\s?m?s\b/g, '')
    const same = text(next) === text(current)
    current = next
    if (current.ok) { why = ''; break }
    // The fix task had its own retries. The very same output means another round would buy the same nothing.
    if (same && round < limit) { why = 'the last repair changed nothing about the failure'; break }
  }

  const stillFailing = current.runs.filter((run) => !run.ok).map((run) => `${run.label}: ${(run.detail.trim().split('\n').find(Boolean) ?? 'no output').slice(0, 160)}`)
  const fixed = failedLabels(first).filter((label) => !failedLabels(current).includes(label))
  if (!current.ok && !why) why = `every round was used (${used} of ${limit})`
  return finish({ ran: true, ok: current.ok, rounds: used, fixed, stillFailing, why })
}

function finish(report: Omit<RepairReport, 'summary'>): RepairReport {
  return { ...report, summary: repairSummary(report) }
}

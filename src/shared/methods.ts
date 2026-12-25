/**
 * Working method for workers that change files, distilled from obra/superpowers
 * (verification-before-completion, test-driven-development, systematic-debugging; MIT,
 * Jesse Vincent) and open-gsd/gsd-core (read artefacts instead of guessing; MIT).
 * Kept to a few lines: every worker prompt pays for them.
 */

const FIX_WORDS = /\b(bugs?|fix(es|ed|ing)?|errors?|crash(es|ed|ing)?|broken|fail(s|ed|ing)?|regressions?)\b/i

/** True when the task is about something that does not work, so the debugging rules apply. */
export function isFixTask(input: { role: string; status: string; text: string }): boolean {
  return input.role === 'fixer' || input.status === 'rework' || FIX_WORDS.test(input.text)
}

export function methodBlock(input: { role: string; status: string; text: string; writes: boolean }): string {
  if (!input.writes) return ''
  const base = `## Working method
- Evidence before claims: say a check passed only if you ran it in this task, and quote the command with its result line. If you could not run it, say so.
- When the project has tests, new behaviour or a bug fix starts with a test: run it, see it fail, then make it pass.
- Change only what the task needs. No refactors or extras nobody asked for.
- Unsure how something works? Read the file instead of guessing names, paths or signatures.
- Stop once the acceptance criteria are met and checked. Do not keep polishing past them.
- Screenshots, test pages and throwaway scripts go in .ventriee/scratch (the studio ignores it). Leave nothing else behind that the task did not ask for.
`
  if (!isFixTask(input)) return base
  return `${base}
## Fixing a failure
- Root cause first: read the whole error, reproduce it, check what changed. No fix before you can say why it breaks.
- One hypothesis at a time, tested with the smallest change. Do not stack fixes.
- Where the project has tests, add one that fails without your fix.
- If earlier attempts failed the same way, stop patching: name the wrong assumption and take a different approach.
`
}

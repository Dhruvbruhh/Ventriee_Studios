import type { Task } from '../../shared/types'

/**
 * Remove the dependencies that close a circle, in place, and return them as [task, waitsFor]
 * keys. A planner model can write "A waits for B, B waits for A"; left alone, both stay
 * blocked and the run ends looking finished with that work never started.
 */
export function breakCycles(tasks: Array<{ key: string; dependsOnKeys: string[] }>): Array<[string, string]> {
  const byKey = new Map(tasks.map((t) => [t.key, t]))
  const cut: Array<[string, string]> = []
  const open = new Set<string>()
  const closed = new Set<string>()
  const visit = (task: { key: string; dependsOnKeys: string[] }) => {
    open.add(task.key)
    task.dependsOnKeys = task.dependsOnKeys.filter((key) => {
      if (open.has(key)) { cut.push([task.key, key]); return false }
      const next = byKey.get(key)
      if (next && !closed.has(key)) visit(next)
      return true
    })
    open.delete(task.key)
    closed.add(task.key)
  }
  for (const task of tasks) if (!closed.has(task.key)) visit(task)
  return cut
}

/**
 * What a failed attempt looked like, so a second identical one can be recognised. Null for
 * failures that are worth repeating as they are: rate limits, timeouts and merge conflicts.
 */
export function failureSignature(review: string): string | null {
  const text = review.replace(/^Planner follow-up: [\s\S]*?\n\n(?=Evidence: |[A-Z][\w-]+(?: \w+)* failed)/, '')
  if (!text.trim() || /rate limit|quota|\b429\b|timed? ?out|went silent|merge conflict|stopped by owner|interrupted/i.test(text)) return null
  return text.replace(/\d+/g, '#').replace(/\s+/g, ' ').slice(0, 300)
}

/**
 * Blocked tasks whose dependencies have all completed.
 *
 * Kept pure and separate from the orchestrator so it can be tested without
 * booting Electron. The queue must call this BEFORE it decides it has nothing
 * left to do: deciding on the stale list ends a dependency chain after its
 * first task, which is exactly the bug this guards.
 */
export function promotable(tasks: Task[]): Task[] {
  return tasks.filter(
    (t) =>
      t.status === 'blocked' &&
      t.dependsOn.every((id) => {
        const dep = tasks.find((x) => x.id === id)
        return !dep || dep.status === 'done'
      })
  )
}

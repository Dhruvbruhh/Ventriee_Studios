import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Task } from '../../shared/types'

/**
 * A change record for work on a project that already exists (the change-proposal idea from
 * Fission-AI/OpenSpec, MIT): why, the requirements this run adds, and a task checklist that
 * is ticked when the run ends. One file per run in docs/changes, so the history of what
 * changed and why stays in the project next to its code.
 */

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'change'

type Planned = Pick<Task, 'title' | 'description' | 'acceptance' | 'role'>

export function renderChangeSpec(instruction: string, tasks: Planned[], summary: string, date: string): string {
  const title = instruction.split('\n')[0].trim().slice(0, 100)
  const reqs = tasks.map((t) => `### Requirement: ${t.title}\n${t.description.split('\n')[0].trim()}\n\n#### Accepted when\n${t.acceptance.trim() || '(no criteria given)'}`)
  return [
    `# Change: ${title}`,
    `_${date}_`,
    '## Why',
    instruction.trim().slice(0, 3000),
    ...(summary.trim() ? ['## Plan', summary.trim()] : []),
    '## ADDED Requirements',
    reqs.join('\n\n'),
    '## Tasks',
    tasks.map((t) => `- [ ] ${t.title} (${t.role})`).join('\n'),
    ''
  ].join('\n\n')
}

/** Write the record; returns its project-relative path, or null when it already exists. */
export function writeChangeSpec(projectPath: string, instruction: string, tasks: Planned[], summary: string, now = new Date()): string | null {
  const date = now.toISOString().slice(0, 10)
  const rel = `docs/changes/${date}-${slug(instruction.split('\n')[0])}.md`
  const full = join(projectPath, rel)
  if (existsSync(full)) return null
  mkdirSync(join(projectPath, 'docs', 'changes'), { recursive: true })
  writeFileSync(full, renderChangeSpec(instruction, tasks, summary, date), 'utf8')
  return rel
}

/** Tick each task that finished; mark failed ones so the record says what is still open. */
export function tickChangeSpec(projectPath: string, rel: string, tasks: Pick<Task, 'title' | 'status'>[]) {
  const full = join(projectPath, rel)
  if (!existsSync(full)) return
  let text = readFileSync(full, 'utf8')
  for (const t of tasks) {
    const open = `- [ ] ${t.title} (`
    if (!text.includes(open)) continue
    if (t.status === 'done') text = text.replace(open, `- [x] ${t.title} (`)
    else if (t.status === 'failed') text = text.replace(open, `- [ ] NOT DONE: ${t.title} (`)
  }
  writeFileSync(full, text, 'utf8')
}

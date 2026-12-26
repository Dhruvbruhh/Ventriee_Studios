import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { briefSections, isUnanswered } from './brief'
import type { Clarification } from '../../shared/types'

/**
 * The owner's project-docs process: one file per concern under docs/, written from
 * the brief when a real build starts. Workers read them like any project file, and
 * the owner edits them between runs. Existing files are never overwritten.
 */
export const PROJECT_DOCS: ReadonlyArray<{ file: string; title: string; sections: string[] }> = [
  { file: '01-Product-Vision.md', title: 'Product Vision', sections: ['Objective'] },
  { file: '02-PRD.md', title: 'Product Requirements', sections: ['Objective', 'Requirements', 'Features'] },
  { file: '03-Sitemap.md', title: 'Sitemap', sections: ['Sitemap'] },
  { file: '04-User-Roles-Permissions.md', title: 'User Roles and Permissions', sections: ['User Roles and Permissions'] },
  { file: '05-User-Flows.md', title: 'User Flows', sections: ['User Flows'] },
  { file: '06-Feature-Requirements.md', title: 'Feature Requirements', sections: ['Features', 'Implementation Instructions', 'Testing and Acceptance Criteria'] },
  { file: '07-Database-ERD.md', title: 'Database and ERD', sections: ['Database Requirements'] },
  { file: '08-Technical-Architecture.md', title: 'Technical Architecture', sections: ['Technical Architecture', 'Technology Stack', 'Backend Requirements', 'API Requirements'] },
  { file: '09-Security.md', title: 'Security', sections: ['Security Requirements'] },
  { file: '10-Integrations.md', title: 'Integrations', sections: ['Integrations'] },
  { file: '11-Design-System.md', title: 'Design System', sections: ['UI/UX Direction'] },
  { file: '12-Client-Questions.md', title: 'Client Questions', sections: [] }
]

/** Briefs with fewer answered sections than this are small changes: no docs set for them. */
export const MIN_ANSWERED = 8

/** filename -> markdown for every doc that has content. */
export function projectDocFiles(brief: string, clarifications: Clarification[] = []): Record<string, string> {
  const sections = briefSections(brief)
  const answered = [...sections.values()].filter((t) => !isUnanswered(t)).length
  if (answered < MIN_ANSWERED) return {}
  const files: Record<string, string> = {}
  for (const doc of PROJECT_DOCS) {
    let body: string
    if (doc.file.startsWith('12-')) {
      const asked = clarifications.filter((c) => c.question.trim())
      body = asked.length
        ? asked.map((c) => `- **Q:** ${c.question.trim()}\n  **A:** ${c.answer.trim() || '(no preference)'}`).join('\n')
        : '_No open questions were asked before the build. Add questions for the client here._'
    } else {
      const parts = doc.sections
        .map((name) => [name, sections.get(name)] as const)
        .filter(([, text]) => !isUnanswered(text))
        .map(([name, text]) => (doc.sections.length > 1 ? `## ${name}\n\n${text}` : text!))
      body = parts.length ? parts.join('\n\n') : '_Not covered by the brief yet._'
    }
    files[doc.file] = `# ${doc.title}\n\n${body}\n`
  }
  return files
}

/** The docs that parts built at the same time must agree on; a worker that cannot open files is shown these. */
const SHARED = ['04-User-Roles-Permissions.md', '07-Database-ERD.md', '08-Technical-Architecture.md']
const SHARED_CHARS = 3000

/** Points a worker at the docs set, or shows the shared part of it to one that cannot open files; '' without docs. */
export function projectDocsBlock(projectPath: string, canOpenFiles: boolean): string {
  const here = PROJECT_DOCS.filter((d) => existsSync(join(projectPath, 'docs', d.file)))
  if (!here.some((d) => SHARED.includes(d.file))) return ''
  const body = canOpenFiles
    ? `Read the ones your task touches before you start, so your part fits what the others build:\n${here.map((d) => `- docs/${d.file}: ${d.title}`).join('\n')}`
    : here.filter((d) => SHARED.includes(d.file)).map((d) => {
        const text = readFileSync(join(projectPath, 'docs', d.file), 'utf8').replace(/^#+ /gm, '### ').trim()
        return text.length > SHARED_CHARS ? `${text.slice(0, SHARED_CHARS)}\n[Cut here.]` : text
      }).join('\n\n')
  return `## Project documents\n${body}\n\nUse their names for tables, routes, roles and screens. The owner's own words win over them, and so does working code that is already there.\n\n`
}

type Step = { key: string; title: string; dependsOnKeys: string[] }

/**
 * What the plan adds to the docs set: the build order, and an AGENTS.md, which every agent is
 * given in full (core/rules.ts). Returns the files written; ones that exist are left alone.
 */
export function writeBuildGuide(projectPath: string, name: string, summary: string, steps: Step[]): string[] {
  const title = new Map(steps.map((s) => [s.key, s.title]))
  const order = steps.map((s, i) => {
    const after = s.dependsOnKeys.flatMap((k) => title.get(k) ?? [])
    return `${i + 1}. ${s.title}${after.length ? `\n   - After: ${after.join('; ')}` : ''}`
  })
  const files: Record<string, string> = {
    'docs/13-Build-Order.md': `# Build Order\n\nParts that do not wait for each other are built at the same time.\n\n${order.join('\n')}\n`,
    'AGENTS.md': `# ${name}\n\n${summary}\n\n## Before you change anything\n- The product is described in docs/, files 01 to 13. Read the ones your work touches.\n- Tables: docs/07-Database-ERD.md. Roles: docs/04-User-Roles-Permissions.md. Routes and stack: docs/08-Technical-Architecture.md. Order of work: docs/13-Build-Order.md.\n- A line that starts with "Assumed:" was not in the owner's brief. The owner may change it.\n- Commands to run, build and test are in package.json or the README once the first part is built.\n`
  }
  return Object.entries(files).flatMap(([file, text]) => {
    const path = join(projectPath, file)
    if (existsSync(path)) return []
    writeFileSync(path, text, 'utf8')
    return [file]
  })
}

/** Write the docs set into <project>/docs; returns the relative paths written. */
export function writeProjectDocs(projectPath: string, brief: string, clarifications: Clarification[] = []): string[] {
  const files = projectDocFiles(brief, clarifications)
  const names = Object.keys(files)
  if (!names.length) return []
  const dir = join(projectPath, 'docs')
  mkdirSync(dir, { recursive: true })
  const written: string[] = []
  for (const name of names) {
    const path = join(dir, name)
    if (existsSync(path)) continue
    writeFileSync(path, files[name], 'utf8')
    written.push(`docs/${name}`)
  }
  return written
}

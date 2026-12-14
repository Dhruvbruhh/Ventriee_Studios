/**
 * Adapters: read an external repo checkout in its own layout and describe each
 * definition as a Capability. Nothing is rewritten or executed; the original file
 * stays where it is and the Capability points at it, with the source's commit and
 * license, so attribution survives and the native behaviour is unchanged.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import type { Capability, SourceRecord } from '../../shared/capabilities'

/** Simple YAML front matter: `key: value`, quoted values, and `>`/`|` blocks. Enough for agent and skill headers. */
export function frontMatter(raw: string): { meta: Record<string, string>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw)
  if (!m) return { meta: {}, body: raw }
  const meta: Record<string, string> = {}
  let key = ''
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line)
    if (kv) {
      key = kv[1]
      const v = kv[2].trim()
      meta[key] = /^[>|][-+]?$/.test(v) ? '' : v.replace(/^(['"])(.*)\1$/, '$2')
    } else if (key && /^\s+\S/.test(line)) {
      meta[key] = `${meta[key]} ${line.trim()}`.trim()
    }
  }
  return { meta, body: raw.slice(m[0].length) }
}

const list = (v: string | undefined) => (v ?? '').replace(/^\[|\]$/g, '').split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean)
const tierOf = (model: string | undefined): Capability['modelNeeds']['tier'] =>
  /opus/i.test(model ?? '') ? 'high' : /haiku/i.test(model ?? '') ? 'low' : model ? 'medium' : undefined
const tokens = (file: string) => Math.ceil(statSync(file).size / 4)
const slug = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const SCRIPT = /\.(sh|bash|js|mjs|cjs|ts|py|ps1|bat|cmd|exe)$/i

/** True when a skill folder ships anything runnable; such skills need a person's OK before install. */
export function hasScripts(dir: string): boolean {
  const walk = (d: string, depth: number): boolean =>
    depth < 4 && readdirSync(d, { withFileTypes: true }).some((e) =>
      e.isDirectory() ? e.name !== 'node_modules' && walk(join(d, e.name), depth + 1) : SCRIPT.test(e.name))
  return existsSync(dir) && walk(dir, 0)
}

function base(source: SourceRecord, root: string, file: string, category: Capability['category'], name: string): Pick<Capability, 'id' | 'name' | 'category' | 'source' | 'file' | 'dependencies'> {
  return {
    id: `${source.id}/${category}/${slug(name)}`,
    name,
    category,
    source: { id: source.id, url: source.url, commit: source.commit, license: source.license, path: relative(root, file).replace(/\\/g, '/') },
    file,
    dependencies: []
  }
}

function mdFiles(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').map((f) => join(dir, f)) : []
}

/** A skills/<name>/SKILL.md folder, the Agent Skills layout both ECC and anthropics/skills use. */
function skillCaps(source: SourceRecord, root: string, skillsDir: string, licenseFor: (dir: string) => string): Capability[] {
  if (!existsSync(skillsDir)) return []
  const out: Capability[] = []
  for (const entry of readdirSync(skillsDir)) {
    const dir = join(skillsDir, entry)
    const file = join(dir, 'SKILL.md')
    if (!existsSync(file)) continue
    const { meta } = frontMatter(readFileSync(file, 'utf8'))
    const scripts = hasScripts(dir)
    const cap: Capability = {
      ...base(source, root, file, 'skill', meta.name || entry),
      description: meta.description ?? '',
      version: meta.version || source.version || source.commit.slice(0, 12),
      runtimes: ['any-llm'],
      permissions: list(meta['allowed-tools']),
      resources: { tokens: tokens(file) },
      modelNeeds: {},
      io: { input: 'task text', output: 'guidance in the worker context' },
      interface: 'skill-dir',
      securityClass: scripts ? 'executable' : 'skill-files',
      status: 'available'
    }
    cap.source.license = licenseFor(dir)
    out.push(cap)
  }
  return out
}

/** ECC: agents/*.md, skills/*, commands/*.md (workflows), rules/<lang>/*.md, hooks/hooks.json (quarantined). */
export function parseEcc(root: string, source: SourceRecord): Capability[] {
  const out: Capability[] = []
  for (const file of mdFiles(join(root, 'agents'))) {
    const { meta } = frontMatter(readFileSync(file, 'utf8'))
    out.push({
      ...base(source, root, file, 'agent', meta.name || basename(file, '.md')),
      description: meta.description ?? '',
      version: source.version ?? source.commit.slice(0, 12),
      runtimes: ['any-llm'],
      permissions: list(meta.tools),
      resources: { tokens: tokens(file) },
      modelNeeds: { tier: tierOf(meta.model), hint: meta.model },
      io: { input: 'task', output: 'work or a report, per the profile' },
      interface: 'prompt',
      securityClass: 'prompt-text',
      status: 'available'
    })
  }
  out.push(...skillCaps(source, root, join(root, 'skills'), () => source.license))
  for (const file of mdFiles(join(root, 'commands'))) {
    const { meta } = frontMatter(readFileSync(file, 'utf8'))
    out.push({
      ...base(source, root, file, 'workflow', basename(file, '.md')),
      description: meta.description ?? '',
      version: source.version ?? source.commit.slice(0, 12),
      runtimes: ['any-llm'],
      permissions: list(meta['allowed-tools']),
      resources: { tokens: tokens(file) },
      modelNeeds: {},
      io: { input: meta['argument-hint'] || 'none', output: 'steps for a worker' },
      interface: 'command',
      securityClass: 'prompt-text',
      status: 'available'
    })
  }
  const rules = join(root, 'rules')
  if (existsSync(rules)) {
    for (const lang of readdirSync(rules)) {
      const dir = join(rules, lang)
      if (!statSync(dir).isDirectory()) continue
      for (const file of mdFiles(dir)) {
        const { meta, body } = frontMatter(readFileSync(file, 'utf8'))
        const title = /^#\s+(.+)$/m.exec(body)?.[1] ?? ''
        out.push({
          ...base(source, root, file, 'rule', `${lang}-${basename(file, '.md')}`),
          description: meta.description || `${lang} rules: ${title || basename(file, '.md')}`,
          version: source.version ?? source.commit.slice(0, 12),
          runtimes: ['any-llm'],
          permissions: [],
          resources: { tokens: tokens(file) },
          modelNeeds: {},
          io: { input: 'none', output: 'rules for a worker' },
          interface: 'prompt',
          securityClass: 'prompt-text',
          status: 'available'
        })
      }
    }
  }
  out.push(...eccHooks(root, source))
  return dedupe(out)
}

/** Every hook is recorded so the owner can see it, and none is ever run: they execute arbitrary shell. */
function eccHooks(root: string, source: SourceRecord): Capability[] {
  const file = join(root, 'hooks', 'hooks.json')
  if (!existsSync(file)) return []
  let parsed: { hooks?: Record<string, Array<{ matcher?: string; hooks?: Array<{ command?: string }> }>> }
  try { parsed = JSON.parse(readFileSync(file, 'utf8')) } catch { return [] }
  const out: Capability[] = []
  for (const [event, groups] of Object.entries(parsed.hooks ?? {})) {
    for (const group of groups ?? []) {
      for (const hook of group.hooks ?? []) {
        const scripts = [...(hook.command ?? '').matchAll(/scripts\/hooks\/([\w.-]+)\.js/g)].map((m) => m[1])
        const name = `${event}-${scripts.at(-1) ?? group.matcher ?? 'hook'}`
        out.push({
          ...base(source, root, file, 'hook', name),
          description: `${event} hook on ${group.matcher ?? 'any tool'}: runs ${scripts.join(', ') || 'a shell command'}`,
          version: source.version ?? source.commit.slice(0, 12),
          runtimes: ['claude-code'],
          permissions: ['shell'],
          resources: { tokens: 0 },
          modelNeeds: {},
          io: { input: 'tool event JSON', output: 'allow/deny/message' },
          interface: 'hook-command',
          securityClass: 'executable',
          status: 'quarantined'
        })
      }
    }
  }
  return out
}

/** anthropics/skills: skills/<name>/ with a per-skill LICENSE.txt that wins over the repo. */
export function parseAgentSkills(root: string, source: SourceRecord): Capability[] {
  const licenseFor = (dir: string) => {
    const file = join(dir, 'LICENSE.txt')
    if (!existsSync(file)) return source.license
    const head = readFileSync(file, 'utf8').slice(0, 400)
    return /Apache License/i.test(head) ? 'Apache-2.0' : /MIT License/i.test(head) ? 'MIT' : 'proprietary/source-available (see LICENSE.txt)'
  }
  return dedupe(skillCaps(source, root, join(root, 'skills'), licenseFor))
}

/** First definition of an id wins; later copies (the same skill under two folders) are dropped. */
export function dedupe(caps: Capability[]): Capability[] {
  const seen = new Set<string>()
  return caps.filter((c) => !seen.has(c.id) && (seen.add(c.id), true))
}

export const ADAPTERS = { ecc: parseEcc, 'agent-skills': parseAgentSkills } as const

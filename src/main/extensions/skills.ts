import { tmpdir } from 'node:os'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync, cpSync, rmSync } from 'node:fs'
import { join, basename } from 'node:path'
import { mergeReports, runSkillSpector, scanSkill, skillSignature, type SkillScanReport } from './skillsec'
import { findExecutable } from '../editor/lsp'
import type { Store } from '../core/store'
import { removeTree } from '../core/paths'
import { fetchSkillFolder } from './skillsDiscovery'
import type { SkillRecord } from '../../shared/types'

/** Registry keys for stored scan reports: skillsec:<skillId>. */
export const scanKey = (id: string) => `skillsec:${id}`
/** SkillSpector's own report for one version of a skill: skillspector:<skillId> -> { sig, report }. */
const spectorKey = (id: string) => `skillspector:${id}`

/**
 * Skills are plain directories with a SKILL.md plus optional scripts and
 * references, mirroring the upstream agentskills layout so anything written
 * for that format can be dropped in.
 */
export class SkillService {
  readonly root: string
  /** Called when a background SkillSpector pass changed a verdict, so the UI refreshes. */
  onChange?: () => void
  private deep: Promise<void> | null = null

  constructor(private store: Store, userData: string) {
    this.root = join(userData, 'skills')
    mkdirSync(this.root, { recursive: true })
  }

  scan(): SkillRecord[] {
    if (!existsSync(this.root)) return this.store.skills()
    const out: SkillRecord[] = []
    let stale = false
    for (const entry of readdirSync(this.root)) {
      const dir = join(this.root, entry)
      if (!statSync(dir).isDirectory()) continue
      const file = join(dir, 'SKILL.md')
      if (!existsSync(file)) continue
      const parsed = parseSkill(file, entry)
      const existing = this.store.skills().find((s) => s.id === parsed.id)
      const rec: SkillRecord = {
        ...parsed,
        enabled: existing?.enabled ?? true,
        uses: existing?.uses ?? 0,
        successes: existing?.successes ?? 0
      }
      this.store.upsertSkill(rec)
      // Scan every known, on rescan and on boot. The report is cheap (static
      // regex over small text files) and is persisted so the panel can show it
      // without re-scanning on every snapshot.
      const builtin = scanSkill(dir)
      const cached = this.spector(rec.id)
      const fresh = cached?.sig === skillSignature(dir)
      if (!fresh) stale = true
      const report = fresh && cached.report ? mergeReports(builtin, cached.report) : builtin
      this.store.db.kvSet(scanKey(rec.id), JSON.stringify(report))
      // The filter: a skill the scan blocks is switched off and never reaches an agent.
      if (report.recommendation === 'DO NOT INSTALL' && rec.enabled) { this.store.setSkillEnabled(rec.id, false); rec.enabled = false }
      out.push({ ...rec, scan: report })
    }
    if (stale) void this.deepScan()
    return out
  }

  private spector(id: string): { sig: string; report: SkillScanReport | null } | null {
    try { return JSON.parse(this.store.db.kvGet(spectorKey(id)) ?? 'null') } catch { return null }
  }

  /**
   * Run NVIDIA SkillSpector over every skill whose files changed since its last run, one at a time
   * in the background (about 10 s each). Without the CLI the built-in rules stand alone.
   * shortcut: a skill dropped straight into the folder is judged by the built-in rules until this pass finishes; imports wait for it.
   */
  deepScan(): Promise<void> {
    if (this.deep) return this.deep
    const exe = findExecutable('skillspector')
    if (!exe) return Promise.resolve()
    this.deep = (async () => {
      // Again until nothing is left: a skill added while this runs must not slip past it.
      for (let found = true; found;) {
        found = false
        for (const skill of this.store.skills()) {
          if (!existsSync(skill.path)) continue
          const sig = skillSignature(skill.path)
          if (this.spector(skill.id)?.sig === sig) continue
          found = true
          // A failed run is stored too (report null) so it is not retried until the files change.
          this.store.db.kvSet(spectorKey(skill.id), JSON.stringify({ sig, report: await runSkillSpector(exe, skill.path) }))
        }
      }
    })().finally(() => { this.deep = null; this.scan(); this.onChange?.() })
    return this.deep
  }

  /** After an import, wait for SkillSpector and drop the skill if it blocks it. */
  async vetImport(result: { skill: SkillRecord | null; report: SkillScanReport; removed: boolean }) {
    if (!result.skill) return result
    await this.deepScan()
    const report = (this.scan().find((s) => s.id === result.skill!.id)?.scan as SkillScanReport | undefined) ?? result.report
    if (report.recommendation !== 'DO NOT INSTALL') return { ...result, report }
    rmSync(result.skill.path, { recursive: true, force: true })
    this.store.db.run('DELETE FROM skills WHERE id = ?', result.skill.id)
    return { skill: null, report, removed: true }
  }

  /** Scan a single installed skill, persisting the report. */
  scanOne(record: SkillRecord): SkillScanReport {
    const report = scanSkill(record.path)
    this.store.db.kvSet(scanKey(record.id), JSON.stringify(report))
    return report
  }

  /**
   * Copy an external skill folder into the registry, scan it, and reject it if
   * the scan says DO NOT INSTALL (the copy is removed). Returns the installed
   * skill plus its report, or a removed result when the scan rejected it.
   * A caller adding many passes `register` false and calls scan() once at the end,
   * since scan() re-reads every installed skill.
   */
  installFrom(sourceDir: string, register = true): { skill: SkillRecord | null; report: SkillScanReport; removed: boolean } {
    const file = join(sourceDir, 'SKILL.md')
    if (!existsSync(file)) return { skill: null, report: { score: 0, severity: 'LOW', recommendation: 'SAFE', executable: false, findings: [] }, removed: false }
    const target = join(this.root, basename(sourceDir))
    if (!existsSync(target)) cpSync(sourceDir, target, { recursive: true })
    const report = scanSkill(target)
    if (report.recommendation === 'DO NOT INSTALL') {
      // Serious problem: remove the copy instead of registering it.
      if (existsSync(target)) rmSync(target, { recursive: true, force: true })
      return { skill: null, report, removed: true }
    }
    if (!register) return { skill: parseSkill(join(target, 'SKILL.md'), basename(target)), report, removed: false }
    const skill = this.scan().find((s) => s.path === target) ?? null
    if (skill) this.store.db.kvSet(scanKey(skill.id), JSON.stringify(report))
    return { skill, report, removed: false }
  }

  create(name: string, description: string, instructions: string): SkillRecord {
    const id = slug(name)
    const dir = join(this.root, id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'SKILL.md'),
      `---\nname: ${name}\ndescription: ${description}\nversion: 1.0.0\n---\n\n# ${name}\n\n${instructions}\n`,
      'utf8'
    )
    const rec = this.scan().find((s) => s.id === id)!
    this.scanOne(rec)
    return rec
  }

  instructionsFor(skill: SkillRecord): string {
    const file = join(skill.path, 'SKILL.md')
    if (!existsSync(file)) return ''
    return readFileSync(file, 'utf8').replace(/^---[\s\S]*?---\n?/, '').trim()
  }

  /**
   * Install a skill from a Git URL (https://github.com/owner/repo[/tree/branch/path]).
   * Only the wanted folder is downloaded, outside the registry, then copied in under its own name.
   */
  async installFromUrl(url: string): Promise<{ skill: SkillRecord | null; report: import('./skillsec').SkillScanReport; removed: boolean }> {
    const tmpDir = mkdtempSync(join(tmpdir(), 'ventriee-skill-'))
    try {
      // Allow simple directory-URL or bare git URL
      const cleanUrl = url.trim()
      // Same rule as plugins.ts: https only, and `--` so a value starting with '-' can never be read as a git option.
      if (!/^https:\/\/[\w.-]+\/[\w./-]+$/.test(cleanUrl)) throw new Error('Use an https:// Git address')
      const tree = /^(https:\/\/github\.com\/[\w.-]+\/[\w.-]+)\/tree\/(\w[\w.-]*)(?:\/([\w./-]+?))?\/?$/.exec(cleanUrl)
      const path = tree?.[3]
      if (path && path.split('/').some((p) => !p || p.startsWith('.') && /^\.+$/.test(p) || p.startsWith('-'))) throw new Error('That folder address is not valid')
      const source = tree?.[1] ?? cleanUrl.replace(/\/+$/, '')
      const name = basename(path ?? source).replace(/\.git$/, '')
      const got = await fetchSkillFolder(source, join(tmpDir, 'repo'), path, tree?.[2])
      if (got.error) throw new Error(got.error)
      if (!existsSync(join(got.dir, 'SKILL.md'))) throw new Error('There is no SKILL.md in that folder. Paste the address of the skill\'s own folder.')
      const staged = join(tmpDir, 'skill', name)
      cpSync(got.dir, staged, { recursive: true, filter: (from) => basename(from) !== '.git' })
      return await this.vetImport(this.installFrom(staged))
    } catch (e) {
      throw new Error(`Could not install skill from URL: ${(e as Error).message}`)
    } finally {
      if (existsSync(tmpDir)) removeTree(tmpDir)
    }
  }

}

/**
 * One top-level frontmatter value. YAML block scalars (`description: >-` with the text on the
 * indented lines below) are common in skills: read literally, the description was just ">-",
 * so the skill could never match a task.
 */
export function frontField(front: string, key: string): string {
  const lines = front.split(/\r?\n/)
  const at = lines.findIndex((l) => new RegExp(`^${key}:`).test(l))
  if (at < 0) return ''
  const value = lines[at].slice(key.length + 1).trim()
  if (!/^[|>][-+]?$/.test(value)) return value.replace(/^(["'])(.*)\1$/, '$2')
  const body: string[] = []
  for (const line of lines.slice(at + 1)) {
    if (line.trim() && !/^\s/.test(line)) break
    body.push(line.trim())
  }
  return body.join(' ').replace(/\s+/g, ' ').trim()
}

export function parseSkill(file: string, folder: string): SkillRecord {
  const raw = readFileSync(file, 'utf8')
  // Skills come from other people's repos, and many are saved with CRLF. A
  // \n-only pattern silently leaves name and description empty.
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)?.[1] ?? ''
  const name = frontField(front, 'name') || folder
  const description = frontField(front, 'description')
  const version = frontField(front, 'version') || '1.0.0'
  return {
    id: slug(name),
    name,
    description,
    path: join(file, '..'),
    enabled: true,
    version,
    uses: 0,
    successes: 0,
    source: 'local',
    updatedAt: Date.now()
  }
}

function slug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

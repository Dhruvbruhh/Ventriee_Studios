import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/core/store'
import { SkillService } from '../src/main/extensions/skills'
import { PluginService } from '../src/main/extensions/plugins'
import { compareVersions, readManifest } from '../src/main/extensions/pluginManifest'

function makePlugin(manifest: object, files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'vs-plugin-'))
  writeFileSync(join(dir, 'ventriee-plugin.json'), JSON.stringify(manifest))
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  return dir
}

const SEO = {
  id: 'seo-pack', name: 'SEO pack', version: '1.0.0', minAppVersion: '0.1.0',
  contributes: {
    skills: ['skills/seo-audit', '../../outside'],
    mcpServers: [{ name: 'lighthouse', command: 'npx', args: ['-y', 'lighthouse-mcp'], enabled: true }],
    workflows: ['flows/weekly.json'],
    agents: [{ role: 'seo', name: 'Sam', title: 'SEO lead', instructions: 'Audit metadata.' }],
    themes: [{ id: 'sunset', name: 'Sunset', base: 'light', colors: { '--accent': '#ff6a00', '--bg': 'url(https://evil.test/x)', '--evil': '#000', '--text': 'red; } body { display:none' } }],
    commands: [{ id: 'audit', title: 'SEO audit', prompt: 'Audit the site for SEO' }]
  }
}
const SEO_FILES = {
  'skills/seo-audit/SKILL.md': '---\nname: seo-audit\ndescription: Audit SEO\n---\n\nCheck titles and meta descriptions.\n',
  'flows/weekly.json': JSON.stringify({ name: 'Weekly SEO', scheduleMinutes: 10080, nodes: [{ id: 't', kind: 'trigger' }, { id: 'a', kind: 'ai', config: { prompt: 'x' } }, { id: 'z', kind: 'rm-rf' }], edges: [{ from: 't', to: 'a' }, { from: 'a', to: 'z' }] })
}

describe('plugin manifests', () => {
  it('keeps valid contributions and reports the rest', () => {
    const { manifest, errors } = readManifest(makePlugin(SEO, SEO_FILES), '0.3.5')
    expect(manifest.skills).toHaveLength(1)
    expect(manifest.mcpServers[0]).toMatchObject({ name: 'lighthouse', enabled: false, source: 'plugin:seo-pack' })
    expect(manifest.workflows[0].nodes.map((n) => n.kind)).toEqual(['trigger', 'ai'])
    expect(manifest.workflows[0].edges).toHaveLength(1)
    expect(manifest.themes[0].colors).toEqual({ '--accent': '#ff6a00' })
    expect(errors.join('\n')).toMatch(/outside the plugin folder/)
    expect(errors.join('\n')).toMatch(/ignored --bg/)
  })

  it('rejects bad ids, versions and apps that are too old', () => {
    expect(() => readManifest(makePlugin({ ...SEO, id: '../x' }), '0.3.5')).toThrow(/plugin id/)
    expect(() => readManifest(makePlugin({ ...SEO, version: 'latest' }), '0.3.5')).toThrow(/1\.2\.3/)
    expect(() => readManifest(makePlugin({ ...SEO, minAppVersion: '9.0.0' }), '0.3.5')).toThrow(/9\.0\.0 or newer/)
  })

  it('compares versions numerically', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('junk', '0.0.1')).toBe(-1)
  })
})

describe('PluginService', () => {
  const setup = () => {
    const data = mkdtempSync(join(tmpdir(), 'vs-data-'))
    const store = new Store(join(data, 'ventriee.db'))
    const skills = new SkillService(store, data)
    return { data, store, skills, plugins: new PluginService(store, skills, data, '0.3.5') }
  }

  it('installs, updates keeping the owner\'s choices, and removes exactly what it added', async () => {
    const { data, store, plugins } = setup()
    store.saveSettings({ mcpServers: [{ name: 'mine', command: 'x', args: [], enabled: true }] })
    const preview = await plugins.preview({ type: 'folder', value: makePlugin(SEO, SEO_FILES) })
    expect(preview.permissions.join(' ')).toMatch(/run programs on this computer once you turn them on/)
    const info = plugins.install(preview.token)
    expect(info.added).toMatchObject({ skills: ['seo-audit'], mcpServers: ['lighthouse'] })
    expect(store.workflows().map((w) => [w.name, w.enabled])).toEqual([['Weekly SEO', false]])
    expect(existsSync(join(data, 'skills', 'seo-audit', 'SKILL.md'))).toBe(true)

    // The owner turns the server on and adds a key; an update keeps both.
    store.saveSettings({ mcpServers: store.settings().mcpServers.map((s) => (s.name === 'lighthouse' ? { ...s, enabled: true, env: { KEY: 'k' } } : s)) })
    const next = await plugins.preview({ type: 'folder', value: makePlugin({ ...SEO, version: '1.1.0' }, SEO_FILES) })
    expect(next.installed).toBe('1.0.0')
    plugins.install(next.token)
    expect(plugins.list()[0].version).toBe('1.1.0')
    expect(store.settings().mcpServers.find((s) => s.name === 'lighthouse')).toMatchObject({ enabled: true, env: { KEY: 'k' } })
    expect(store.workflows()).toHaveLength(1)

    plugins.remove('seo-pack')
    expect(store.settings().mcpServers.map((s) => s.name)).toEqual(['mine'])
    expect(store.workflows()).toEqual([])
    expect(existsSync(join(data, 'skills', 'seo-audit'))).toBe(false)
    expect(existsSync(join(data, 'plugins', 'seo-pack'))).toBe(false)
    expect(plugins.list()).toEqual([])
  })

  it('enforces dependencies both ways', async () => {
    const { plugins } = setup()
    const needy = await plugins.preview({ type: 'folder', value: makePlugin({ id: 'needy', version: '1.0.0', dependencies: { base: '^2.0.0' } }) })
    expect(needy.errors.join()).toMatch(/Needs the plugin "base" 2\.0\.0/)
    expect(() => plugins.install(needy.token)).toThrow(/base/)
    plugins.install((await plugins.preview({ type: 'folder', value: makePlugin({ id: 'base', version: '2.1.0' }) })).token)
    plugins.install((await plugins.preview({ type: 'folder', value: makePlugin({ id: 'needy', version: '1.0.0', dependencies: { base: '^2.0.0' } }) })).token)
    expect(() => plugins.remove('base')).toThrow(/Remove needy first/)
  })
})

describe('team pack', () => {
  const PACK = { id: 'team-pack', name: 'Team pack', version: '1.0.0', minAppVersion: '0.1.0', contributes: { skills: ['skills/ponytail'], catalogue: 'agents.json' } }
  const AGENTS = { format: 'ventriee-agents', version: 1, departments: [{ id: 'quality', name: 'Quality' }], agents: [
    { role: 'reviewer', name: 'Vera', title: 'Reviewer', description: 'Reviews.', department: 'quality', color: '#123456', instructions: 'Review it.', engine: '', model: '', skills: ['ponytail'], mcpServers: [], writesCode: false, budgetUsd: 5, requiresApproval: false, enabled: true },
    { role: 'orchestrator', name: 'Ada', title: 'Orchestrator', description: 'Plans.', department: 'quality', color: '#123456', instructions: 'Plan well.', engine: '', model: '', skills: [], mcpServers: [], writesCode: false, budgetUsd: 5, requiresApproval: false, enabled: true }
  ] }
  const FILES = { 'skills/ponytail/SKILL.md': '---\nname: ponytail\ndescription: Be lazy\n---\n\nSmallest change.\n', 'agents.json': JSON.stringify(AGENTS) }

  it('adds its agents switched on, takes over a same-named bundled skill, and removing it puts the plain catalogue back', async () => {
    const data = mkdtempSync(join(tmpdir(), 'vs-pack-'))
    const store = new Store(join(data, 'ventriee.db'))
    const skills = new SkillService(store, data)
    // an older build seeded this skill directly
    mkdirSync(join(data, 'skills', 'ponytail'), { recursive: true })
    writeFileSync(join(data, 'skills', 'ponytail', 'SKILL.md'), '---\nname: ponytail\ndescription: old\n---\n')
    const plugins = new PluginService(store, skills, data, '0.3.8')
    const preview = await plugins.preview({ type: 'folder', value: makePlugin(PACK, FILES) })
    expect(preview.permissions.join(' ')).toMatch(/agent catalogue/)
    const info = plugins.install(preview.token, true)
    expect(info.added).toMatchObject({ skills: ['ponytail'], agents: ['reviewer', 'orchestrator'] })
    const cat = store.agentCatalogue().templates
    expect(cat.find((t) => t.role === 'reviewer')).toMatchObject({ enabled: true, builtin: false })
    expect(cat.find((t) => t.role === 'orchestrator')).toMatchObject({ name: 'Ada', builtin: true })
    plugins.remove('team-pack')
    expect(store.agentCatalogue().templates.map((t) => [t.role, t.name])).toEqual([['orchestrator', 'Planner'], ['assistant', 'Assistant'], ['frontend', 'Frontend'], ['security', 'Security'], ['seo', 'SEO']])
    expect(existsSync(join(data, 'skills', 'ponytail'))).toBe(false)
  })

  it('still adds its agents when one skill cannot be copied', async () => {
    const data = mkdtempSync(join(tmpdir(), 'vs-pack-'))
    const store = new Store(join(data, 'ventriee.db'))
    const skills = new SkillService(store, data)
    skills.installFrom = () => { throw new Error('busy') }
    const plugins = new PluginService(store, skills, data, '0.3.8')
    const info = plugins.install((await plugins.preview({ type: 'folder', value: makePlugin(PACK, FILES) })).token, true)
    expect(info.added).toMatchObject({ skills: [], agents: ['reviewer', 'orchestrator'] })
    expect(info.errors.join()).toContain('could not be copied (busy)')
  })
})

describe('pack face sheets', () => {
  it('keeps valid face sheets by role and serves them as data URLs', async () => {
    const data = mkdtempSync(join(tmpdir(), 'vs-faces-'))
    const store = new Store(join(data, 'ventriee.db'))
    const plugins = new PluginService(store, new SkillService(store, data), data, '0.3.8')
    const dir = makePlugin({ id: 'faces-pack', name: 'Faces', version: '1.0.0', contributes: { faces: { reviewer: 'faces/reviewer.png', qa: 'faces/missing.png', '../bad': 'faces/reviewer.png' } } },
      { 'faces/reviewer.png': 'not really a png' })
    const { manifest, errors } = readManifest(dir, '0.3.8')
    expect(manifest.faces).toEqual({ reviewer: join('faces', 'reviewer.png') })
    expect(errors.filter((e) => e.startsWith('Face sheet'))).toHaveLength(2)
    const preview = await plugins.preview({ type: 'folder', value: dir })
    plugins.install(preview.token)
    expect(plugins.faceSheets().reviewer).toMatch(/^data:image\/png;base64,/)
  })
})

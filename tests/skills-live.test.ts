import { mkdirSync, mkdtempSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/core/store'
import { SkillService } from '../src/main/extensions/skills'
import { PrepareService } from '../src/main/orchestration/prepare'

/**
 * Live end-to-end check against the real skills.sh CLI and GitHub (network, no LLM).
 * Off by default; run with LIVE_SKILLS=1 npx vitest run tests/skills-live.test.ts
 */
describe.skipIf(!process.env.LIVE_SKILLS)('skills.sh live', { timeout: 600_000 }, () => {
  it('gym SaaS: analyze, approve, discover on skills.sh, install a vetted skill, check docs', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'ventriee-live-'))
    const store = new Store(join(userData, 'ventriee.db'))
    const dir = join(userData, 'gym')
    mkdirSync(dir)
    const project = store.createProject({ name: 'Gym', path: dir, description: '' })
    const prep = new PrepareService(store, new SkillService(store, userData))

    prep.analyze(project.id, 'I want to build a complete gym management SaaS with a member application, trainer dashboard, payments, payroll, community and AI fitness coach.')
    const approved = prep.approve(project.id)
    console.log('STACK', approved.recommendation.layers.map((l) => `${l.layer}=${l.pick.id}`).join(' '))

    const found = await prep.discover(project.id)
    console.log('QUERIES', found.skills.queries.join(', '))
    console.log('CANDIDATES', found.skills.candidates.map((c) => `${c.ok ? 'ok' : 'no'} ${c.ref} ${c.installs}`).join('\n'))
    console.log('ERRORS', found.skills.errors)
    const ok = found.skills.candidates.filter((c) => c.ok)
    expect(ok.length).toBeGreaterThan(0)

    const pick = ok.find((c) => c.notes.some((n) => /vendor/.test(n))) ?? ok[0]
    const installed = await prep.install(project.id, [pick.ref])
    console.log('INSTALLED', JSON.stringify(installed.skills.installed, null, 1), 'ERR', installed.skills.errors)
    expect(installed.skills.installed.length).toBe(1)
    const s = installed.skills.installed[0]
    expect(existsSync(join(dir, '.agents', 'skills', s.skillId, 'SKILL.md'))).toBe(true)
    expect(s.commit).toMatch(/^[0-9a-f]{40}$/)

    const checked = await prep.checkResources(project.id)
    console.log('DOCS', checked.resources.map((r) => `${r.status} ${r.url}`).join('\n'))
    expect(checked.resources.filter((r) => r.status === 'ok').length).toBeGreaterThan(5)
    console.log('BLOCK\n' + prep.planningBlock(project.id))
    console.log('ARCH\n' + readFileSync(join(dir, 'docs', 'ventriee', 'architecture.md'), 'utf8').slice(0, 1500))
  })
})

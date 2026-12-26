import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { plannedPages, unbuiltPages } from '../src/main/checks/plannedPages'
import { PAGES_CHECK, selfRepair, withPages, type RepairTask } from '../src/main/orchestration/repair'

const project = (sitemap: string, files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), 'ventriee-pages-'))
  for (const [path, text] of Object.entries({ 'docs/03-Sitemap.md': `# Sitemap\n\n${sitemap}\n`, ...files })) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

const LIST = '- `/login`\n- `/app/reports/:studentId/:examId`\n- `/app/students`, `/app/students/new`, `/app/students/:id`\n- `/app/exams/:id/marks`\n\nAssumed: Add `/app/rooms`, and `/app/users` for the office.'

describe('pages the plan names', () => {
  it('reads addresses from lists and sentences, and skips the ones ruled out', () => {
    expect(plannedPages(`${LIST}\n- \`/app/chat\`: not in this build`)).toEqual(['/login', '/app/reports/:studentId/:examId', '/app/students', '/app/students/new', '/app/students/:id', '/app/exams/:id/marks', '/app/rooms', '/app/users'])
    expect(plannedPages('Home, about and contact. Prices per kg/month and and/or.')).toEqual([])
  })

  it('finds the page nobody built in an Express app, even when a menu or a test links to it', () => {
    const root = project(LIST, {
      'src/app.ts': "app.get('/login', show)\nconst nav = [{ label: 'Users', href: '/app/users' }]\nres.redirect(303, '/app/users')\ndb.from('users')",
      'src/students.ts': "{ method: 'get', path: '/app/students' }, { method: 'get', path: '/app/students/new' }",
      'src/exams.ts': "getRoute('/app/exams/:examId/marks', 'exams.marks', marks); getRoute('/app/reports/:student/:exam', 'x', report)",
      'src/rooms.ts': "setupGet('/app/rooms', renderRooms)",
      'tests/users.test.ts': "agent.get('/app/users')"
    })
    expect(unbuiltPages(root)).toEqual(['/app/users'])
    writeFileSync(join(root, 'src', 'users.ts'), "{ method: 'get', path: '/app/users', handler }")
    expect(unbuiltPages(root)).toEqual([])
  })

  it('knows mounted routers, nested routes and pages that are files', () => {
    expect(unbuiltPages(project('- `/shop/cart`\n- `/shop/orders`\n- `/shop/refunds`', { 'src/shop.js': "router.get('/cart', a)\nrouter.get('/orders', b)\napp.use('/shop', router)" }))).toEqual(['/shop/refunds'])
    expect(unbuiltPages(project('- `/team`\n- `/team/roles`\n- `/billing`', { 'src/App.tsx': '<Route path="team"><Route path="roles" /></Route>\n<Link to="/billing" />' }))).toEqual(['/billing'])
    expect(unbuiltPages(project('- `/users`\n- `/users/[id]/edit`\n- `/billing`', { 'src/app/(staff)/users/page.tsx': 'x', 'src/app/(staff)/users/[userId]/edit/page.tsx': '<a href="/billing">' }))).toEqual(['/billing'])
  })

  it('says nothing when the pages are named in a way it does not know, or after the first build', () => {
    expect(unbuiltPages(project('- `/a-page`\n- `/b-page`\n- `/c-page`', { 'config/routes.rb': 'resources :a_page' }))).toEqual([])
    const root = project('- `/login`\n- `/users`', { 'src/app.ts': "app.get('/login', show)" })
    expect(unbuiltPages(root)).toEqual(['/users'])
    mkdirSync(join(root, 'docs', 'changes'))
    expect(unbuiltPages(root)).toEqual([])
  })

  it('goes through self-repair as one task with a clear order', async () => {
    const asked: RepairTask[] = []
    let missing = ['/app/users']
    const report = await selfRepair({
      check: async () => withPages({ ran: false, ok: true, runs: [], reason: 'nothing to run' }, missing),
      fix: async (tasks) => { asked.push(...tasks); missing = []; return tasks.length },
      roles: () => ['backend', 'frontend'], stopped: () => false
    })
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ title: 'Build the pages the plan names', role: 'frontend' })
    expect(asked[0].description).toContain('/app/users')
    expect(report.rounds).toBe(1)
    expect(withPages({ ran: true, ok: true, runs: [], reason: '' }, ['/x']).runs[0].label).toBe(PAGES_CHECK)
  })
})

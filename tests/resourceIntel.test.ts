import { describe, expect, it } from 'vitest'
import {
  alternativesFor, autoProposals, entryId, mergeEntry, newEntry, parseAwesomeList, parseGithubSearch, parseHfModels,
  recheckStatus, registryBlock, scoreEntry, searchRegistry
} from '../src/shared/resourceIntel'

const NOW = Date.parse('2026-12-22T00:00:00Z')
const DAY = 86_400_000

describe('parsing sources', () => {
  it('reads an awesome list by heading, drops badges and emoji markers, and keeps the free-tier note', () => {
    const md = [
      '## Table of Contents', '  * [CI and CD](#ci-and-cd)',
      '## CI and CD', '  * [Buildkite](https://buildkite.com/) - Free for 3 users, unlimited builds',
      '## Servers',
      '- [acme/mcp-db](https://github.com/acme/mcp-db) [![badge](https://glama.ai/b.svg)](https://glama.ai/x) 📇 ☁️ - Query Postgres from an agent.'
    ].join('\n')
    const ffd = parseAwesomeList(md, 'free-for-dev', NOW)
    expect(ffd.map((e) => e.name)).toEqual(['Buildkite', 'acme/mcp-db'])
    expect(ffd[0]).toMatchObject({ category: 'CI and CD', costs: 'Free for 3 users, unlimited builds', id: 'link:buildkite.com' })
    expect(ffd[1]).toMatchObject({ id: 'github:acme/mcp-db', description: 'Query Postgres from an agent.' })
    expect(parseAwesomeList(md, 'awesome', NOW, 1)).toHaveLength(1)
  })

  it('reads GitHub search and Hugging Face answers', () => {
    const [repo] = parseGithubSearch({ items: [{ full_name: 'o/r', html_url: 'https://github.com/o/r', description: 'x', stargazers_count: 1200, pushed_at: '2026-12-20T00:00:00Z', archived: false, license: { spdx_id: 'MIT' }, topics: ['mcp'] }] }, 'MCP servers', NOW)
    expect(repo).toMatchObject({ id: 'github:o/r', license: 'MIT', stars: 1200, capabilities: ['mcp'], category: 'MCP servers' })
    expect(parseGithubSearch({ message: 'rate limited' }, 'x')).toEqual([])
    const [model] = parseHfModels([{ id: 'org/Coder-7B', likes: 50, tags: ['text-generation', 'license:apache-2.0', 'gguf', 'region:us'], lastModified: '2026-12-01T00:00:00Z', pipeline_tag: 'text-generation' }], NOW)
    expect(model).toMatchObject({ id: 'hf:org/coder-7b', license: 'Apache-2.0', capabilities: ['text-generation', 'gguf'], category: 'Local models' })
  })

  it('gives one id per repository whatever the link looks like', () => {
    expect(entryId('https://github.com/Owner/Repo.git')).toBe('github:owner/repo')
    expect(entryId('https://www.github.com/owner/repo/')).toBe('github:owner/repo')
    expect(entryId('https://www.example.com/pricing/')).toBe('link:example.com/pricing')
  })
})

describe('scoring and versions', () => {
  const base = { stars: 5000, pushedAt: NOW - 5 * DAY, status: 'ok' as const, release: 'v1.0.0', license: 'MIT', source: 'github' as const }
  it('rewards active, popular, permissively licensed projects and zeroes dead ones', () => {
    const good = scoreEntry(base, NOW)
    expect(good).toBeGreaterThanOrEqual(85)
    expect(scoreEntry({ ...base, pushedAt: NOW - 400 * DAY }, NOW)).toBeLessThan(good)
    expect(scoreEntry({ ...base, license: '' }, NOW)).toBeLessThan(good)
    expect(scoreEntry({ ...base, status: 'archived' }, NOW)).toBe(0)
    expect(scoreEntry({ ...base, status: 'delisted' }, NOW)).toBe(0)
  })

  it('records status, licence and release changes as new versions and keeps history short', () => {
    let e = newEntry({ name: 'o/r', url: 'https://github.com/o/r', source: 'github', license: 'MIT' }, NOW)
    e = mergeEntry(e, { stars: 10 }, NOW)
    expect(e.version).toBe(1)
    e = mergeEntry(e, { status: 'archived', release: 'v2' }, NOW)
    expect(e).toMatchObject({ version: 2, status: 'archived', score: 0 })
    expect(e.history[0]!.change).toBe('status unchecked -> archived; release (none) -> v2')
    for (let i = 0; i < 15; i++) e = mergeEntry(e, { release: `v${i + 3}` }, NOW)
    expect(e.history).toHaveLength(10)
  })

  it('reads a recheck answer without mistaking a rate limit for a dead link', () => {
    expect(recheckStatus({ http: 404 }, NOW)).toBe('broken')
    expect(recheckStatus({ http: 403 }, NOW)).toBe('ok')
    expect(recheckStatus({ http: 429 }, NOW)).toBe('ok')
    expect(recheckStatus({ http: 200, archived: true }, NOW)).toBe('archived')
    expect(recheckStatus({ http: 200, pushedAt: NOW - 400 * DAY }, NOW)).toBe('stale')
  })
})

describe('search, alternatives, planner block and proposals', () => {
  const entries = [
    newEntry({ name: 'auth-kit', url: 'https://github.com/a/auth-kit', source: 'github', category: 'Auth', description: 'Login and sessions for web apps', capabilities: ['auth'], stars: 9000, pushedAt: NOW - DAY, license: 'MIT', status: 'ok' }, NOW),
    newEntry({ name: 'old-auth', url: 'https://github.com/b/old-auth', source: 'github', category: 'Auth', description: 'Login helpers', capabilities: ['auth'], stars: 300, pushedAt: NOW - 500 * DAY, license: 'MIT', status: 'stale' }, NOW),
    newEntry({ name: 'gone-auth', url: 'https://github.com/c/gone', source: 'github', category: 'Auth', description: 'Login', capabilities: ['auth'], stars: 99999, status: 'broken' }, NOW),
    newEntry({ name: 'chart-lib', url: 'https://github.com/d/chart', source: 'github', category: 'Charts', description: 'Charts', capabilities: ['charts'], stars: 100, license: 'MIT' }, NOW)
  ]
  it('ranks relevant live entries, best first, and never returns broken ones', () => {
    const hits = searchRegistry(entries, 'a site with login', 10)
    expect(hits.map((h) => h.name)).toEqual(['auth-kit', 'old-auth'])
    expect(hits[0]!.why).toMatch(/login|auth/)
  })

  it('suggests a live alternative for a stale entry', () => {
    expect(alternativesFor(entries, entries[1]!).map((a) => a.name)).toEqual(['auth-kit'])
  })

  it('keeps the planner block small and labels the text as untrusted', () => {
    const block = registryBlock(searchRegistry(entries, 'login', 10))
    expect(block).toContain('auth-kit')
    expect(block).toContain('untrusted')
    expect(block).not.toContain('gone-auth')
    expect(block.split('\n').length).toBeLessThanOrEqual(6)
    expect(registryBlock([])).toBe('')
  })

  it('proposes only new, well-scored, IDE-relevant tools, once each', () => {
    const mcp = newEntry({ name: 'x/mcp', url: 'https://github.com/x/mcp', source: 'github', category: 'MCP servers', stars: 20000, pushedAt: NOW - DAY, license: 'MIT', status: 'ok', release: 'v1' }, NOW)
    const ffd = newEntry({ name: 'Svc', url: 'https://svc.dev', source: 'free-for-dev', category: 'Developer tools', stars: 20000, status: 'ok' }, NOW)
    expect(autoProposals([mcp, ffd, entries[3]!], new Set(), NOW).map((p) => p.entryId)).toEqual(['github:x/mcp'])
    expect(autoProposals([mcp], new Set(['github:x/mcp']), NOW)).toEqual([])
  })
})

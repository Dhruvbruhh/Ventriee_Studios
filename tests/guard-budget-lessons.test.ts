import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildCliInvocation } from '../src/main/engines/engines'
import { holdOpenCodeGuard } from '../src/main/engines/opencodeGuard'
import { claudeDenyList, openCodePermission } from '../src/shared/commandGuard'
import { fitPrompt, promptCharBudget } from '../src/shared/promptBudget'
import { renderChangeSpec, tickChangeSpec, writeChangeSpec } from '../src/main/orchestration/changeSpec'
import { readReviews, saveReview } from '../src/main/extensions/mcpReviews'
import { githubTokenSource } from '../src/main/knowledge/resourceRegistry'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'

const base = { model: '', endpoint: '', system: '', prompt: 'x', cwd: '.', maxTokens: 10, timeoutMs: 1000 }

describe('destructive command guard', () => {
  it('gives Claude Code a deny list for both shell tools', () => {
    const args = buildCliInvocation({ ...base, engine: 'cli-claude', writes: true } as never).args
    const list = args[args.indexOf('--disallowedTools') + 1]
    expect(list).toContain('Bash(rm -rf *)')
    expect(list).toContain('PowerShell(git push --force*)')
    expect(claudeDenyList().length).toBeGreaterThan(40)
    expect(list.split(',')).not.toContain('Write')
  })

  it('keeps a read-only Claude run from editing files, but lets it run checks', () => {
    const args = buildCliInvocation({ ...base, engine: 'cli-claude' } as never).args
    const denied = args[args.indexOf('--disallowedTools') + 1].split(',')
    expect(denied).toEqual(expect.arrayContaining(['Write', 'Edit', 'MultiEdit']))
    expect(denied).not.toContain('Bash')
    expect(denied).not.toContain('PowerShell')
  })

  it('gives the planning chat no shell, so it cannot write through redirects', () => {
    const args = buildCliInvocation({ ...base, engine: 'cli-claude', noShell: true } as never).args
    const denied = args[args.indexOf('--disallowedTools') + 1].split(',')
    expect(denied).toEqual(expect.arrayContaining(['Write', 'Edit', 'Bash', 'PowerShell']))
  })

  it('protects the OpenCode guard file from the agent itself', () => {
    const p = openCodePermission()
    expect(p.bash['rm -rf *']).toBe('deny')
    expect(p.bash['*.opencode*']).toBe('deny')
    expect(p.edit['*.opencode*']).toBe('deny')
  })

  it('adds the OpenCode guard for a run and removes it after, also when runs overlap', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ventriee-ocg-'))
    mkdirSync(join(dir, '.git', 'info'), { recursive: true })
    const file = join(dir, '.opencode', 'opencode.json')
    const a = holdOpenCodeGuard(dir)
    const b = holdOpenCodeGuard(dir)
    expect(JSON.parse(readFileSync(file, 'utf8')).permission.bash['rm -rf *']).toBe('deny')
    a()
    expect(existsSync(file)).toBe(true)
    b()
    expect(existsSync(join(dir, '.opencode'))).toBe(false)
    expect(readFileSync(join(dir, '.git', 'info', 'exclude'), 'utf8')).toContain('.opencode/opencode.json')
  })

  it('merges into an existing OpenCode config, puts it back after, and leaves JSONC alone', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ventriee-ocg-'))
    mkdirSync(join(dir, '.opencode'))
    const file = join(dir, '.opencode', 'opencode.json')
    const own = JSON.stringify({ model: 'x/y', permission: { bash: 'ask', webfetch: 'deny' } })
    writeFileSync(file, own)
    const release = holdOpenCodeGuard(dir)
    const during = JSON.parse(readFileSync(file, 'utf8'))
    expect(during.model).toBe('x/y')
    expect(during.permission.webfetch).toBe('deny')
    expect(Object.entries(during.permission.bash)[0]).toEqual(['*', 'ask'])
    expect(during.permission.bash['git reset --hard*']).toBe('deny')
    release()
    expect(readFileSync(file, 'utf8')).toBe(own)
    writeFileSync(file, '{ // comment\n}')
    holdOpenCodeGuard(dir)()
    expect(readFileSync(file, 'utf8')).toBe('{ // comment\n}')
  })
})

describe('prompt budget', () => {
  const prompt = (n: number) => ['Intro', '## Task\nBuild it', `## Design kit\n${'k'.repeat(n)}`, `## Context for this task\n${'c'.repeat(n)}`, '## Rules\n1. Never include secrets.'].join('\n')

  it('leaves a prompt that fits alone', () => {
    expect(fitPrompt(prompt(10), 10_000).text).toBe(prompt(10))
  })

  it('drops optional sections first, then shortens context, never the task or rules', () => {
    const r = fitPrompt(prompt(8000), 9000)
    expect(r.dropped).toEqual(['Design kit'])
    expect(r.cut).toEqual([])
    const tight = fitPrompt(prompt(8000), 3000)
    expect(tight.cut).toEqual(['Context for this task'])
    expect(tight.text).toContain('## Task\nBuild it')
    expect(tight.text).toContain('Never include secrets.')
    expect(tight.text.length).toBeLessThanOrEqual(3000)
  })

  it('scales with the model window and keeps a floor', () => {
    expect(promptCharBudget(200_000)).toBe(320_000)
    expect(promptCharBudget(4_000)).toBe(12_000)
  })
})

describe('change records for existing projects', () => {
  it('writes why, requirements and a checklist, then ticks what finished', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ventriee-chg-'))
    const tasks = [
      { title: 'Add dark mode', description: 'Toggle in header', acceptance: 'Toggle switches theme', role: 'frontend' },
      { title: 'Save preference', description: 'Persist it', acceptance: 'Survives reload', role: 'backend' }
    ]
    const rel = writeChangeSpec(dir, 'Add a dark mode\nThe owner wants it', tasks, 'Two tasks', new Date('2026-12-22T00:00:00Z'))
    expect(rel).toBe('docs/changes/2026-12-22-add-a-dark-mode.md')
    expect(writeChangeSpec(dir, 'Add a dark mode', tasks, '', new Date('2026-12-22T00:00:00Z'))).toBeNull()
    tickChangeSpec(dir, rel!, [{ title: 'Add dark mode', status: 'done' }, { title: 'Save preference', status: 'failed' }])
    const text = readFileSync(join(dir, rel!), 'utf8')
    expect(text).toContain('### Requirement: Add dark mode')
    expect(text).toContain('- [x] Add dark mode (frontend)')
    expect(text).toContain('- [ ] NOT DONE: Save preference (backend)')
    expect(renderChangeSpec('x', [], '', '2026-01-01')).toContain('## Why')
  })
})

describe('lessons across projects', () => {
  it('records a rescued task in the global note every project can read, newest 40 kept', () => {
    const userData = mkdtempSync(join(tmpdir(), 'ventriee-gl-'))
    const store = new Store(join(userData, 'v.db'))
    const memory = new MemoryService(store, userData)
    const a = store.createProject({ name: 'A', path: join(userData, 'a'), description: '' } as never)
    const b = store.createProject({ name: 'B', path: join(userData, 'b'), description: '' } as never)
    const task = { title: 'Stripe checkout', role: 'backend', attempts: 2, review: 'Webhook signature check failed', acceptance: '' }
    memory.recordTaskOutcome(task as never, null, a, true, 'npm test passed')
    for (let i = 0; i < 45; i++) memory.appendGlobalLesson(`filler ${i}`)
    const doc = store.memories(b.id).find((m) => m.path === 'global/lessons.md')!
    expect(doc.body.split('\n').filter((l) => l.startsWith('- ')).length).toBe(40)
    memory.recordTaskOutcome(task as never, null, a, true, 'npm test passed')
    expect(memory.retrieve(b.id, 'stripe webhook checkout').some((m) => m.path === 'global/lessons.md')).toBe(true)
  })
})

describe('MCP server ratings', () => {
  it('saves, updates and removes a rating and refuses bad input', () => {
    const map = new Map<string, string>()
    const kv = { kvGet: (k: string) => map.get(k) ?? null, kvSet: (k: string, v: string) => void map.set(k, v) }
    saveReview(kv, 'io.github.x/postgres', 4, '  fast  ', 1)
    expect(readReviews(kv)['io.github.x/postgres']).toEqual({ stars: 4, note: 'fast', at: 1 })
    saveReview(kv, 'io.github.x/postgres', 0, '')
    expect(readReviews(kv)).toEqual({})
    expect(() => saveReview(kv, 'x', 6, '')).toThrow()
    expect(() => saveReview(kv, '', 3, '')).toThrow()
    map.set('mcpReviews', 'not json')
    expect(readReviews(kv)).toEqual({})
  })
})

describe('GitHub sign-in for discovery', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('sends the GitHub CLI token to api.github.com only', async () => {
    const seen: Array<[string, string | null]> = []
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => { seen.push([input, new Headers(init?.headers).get('Authorization')]); return new Response('{}') })
    const g = githubTokenSource(async () => ({ ok: true, out: 'gho_abcdefghijklmnopqrstuvwxyz0123\n' }))
    await g.fetcher('https://api.github.com/search/repositories?q=x')
    await g.fetcher('https://raw.githubusercontent.com/a/b/main/README.md')
    expect(seen).toEqual([['https://api.github.com/search/repositories?q=x', 'Bearer gho_abcdefghijklmnopqrstuvwxyz0123'], ['https://raw.githubusercontent.com/a/b/main/README.md', null]])
    expect(g.signedIn()).toBe(true)
  })

  it('works without a sign-in and ignores odd output', async () => {
    vi.stubGlobal('fetch', async (_i: string, init?: RequestInit) => new Response(new Headers(init?.headers).get('Authorization') ?? 'none'))
    const g = githubTokenSource(async () => ({ ok: true, out: 'You are not logged into any GitHub hosts' }))
    expect(await (await g.fetcher('https://api.github.com/rate_limit')).text()).toBe('none')
    expect(g.signedIn()).toBe(false)
  })
})

it('keeps a host Claude Code session out of agent environments', async () => {
  const { ownEnv } = await import('../src/main/engines/cli')
  expect(ownEnv({ PATH: 'p', CLAUDECODE: '1', CLAUDE_CODE_MESSAGING_TOKEN: 't', CLAUDE_CONFIG_DIR: 'd' })).toEqual({ PATH: 'p', CLAUDE_CONFIG_DIR: 'd' })
})

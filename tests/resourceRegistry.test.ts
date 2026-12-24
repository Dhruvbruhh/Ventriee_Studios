import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ResourceRegistry, GITHUB_TOPICS, LISTS } from '../src/main/knowledge/resourceRegistry'
import { parsePlanAnswer } from '../src/main/orchestration/planner'

const NOW = Date.parse('2026-12-22T00:00:00Z')
const DAY = 86_400_000

function kv() {
  const map = new Map<string, string>()
  return { kvGet: (k: string) => map.get(k) ?? null, kvSet: (k: string, v: string) => void map.set(k, v), map }
}

const repo = (name: string, extra: Record<string, unknown> = {}) => ({
  full_name: name, html_url: `https://github.com/${name}`, description: `${name} tool`, stargazers_count: 20000,
  pushed_at: '2026-12-20T00:00:00Z', archived: false, license: { spdx_id: 'MIT' }, topics: ['mcp'], ...extra
})

/** A fake web: one awesome list, GitHub search and repo answers, Hugging Face. */
function web(opts: { list?: string; repoStatus?: Record<string, number>; archived?: string[] } = {}) {
  const calls: string[] = []
  const fetcher = (async (input: string | URL) => {
    const url = String(input)
    calls.push(url)
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    if (url.includes('free-for-dev/master')) return new Response(opts.list ?? '## Hosting\n* [Host A](https://host-a.dev/) - Free 1 GB\n* [Host B](https://host-b.dev/) - Free tier\n', { status: 200 })
    if (url.includes('awesome-mcp-servers')) return new Response('## Databases\n- [acme/db-mcp](https://github.com/acme/db-mcp) - Postgres for agents\n', { status: 200 })
    if (url.includes('/search/repositories')) return json({ items: [repo('new/agent-kit', { topics: ['mcp', 'agent'] })] })
    if (url.includes('/releases/latest')) return json({ tag_name: 'v3.1.0' })
    const r = /api\.github\.com\/repos\/(.+)$/.exec(url)
    if (r) {
      const status = opts.repoStatus?.[r[1]!] ?? 200
      return status === 200 ? json(repo(r[1]!, { archived: opts.archived?.includes(r[1]!) ?? false })) : json({ message: 'Not Found' }, status)
    }
    if (url.includes('huggingface.co/api/models')) return json([{ id: 'org/coder-7b', likes: 40, tags: ['text-generation', 'license:mit'], lastModified: '2026-12-10T00:00:00Z' }])
    return new Response('', { status: url.includes('host-b') ? 404 : 200 })
  }) as typeof fetch
  return { fetcher, calls }
}

const noExec = async () => ({ ok: true, out: '' })
const nopause = async () => {}

describe('ResourceRegistry', () => {
  it('discovers from every source without installing anything, and proposes new IDE-relevant tools', async () => {
    const store = kv()
    const { fetcher, calls } = web()
    const reg = new ResourceRegistry(store, {} as never, fetcher, noExec, nopause)
    const res = await reg.discover(NOW)
    expect(res.errors).toEqual([])
    const ids = reg.view('').matches.map((m) => m.id)
    expect(ids).toEqual(expect.arrayContaining(['github:new/agent-kit', 'github:affaan-m/ecc', 'link:host-a.dev', 'github:acme/db-mcp', 'hf:org/coder-7b']))
    expect(calls.filter((c) => c.includes('/search/repositories'))).toHaveLength(GITHUB_TOPICS.length * 2)
    expect(calls.filter((c) => LISTS.some((l) => c === l.url))).toHaveLength(LISTS.length)
    expect(reg.view('').proposals.map((p) => p.entryId)).toContain('github:new/agent-kit')
  })

  it('marks list entries that vanished as delisted, unless the whole list changed format', async () => {
    const store = kv()
    const reg = new ResourceRegistry(store, {} as never, web().fetcher, noExec, nopause)
    await reg.discover(NOW)
    const one = '## Hosting\n* [Host A](https://host-a.dev/) - Free 1 GB\n'
    await new ResourceRegistry(store, {} as never, web({ list: one }).fetcher, noExec, nopause).discover(NOW + DAY)
    const state = JSON.parse(store.map.get('resourceRegistry')!)
    expect(state.entries['link:host-b.dev'].status).toBe('delisted')
    expect(state.entries['link:host-b.dev'].history.at(-1).change).toMatch(/-> delisted/)
    // A list that suddenly has almost nothing is a format change, not mass delisting.
    await new ResourceRegistry(store, {} as never, web({ list: '# moved\n' }).fetcher, noExec, nopause).discover(NOW + 2 * DAY)
    expect(JSON.parse(store.map.get('resourceRegistry')!).entries['link:host-a.dev'].status).not.toBe('delisted')
  })

  it('rechecks links, archived and missing repos and latest releases, and versions the changes', async () => {
    const store = kv()
    const reg0 = new ResourceRegistry(store, {} as never, web().fetcher, noExec, nopause)
    await reg0.discover(NOW)
    const reg = new ResourceRegistry(store, {} as never, web({ archived: ['new/agent-kit'], repoStatus: { 'acme/db-mcp': 404 } }).fetcher, noExec, nopause)
    await reg.recheck(50, NOW)
    const e = JSON.parse(store.map.get('resourceRegistry')!).entries
    expect(e['github:new/agent-kit']).toMatchObject({ status: 'archived', score: 0 })
    expect(e['github:new/agent-kit'].version).toBeGreaterThan(1)
    expect(e['github:acme/db-mcp'].status).toBe('broken')
    expect(e['github:affaan-m/ecc']).toMatchObject({ status: 'ok', release: 'v3.1.0' })
    expect(e['link:host-b.dev'].status).toBe('broken')
    // Checked entries wait a week before the next recheck.
    expect(await reg.recheck(50, NOW + DAY)).toBe(0)
  })

  it('keeps proposals and decisions made while discovery, a recheck or an evaluation runs', async () => {
    const store = kv()
    let during: (() => void) | null = null
    const once = () => { const f = during; during = null; f?.() }
    const { fetcher } = web()
    const slow = (async (...a: Parameters<typeof fetch>) => { once(); return fetcher(...a) }) as typeof fetch
    const exec = (async () => { once(); return { ok: false, out: 'no clone' } }) as never
    const reg = new ResourceRegistry(store, {} as never, slow, exec, nopause)
    const status = (id: string) => (JSON.parse(store.map.get('resourceRegistry')!).proposals as Array<{ id: string; status: string }>).find((p) => p.id === id)?.status

    let a = ''
    during = () => { a = reg.propose('https://a.dev', 'x', 'owner', NOW).id }
    await reg.discover(NOW)
    expect(status(a)).toBe('proposed')

    during = () => { void reg.decide(a, false, NOW) }
    await reg.recheck(50, NOW)
    expect(status(a)).toBe('rejected')

    const b = reg.propose('https://github.com/some/tool', 'x', 'owner', NOW).id
    during = () => { void reg.decide(b, false, NOW) }
    await reg.evaluate(b, NOW)
    expect(status(b)).toBe('rejected')
  })

  it('gives the planner a short block for the project, empty when nothing fits', async () => {
    const reg = new ResourceRegistry(kv(), {} as never, web().fetcher, noExec, nopause)
    await reg.discover(NOW)
    expect(reg.planningBlock('free hosting for my site')).toContain('Host A')
    expect(reg.planningBlock('')).toBe('')
    expect(reg.planningBlock('quantum knitting')).toBe('')
  })

  it('evaluates a proposal in a throwaway clone, runs no install, and blocks approval of a failed one', async () => {
    const store = kv()
    const cmds: string[][] = []
    // Fake git: "clones" a repo with a postinstall script and no licence.
    const exec = (async (cmd: string, args: string[]) => {
      cmds.push([cmd, ...args])
      if (cmd === 'git' && args[0] === 'clone') {
        const dir = args.at(-1)!
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: { postinstall: 'node setup.js' }, dependencies: { a: '1' } }))
        writeFileSync(join(dir, 'index.js'), 'module.exports = 1\n')
      }
      return { ok: true, out: '' }
    }) as never
    const reg = new ResourceRegistry(store, {} as never, web().fetcher, exec, nopause)
    const p = reg.propose('https://github.com/some/tool', 'Would speed up reviews', 'conductor', NOW)
    expect(reg.propose('https://github.com/some/tool', 'again', 'owner', NOW).id).toBe(p.id)
    await expect(reg.decide(p.id, true)).rejects.toThrow(/Evaluate it first/)
    const ev = await reg.evaluate(p.id, NOW)
    expect(ev.verdict).toBe('caution')
    expect(ev.notes.join('\n')).toMatch(/No licence[\s\S]*postinstall[\s\S]*1 runtime dependencies[\s\S]*Static scan/)
    expect(cmds.every((c) => c[0] === 'git' && c[1] === 'clone')).toBe(true)
    const { proposal, installed } = await reg.decide(p.id, true, NOW)
    expect(proposal.status).toBe('approved')
    expect(installed).toBeNull()
    expect(() => reg.propose('http://insecure.dev', 'x', 'owner')).toThrow(/https/)
  })
})

describe('Conductor IDE suggestions', () => {
  it('keeps at most two https suggestions from the plan answer', () => {
    const plan = parsePlanAnswer(JSON.stringify({
      summary: 's',
      tasks: [{ title: 'Page', description: 'd', acceptance: 'a', role: 'frontend' }],
      ideSuggestions: [{ url: 'https://github.com/a/b', reason: 'faster' }, { url: 'javascript:alert(1)' }, { url: 'https://x.dev' }, { url: 'https://y.dev' }]
    }), ['frontend'])
    expect(plan?.ideSuggestions).toEqual([{ url: 'https://github.com/a/b', reason: 'faster' }, { url: 'https://x.dev', reason: '' }])
  })
})

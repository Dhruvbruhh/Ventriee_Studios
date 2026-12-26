import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { CodeGraph, codeMapBlock } from '../src/main/knowledge/codegraph'
import { mapHits } from '../src/renderer/src/components/GraphPanel'
import { GRAPHIFY_VERSION, GraphifyTool, UV_BUILDS } from '../src/main/knowledge/graphifyTool'

const SAMPLE = `Graph: graphify-out/graph.json (654 nodes) | Traversal: BFS depth=2
[i] Complete answer over budget: tip text
NODE routeModels() [src=shared/routing.ts loc=L154 community=routing.ts]
EDGE routeModels() --calls--> scoreModel()
Tip: set GEMINI_API_KEY`

describe('code map', () => {
  it('keeps graph lines, drops tips, caps size', () => {
    const block = codeMapBlock(SAMPLE)
    expect(block).toContain('NODE routeModels()')
    expect(block).toContain('EDGE routeModels()')
    expect(block).not.toContain('Tip:')
    expect(block).not.toContain('[i]')
    expect(codeMapBlock('nothing useful')).toBe('')
    expect(codeMapBlock(SAMPLE, 80).length).toBeLessThan(200)
  })

  it('is a no-op without graphify', async () => {
    const graph = new CodeGraph(async () => ({ ok: false, out: '' }))
    const dir = mkdtempSync(join(tmpdir(), 'cg-'))
    expect(await graph.context(dir, 'anything')).toBe('')
  })

  it('builds once, keeps the cache out of git, and queries an existing graph', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cg-'))
    const calls: string[][] = []
    const graph = new CodeGraph(async (args) => {
      calls.push(args)
      if (args.includes('--help')) return { ok: true, out: 'Usage: graphify <command>' }
      if (args.includes('update')) { mkdirSync(join(dir, 'graphify-out'), { recursive: true }); writeFileSync(join(dir, 'graphify-out', 'graph.json'), '{}'); return { ok: true, out: '' } }
      return { ok: true, out: SAMPLE }
    })
    await graph.refresh(dir)
    expect(readFileSync(join(dir, 'graphify-out', '.gitignore'), 'utf8')).toBe('*\n')
    expect(existsSync(join(dir, 'graphify-out', 'graph.json'))).toBe(true)
    const block = await graph.context(dir, 'routing')
    expect(block).toContain('Code map')
    expect(calls.filter((c) => c.includes('update'))).toHaveLength(1)
  })

  it('gives the first task a map by waiting for the first build', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cg-'))
    const graph = new CodeGraph(async (args) => {
      if (args.includes('update')) { await new Promise((r) => setTimeout(r, 20)); writeFileSync(join(dir, 'graphify-out', 'graph.json'), '{"nodes":[{},{}]}') }
      return { ok: true, out: args.includes('query') ? SAMPLE : 'graphify' }
    })
    const [a, b] = await Promise.all([graph.context(dir, 'routing'), graph.context(dir, 'routing')])
    expect(a).toContain('NODE routeModels()')
    expect(b).toBe(a)
    expect(await graph.status(dir)).toMatchObject({ indexed: true, nodes: 2 })
  })

  it('shows an answer as names and places', () => {
    expect(mapHits(SAMPLE)).toEqual([{ name: 'routeModels()', where: 'shared/routing.ts:154' }])
    expect(mapHits('No matching nodes found.')).toEqual([])
  })

  it('uses its own copy first, and says why when it could not be set up', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cg-'))
    const used: string[] = []
    const run = async (args: string[]) => { used.push(args[0]); return { ok: false, out: '' } }
    await new CodeGraph(run, { path: () => '/own/graphify', ensure: async () => '/own/graphify', lastError: '' }).build(dir)
    expect(new Set(used)).toEqual(new Set(['/own/graphify']))
    const r = await new CodeGraph(run, { path: () => null, ensure: async () => null, lastError: 'no internet' }).build(dir)
    expect(r).toEqual({ ok: false, out: 'no internet' })
    expect(await new CodeGraph(run).query(dir, '  ')).toEqual({ ok: false, out: 'Empty question' })
  })
})

describe('the built-in graphify', () => {
  const setup = (body: string, installs = true) => {
    const data = mkdtempSync(join(tmpdir(), 'gt-'))
    const calls: string[][] = []
    let downloads = 0
    const fetcher = (async () => { downloads += 1; return new Response(body) }) as unknown as typeof fetch
    const exec = async (cmd: string, args: string[], _cwd: string, env: NodeJS.ProcessEnv) => {
      calls.push([cmd, ...args])
      if (installs && args[0] === 'tool') { mkdirSync(env.UV_TOOL_BIN_DIR!, { recursive: true }); writeFileSync(join(env.UV_TOOL_BIN_DIR!, 'graphify'), '') }
      return { ok: installs || args[0] !== 'tool', out: installs ? '' : 'offline' }
    }
    return { tool: new GraphifyTool(data, fetcher, exec, 'linux-x64'), calls, downloads: () => downloads }
  }

  it('runs nothing when the download is not the known one, and does not hammer the network', async () => {
    const { tool, calls, downloads } = setup('something else')
    expect(await tool.ensure()).toBeNull()
    expect(tool.lastError).toContain('fingerprint')
    expect(calls).toEqual([])
    await tool.ensure()
    expect(downloads()).toBe(1)
    await tool.ensure(true)
    expect(downloads()).toBe(2)
  })

  it('installs once for everyone who asks, and counts only a finished install', async () => {
    const real = UV_BUILDS['linux-x64'].sha256
    UV_BUILDS['linux-x64'].sha256 = createHash('sha256').update('uv').digest('hex')
    try {
      const { tool, calls, downloads } = setup('uv')
      const [a, b] = await Promise.all([tool.ensure(), tool.ensure()])
      expect(a).toMatch(/graphify$/)
      expect(b).toBe(a)
      expect(downloads()).toBe(1)
      expect(calls.at(-1)).toEqual(expect.arrayContaining([`graphifyy==${GRAPHIFY_VERSION}`, '--no-build', '--exclude-newer']))
      const broken = setup('uv', false).tool
      expect(await broken.ensure()).toBeNull()
      expect(broken.path()).toBeNull()
    } finally { UV_BUILDS['linux-x64'].sha256 = real }
  })
})

/** Network, about 60 MB: LIVE_GRAPHIFY=1 npx vitest run tests/codegraph.test.ts */
describe.skipIf(!process.env.LIVE_GRAPHIFY)('graphify, for real', { timeout: 300_000 }, () => {
  it('installs on a computer without it and maps a project', async () => {
    const tool = new GraphifyTool(mkdtempSync(join(tmpdir(), 'gt-')))
    const dir = mkdtempSync(join(tmpdir(), 'cg-'))
    writeFileSync(join(dir, 'mail.ts'), "import { check } from './check'\nexport function sendMail(to: string) { return check(to) }\n")
    writeFileSync(join(dir, 'check.ts'), 'export function check(to: string) { return to.includes("@") }\n')
    const graph = new CodeGraph(undefined, tool)
    expect(await graph.build(dir), tool.lastError).toMatchObject({ ok: true })
    expect(await graph.context(dir, 'sendMail check')).toContain('sendMail()')
  })
})

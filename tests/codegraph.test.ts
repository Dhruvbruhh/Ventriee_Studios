import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CodeGraph, codeMapBlock } from '../src/main/knowledge/codegraph'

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

  it('builds once, excludes the cache from git, and queries an existing graph', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cg-'))
    mkdirSync(join(dir, '.git', 'info'), { recursive: true })
    const calls: string[][] = []
    const graph = new CodeGraph(async (args) => {
      calls.push(args)
      if (args.includes('--help')) return { ok: true, out: 'Usage: graphify <command>' }
      if (args.includes('update')) { mkdirSync(join(dir, 'graphify-out'), { recursive: true }); writeFileSync(join(dir, 'graphify-out', 'graph.json'), '{}'); return { ok: true, out: '' } }
      return { ok: true, out: SAMPLE }
    })
    await graph.refresh(dir)
    expect(readFileSync(join(dir, '.git', 'info', 'exclude'), 'utf8')).toContain('graphify-out/')
    expect(existsSync(join(dir, 'graphify-out', 'graph.json'))).toBe(true)
    const block = await graph.context(dir, 'routing')
    expect(block).toContain('Code map')
    expect(calls.filter((c) => c.includes('update'))).toHaveLength(1)
  })
})

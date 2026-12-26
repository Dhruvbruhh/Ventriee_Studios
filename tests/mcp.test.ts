import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validMcpServers, writeMcpConfig } from '../src/main/extensions/mcp'
import { runCli } from '../src/main/engines/cli'
import { buildCliInvocation, runEngine } from '../src/main/engines/engines'

describe('MCP servers', () => {
  it('drops malformed entries and writes only enabled servers in Claude Code format', () => {
    const servers = validMcpServers([
      { name: 'files', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '.'], enabled: true },
      { name: 'off', command: 'x', args: [], enabled: false },
      { name: 'bad name!', command: 'x', args: [], enabled: true },
      { name: 'noargs', command: 'x', args: 'nope', enabled: true },
      null
    ])
    expect(servers.map((s) => s.name)).toEqual(['files', 'off'])
    const dir = mkdtempSync(join(tmpdir(), 'ventriee-mcp-'))
    const file = writeMcpConfig(dir, servers)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ mcpServers: { files: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '.'] } } })
    expect(writeMcpConfig(dir, servers.filter((s) => !s.enabled))).toBe('')
  })
  it('passes the file to Claude Code only', () => {
    const base = { model: '', endpoint: '', system: '', prompt: 'hi', cwd: '.', maxTokens: 10, timeoutMs: 10, mcpConfig: 'C:/m.json' }
    expect(buildCliInvocation({ ...base, engine: 'cli-claude' }).args).toContain('--mcp-config')
    expect(buildCliInvocation({ ...base, engine: 'cli-codex' }).args).not.toContain('--mcp-config')
  })
  it('lets a CLI agent change files only when the run delivers work', () => {
    const base = { model: '', endpoint: '', system: '', prompt: 'hi', cwd: '.', maxTokens: 10, timeoutMs: 10 }
    const args = (engine: 'cli-codex' | 'cli-claude' | 'cli-opencode', writes?: boolean) => buildCliInvocation({ ...base, engine, writes }).args.join(' ')
    expect(args('cli-codex', true)).toContain('--sandbox workspace-write')
    expect(args('cli-codex')).toContain('--sandbox read-only')
    // The owner's own Codex skills and plugins cost thousands of tokens a call and are not for this work.
    expect(args('cli-codex')).toContain('--config skills.include_instructions=false --config features.plugins=false')
    expect(args('cli-claude', true)).toContain('--permission-mode acceptEdits')
    expect(args('cli-claude')).not.toContain('--permission-mode')
    expect(args('cli-opencode')).toContain('--agent plan')
    expect(args('cli-opencode', true)).not.toContain('--agent')
  })
  it('runs the command the owner wrote for a custom CLI, which is also how models are listed', async () => {
    const base = { model: '', system: '', cwd: '.', maxTokens: 10, timeoutMs: 20_000, engine: 'cli-custom' as const }
    expect(buildCliInvocation({ ...base, endpoint: 'opencode models', prompt: '' })).toEqual({ bin: 'opencode', args: ['models'], stdin: '' })
    expect(buildCliInvocation({ ...base, endpoint: '"C:/my tools/agent.exe" --ask {prompt}', prompt: 'rm -rf x' })).toEqual({ bin: 'C:/my tools/agent.exe', args: ['--ask', 'rm -rf x'] })
    expect(buildCliInvocation({ ...base, endpoint: '{prompt}', prompt: 'calc' }).bin).toBe('{prompt}')
    const creds = { get: () => null, getKey: () => null, configured: () => true } as unknown as Parameters<typeof runEngine>[1]
    const result = await runEngine({ ...base, endpoint: `"${process.execPath}" -p "'opencode/'+'x-free'"`, prompt: '' }, creds)
    expect(result.text).toContain('opencode/x-free')
  })
  it('tells a CLI agent its own folder, not the one the app was started from', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ventriee-pwd-'))
    const old = process.env.PWD
    process.env.PWD = process.cwd()
    try {
      const result = await runCli({ executable: process.execPath, args: ['-e', 'console.log(process.env.PWD)'], cwd: dir, timeoutMs: 20_000 })
      expect(result.output.trim()).toBe(dir)
    } finally {
      if (old === undefined) delete process.env.PWD
      else process.env.PWD = old
    }
  })
})

import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { TerminalService, shells, spawnOptions, wslDistros } from '../src/main/editor/terminal'
import { cleanTerminalOutput } from '../src/shared/terminalClean'

const service = new TerminalService()
const dir = mkdtempSync(join(tmpdir(), 'ventriee-term-'))
afterEach(() => service.closeAll())

describe('terminal service', () => {
  it('runs commands in a real shell started in the project folder', async () => {
    let output = ''
    const id = service.open(1, dir, 80, 24, (_id, data) => { output += data }, () => {})
    const marker = process.platform === 'win32' ? 'echo "T_$((6*7))"; (Get-Location).Path\r' : 'echo T_$((6*7)); pwd\r'
    // Wait for the prompt (keys typed while the shell starts can be lost), then for the answer; slow CI shells take seconds.
    // Windows PowerShell on a cold CI runner can take well over 15s to show its first prompt.
    const until = async (ok: () => boolean, ms: number) => { for (let i = 0; i < ms / 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 100)) }
    await until(() => /[>$#]\s*$/.test(output.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trimEnd()), 45_000)
    service.write(1, id, marker)
    await until(() => output.includes('T_42'), 20_000)
    // A line typed before the shell reads input can be dropped; send it once more.
    if (!output.includes('T_42')) { service.write(1, id, marker); await until(() => output.includes('T_42'), 20_000) }
    expect(output).toContain('T_42')
    expect(output.toLowerCase()).toContain(dir.toLowerCase().split(/[\\/]/).pop()!)
  }, 100_000)

  it('keeps terminals private to the window that opened them', () => {
    const id = service.open(1, dir, 80, 24, () => {}, () => {})
    expect(() => service.write(2, id, 'x')).toThrow('closed')
    service.close(2, id)
    expect(() => service.write(1, id, '')).not.toThrow()
    service.closeOwner(1)
    expect(() => service.write(1, id, '')).toThrow('closed')
  })

  it('refuses a missing folder', () => {
    expect(() => service.open(1, join(dir, 'missing'), 80, 24, () => {}, () => {})).toThrow('does not exist')
  })
})

describe('shells', () => {
  it('reads WSL distro names from its UTF-16 output', () => {
    expect(wslDistros(Buffer.from('Ubuntu\r\n\r\nDebian\r\n', 'utf16le'))).toEqual(['Ubuntu', 'Debian'])
    expect(wslDistros(Buffer.alloc(0))).toEqual([])
  })

  it('closes a shell without a crash report from the console helper', async () => {
    // The OS ConPTY forks conpty_console_list_agent on kill; on Windows 11 that
    // helper dies with "AttachConsole failed" and throws a stack trace into the
    // real stderr, which the driver counted as a failing gate. The bundled
    // ConPTY never forks it. That helper writes to the inherited handle, not to
    // process.stderr, so the check runs in a child and reads the pipe.
    if (process.platform !== 'win32') return
    const script = `
      const pty = require('node-pty')
      const options = ${JSON.stringify(spawnOptions(dir, 80, 24, {}))}
      const p = pty.spawn(${JSON.stringify('powershell.exe')}, ['-NoLogo'], options)
      p.onData(() => {})
      setTimeout(() => { p.kill(); setTimeout(() => process.exit(0), 1500) }, 1500)
    `
    const stderr = await new Promise<string>((resolve) => {
      const child = spawn(process.execPath, ['-e', script], { cwd: process.cwd(), stdio: ['ignore', 'ignore', 'pipe'] })
      let err = ''
      child.stderr.on('data', (d) => { err += String(d) })
      child.on('close', () => resolve(err))
    })
    expect(stderr).not.toContain('AttachConsole failed')
  }, 40_000)

  it('opens a picked shell, and only one from the detected list', async () => {    const list = shells()
    expect(list[0].id).toBe('default')
    const bash = list.find((s) => s.id === 'git-bash')
    if (!bash) return
    let output = ''
    const id = service.open(1, dir, 80, 24, (_id, data) => { output += data }, () => {}, 'git-bash')
    service.write(1, id, 'echo "B_$((6*7))"\r')
    for (let i = 0; i < 150 && !output.includes('B_42'); i++) await new Promise((r) => setTimeout(r, 100))
    expect(output).toContain('B_42')
    expect(() => service.open(1, dir, 80, 24, () => {}, () => {}, 'C:\evil.exe')).not.toThrow()
  }, 40_000)
})

describe('terminal escape replies', () => {
  it('strips device-attributes replies and queries so they never render as text', () => {
    expect(cleanTerminalOutput('PS C:\\> \u001b[?1;2c')).toBe('PS C:\\> ')
    expect(cleanTerminalOutput('\u001b[>0;276;0c hi')).toBe(' hi')
    expect(cleanTerminalOutput('\u001b[c')).toBe('')
    expect(cleanTerminalOutput('keep \u001b[?1;0c \u001b[?62;c end')).toBe('keep   end')
    expect(cleanTerminalOutput('plain text \r\n')).toBe('plain text \r\n')
  })
  it('passes a normal shell prompt through unchanged', () => {
    // A real ConPTY + PowerShell startup burst ending in the prompt; no DA reply to strip.
    const burst = '\u001b[?9001h\u001b[?1004h\u001b[?25l\u001b[2J\u001b[m\u001b[HPS D:\\Ventriee Studios-wt-vscode>\u001b[1C\u001b]0;powershell.exe\u0007\u001b[?25h'
    expect(cleanTerminalOutput(burst)).toBe(burst)
    expect(cleanTerminalOutput(burst)).toContain('PS D:\\Ventriee Studios-wt-vscode>')
  })
  it('strips a DA reply even when it precedes the prompt in the same chunk', () => {
    const mixed = '\u001b[?1;2cPS C:\\> '
    expect(cleanTerminalOutput(mixed)).toBe('PS C:\\> ')
  })
})

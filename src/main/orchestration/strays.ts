import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)

export interface ProcessRow { pid: number; name: string; path: string; command: string }

/** Programs an agent leaves running: servers, watchers and their helpers. Editors and terminals are not here. */
const RUNTIMES = /^(node|bun|deno|python[\d.]*|ruby|php|java|dotnet)(\.exe)?$/i

/** One spelling for a path in a command line: Windows, Git Bash (/c/...) and file:// forms alike. */
const plain = (text: string) => {
  let out = text
  try { out = decodeURIComponent(text) } catch { /* a stray % is just text */ }
  return out.replace(/[\\/]+/g, '/').replace(/(^|[\s"'=:])\/([a-z])\//gi, '$1$2:/').toLowerCase()
}

/** The processes working out of `folder`: a runtime started on a file in it, or a program that lives in it. */
export function straysIn(rows: ProcessRow[], folder: string): ProcessRow[] {
  const root = `${plain(folder).replace(/\/$/, '')}/`
  return rows.filter((r) => r.pid !== process.pid && (plain(r.path).startsWith(root) || (RUNTIMES.test(r.name) && plain(r.command).includes(root))))
}

async function processes(): Promise<ProcessRow[]> {
  if (process.platform === 'win32') {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | Select-Object ProcessId,Name,ExecutablePath,CommandLine | ConvertTo-Json -Compress'],
    { windowsHide: true, timeout: 20_000, maxBuffer: 32 * 1024 * 1024 })
    return (JSON.parse(stdout) as Array<{ ProcessId: number; Name: string | null; ExecutablePath: string | null; CommandLine: string | null }>)
      .map((p) => ({ pid: p.ProcessId, name: p.Name ?? '', path: p.ExecutablePath ?? '', command: p.CommandLine ?? '' }))
  }
  const { stdout } = await run('ps', ['-axww', '-o', 'pid=,args='], { timeout: 20_000, maxBuffer: 32 * 1024 * 1024 })
  return stdout.split('\n').flatMap((line) => {
    const m = /^\s*(\d+)\s+(\S+)(.*)$/.exec(line)
    return m ? [{ pid: Number(m[1]), name: m[2]!.split('/').pop()!, path: m[2]!, command: m[2]! + m[3]! }] : []
  })
}

/**
 * Stop what an agent left running in its worktree, and return what was stopped. A server left on
 * keeps its port, and on Windows it also locks the folder so the worktree cannot be removed.
 * Only for folders the app owns: in the project folder these could be the owner's own programs.
 * shortcut: a server whose command line never names its folder (`node server.js`) is not seen; the workers are told to stop those. Read the working folder of each process if they still leak.
 */
export async function stopStrays(folder: string): Promise<string[]> {
  const found = straysIn(await processes().catch(() => []), folder)
  await Promise.all(found.map((p) => process.platform === 'win32'
    ? run('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }).catch(() => undefined) // gone with its parent
    : Promise.resolve().then(() => process.kill(p.pid, 'SIGKILL')).catch(() => undefined)))
  return found.map((p) => `${p.name} (${p.pid})`)
}

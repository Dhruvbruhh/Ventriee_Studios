import { execFile } from 'node:child_process'
import { readlinkSync } from 'node:fs'
import { promisify } from 'node:util'

const run = promisify(execFile)

export interface ProcessRow { pid: number; name: string; path: string; command: string; cwd?: string }

/** Programs an agent leaves running: servers, watchers and their helpers. Editors and terminals are not here. */
const RUNTIMES = /^(node|bun|deno|python[\d.]*|ruby|php|java|dotnet)(\.exe)?$/i

/** One spelling for a path in a command line: Windows, Git Bash (/c/...) and file:// forms alike. */
const plain = (text: string) => {
  let out = text
  try { out = decodeURIComponent(text) } catch { /* a stray % is just text */ }
  return out.replace(/[\\/]+/g, '/').replace(/(^|[\s"'=:])\/([a-z])\//gi, '$1$2:/').toLowerCase()
}

/** The processes working out of `folder`: a runtime started on a file in it or from it, or a program that lives in it. */
export function straysIn(rows: ProcessRow[], folder: string): ProcessRow[] {
  const root = `${plain(folder).replace(/\/$/, '')}/`
  return rows.filter((r) => r.pid !== process.pid && (plain(r.path).startsWith(root) || (RUNTIMES.test(r.name) && (plain(r.command).includes(root) || `${plain(r.cwd ?? '').replace(/\/$/, '')}/`.startsWith(root)))))
}

/**
 * Windows shows a process's working folder nowhere but in its own memory: PEB, then
 * ProcessParameters, then CurrentDirectory (64-bit offsets). A process that cannot be read gives ''.
 */
const WINDOWS_ROWS = `[Console]::OutputEncoding=[Text.Encoding]::UTF8
try { Add-Type @'
using System;using System.Runtime.InteropServices;
public static class Cwd{
[DllImport("ntdll")]static extern int NtQueryInformationProcess(IntPtr h,int c,IntPtr[] b,int l,out int r);
[DllImport("kernel32")]static extern IntPtr OpenProcess(int a,bool i,int p);
[DllImport("kernel32")]static extern bool CloseHandle(IntPtr h);
[DllImport("kernel32")]static extern bool ReadProcessMemory(IntPtr h,IntPtr a,byte[] b,IntPtr n,out IntPtr r);
static byte[] Read(IntPtr h,long a,int n){var b=new byte[n];IntPtr r;return ReadProcessMemory(h,(IntPtr)a,b,(IntPtr)n,out r)?b:null;}
public static string Of(int pid){var h=OpenProcess(0x1010,false,pid);if(h==IntPtr.Zero)return "";try{var i=new IntPtr[6];int r;
if(NtQueryInformationProcess(h,0,i,48,out r)!=0)return "";var p=Read(h,(long)i[1]+0x20,8);if(p==null)return "";
var u=Read(h,BitConverter.ToInt64(p,0)+0x38,16);if(u==null)return "";var s=Read(h,BitConverter.ToInt64(u,8),BitConverter.ToUInt16(u,0));
return s==null?"":System.Text.Encoding.Unicode.GetString(s);}catch{return "";}finally{CloseHandle(h);}}}
'@ } catch {}
Get-CimInstance Win32_Process | ForEach-Object { $c=''; if ($_.Name -match '^(node|bun|deno|python[\\d.]*|ruby|php|java|dotnet)(\\.exe)?$') { try { $c=[Cwd]::Of($_.ProcessId) } catch {} }
[pscustomobject]@{ ProcessId=$_.ProcessId; Name=$_.Name; ExecutablePath=$_.ExecutablePath; CommandLine=$_.CommandLine; Cwd=$c } } | ConvertTo-Json -Compress`

async function processes(timeout: number): Promise<ProcessRow[]> {
  if (process.platform === 'win32') {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(WINDOWS_ROWS, 'utf16le').toString('base64')],
    { windowsHide: true, timeout, maxBuffer: 32 * 1024 * 1024 })
    return (JSON.parse(stdout) as Array<{ ProcessId: number; Name: string | null; ExecutablePath: string | null; CommandLine: string | null; Cwd: string }>)
      .map((p) => ({ pid: p.ProcessId, name: p.Name ?? '', path: p.ExecutablePath ?? '', command: p.CommandLine ?? '', cwd: p.Cwd }))
  }
  const { stdout } = await run('ps', ['-axww', '-o', 'pid=,args='], { timeout, maxBuffer: 32 * 1024 * 1024 })
  return stdout.split('\n').flatMap((line) => {
    const m = /^\s*(\d+)\s+(\S+)(.*)$/.exec(line)
    return m ? [{ pid: Number(m[1]), name: m[2]!.split('/').pop()!, path: m[2]!, command: m[2]! + m[3]!, cwd: folderOf(m[1]!) }] : []
  })
}

/** Linux only: macOS has no /proc, so there the command line has to name the folder. */
const folderOf = (pid: string) => { try { return readlinkSync(`/proc/${pid}/cwd`) } catch { return '' } }

/**
 * Stop what an agent left running in its worktree, and return what was stopped. A server left on
 * keeps its port, and on Windows it also locks the folder so the worktree cannot be removed.
 * Only for folders the app owns: in the project folder these could be the owner's own programs.
 * shortcut: on macOS a server whose command line never names its folder (`node server.js`) is not seen; read it with lsof if they leak there.
 */
export async function stopStrays(folder: string, list = processes): Promise<string[]> {
  // A busy Windows machine can take over 20 seconds to list its processes; giving up there left the servers running.
  const found = straysIn(await list(20_000).catch(() => list(60_000)).catch(() => []), folder)
  await Promise.all(found.map((p) => process.platform === 'win32'
    ? run('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }).catch(() => undefined) // gone with its parent
    : Promise.resolve().then(() => process.kill(p.pid, 'SIGKILL')).catch(() => undefined)))
  return found.map((p) => `${p.name} (${p.pid})`)
}

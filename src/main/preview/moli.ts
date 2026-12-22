/**
 * Optional Moli (github.com/lexmount/moli): a lightweight Rust headless browser that
 * renders JavaScript pages to Markdown for agent research. Used only when the owner
 * installed it on PATH; everything falls back to plain fetch otherwise.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { execCapture } from '../core/exec'

const run = promisify(execFile)

export const MOLI_INSTALL = {
  windows: 'powershell -ExecutionPolicy ByPass -c "irm https://github.com/lexmount/moli/releases/latest/download/moli-installer.ps1 | iex"',
  unix: "curl --proto '=https' --tlsv1.2 -fsSL https://github.com/lexmount/moli/releases/latest/download/moli-installer.sh | sh",
  repo: 'https://github.com/lexmount/moli'
}

const MAX_CHARS = 200_000
let detected: Promise<string | null> | null = null
let bin = 'moli'

/** PATH first, then where the Windows installer puts it (it does not add itself to PATH). */
function candidates(): string[] {
  const local = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Moli', 'bin', 'moli.exe') : ''
  return ['moli', ...(local && existsSync(local) ? [local] : [])]
}

/** Moli's version line, or null when it is not on PATH. Checked once per app start unless `fresh`. */
export function moliVersion(fresh = false): Promise<string | null> {
  if (!detected || fresh) {
    detected = (async () => {
      for (const c of candidates()) {
        const r = await execCapture(c, ['--version'], undefined, 5000)
        if (r.ok) { bin = c; return r.out.split('\n')[0].trim() || 'moli' }
      }
      return null
    })()
  }
  return detected
}

/** Rendered page as Markdown, or null when Moli is missing or the page failed. Never throws. */
export async function moliFetch(url: string, timeoutMs = 20_000): Promise<string | null> {
  if (!/^https?:\/\//i.test(url)) return null
  if (!(await moliVersion())) return null
  try {
    // stdout only: Moli logs progress on stderr, which must not reach the prompt.
    const { stdout } = await run(bin, ['fetch', '--dump', 'markdown', '--wait', 'done', url], { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 })
    const text = stdout.trim()
    return text ? text.slice(0, MAX_CHARS) : null
  } catch {
    return null
  }
}

import { existsSync, lstatSync, promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix, relative } from 'node:path'
import type { HostAccount, HostId } from '../../shared/hosting'
import { findExecutable, spawnTool } from '../editor/lsp'

/** Runs one vendor CLI command. `out` can hold emails and project names: never log it. */
export type Runner = (args: string[], cwd: string, timeoutMs: number) => Promise<{ ok: boolean; out: string }>

/** The real runner. `npx` missing (or a spawn error) means not connected. */
const defaultRunner: Runner = (args, cwd, timeoutMs) => new Promise((resolve) => {
  const file = findExecutable('npx')
  if (!file) { resolve({ ok: false, out: '' }); return }
  let child: ReturnType<typeof spawnTool>
  try { child = spawnTool(file, args, cwd) } catch { resolve({ ok: false, out: '' }); return }
  child.stdin?.end()
  let out = ''
  let settled = false
  const finish = (result: { ok: boolean; out: string }) => { if (!settled) { settled = true; resolve(result) } }
  const timer = setTimeout(() => { child.kill(); finish({ ok: false, out }) }, timeoutMs)
  const relay = (chunk: Buffer) => { if (out.length < 200_000) out += chunk.toString() }
  child.stdout?.on('data', relay)
  child.stderr?.on('data', relay)
  child.on('error', () => { clearTimeout(timer); finish({ ok: false, out }) })
  child.on('close', (code) => { clearTimeout(timer); finish({ ok: code === 0, out }) })
})

/** One `npx --yes <pkg> ...` status probe per host. */
const HOST_CHECKS: Record<HostId, string[]> = {
  vercel: ['--yes', 'vercel@latest', 'whoami'],
  supabase: ['--yes', 'supabase@latest', 'projects', 'list'],
  convex: ['--yes', 'convex@latest', 'login', 'status']
}

/** Connected = the vendor CLI exits 0 when asked about the account. In parallel, 60 s each. */
export function hostStatus(run: Runner = defaultRunner): Promise<HostAccount[]> {
  return Promise.all((Object.keys(HOST_CHECKS) as HostId[]).map(async (id) => {
    const r = await run(HOST_CHECKS[id], tmpdir(), 60_000)
    return { id, connected: r.ok }
  }))
}

const PRIVATE_DIRS = ['node_modules', '.git', '.ventriee', '.vercel', '.next', 'dist', 'out', '__pycache__', '.venv', 'graphify-out']
const PRIVATE_EXT = /\.(pem|key|p12|pfx|sqlite|db)$/
const PRIVATE_NAME = /^(id_rsa|id_ed25519)/
const ENV_EXCEPTIONS = ['env.example', 'env.sample', 'env.template']

/** True when `rel` (with / or \ separators) is a private or generated file that must not be deployed. */
export function isPrivateFile(rel: string): boolean {
  const parts = rel.split(/[\\/]/)
  if (parts.some((p) => PRIVATE_DIRS.includes(p))) return true
  // Team notes (research, architecture, SEO blueprint, security review) live in docs/*.md, not on the site.
  if (parts[0] === 'docs' && /\.md$/i.test(parts.at(-1) ?? '')) return true
  const base = parts.at(-1) ?? ''
  const lower = base.toLowerCase()
  if (lower.startsWith('.env') && !ENV_EXCEPTIONS.some((e) => lower === `.${e}`)) return true
  if (PRIVATE_EXT.test(lower) || PRIVATE_NAME.test(lower)) return true
  if (lower === '.npmrc' || lower === '.netrc') return true
  if (/service-account.*\.json$/i.test(base)) return true
  return false
}

/** Copy `root` into a fresh temp dir, dropping private files and every symlink. */
export async function stageProject(root: string): Promise<string> {
  const stage = await fs.mkdtemp(join(tmpdir(), 'ventriee-stage-'))
  await fs.cp(root, stage, {
    recursive: true,
    filter: (src) => {
      let st
      try { st = lstatSync(src) } catch { return false }
      // The root itself is the anchor; its children are judged by their path relative to it.
      if (src === root) return true
      if (st.isSymbolicLink()) return false
      return !isPrivateFile(relative(root, src))
    }
  })
  await portableSite(stage)
  return stage
}

/**
 * Point a clean page link (`/rooms`) at the file behind it (`/rooms.html` or `/rooms/`), so the
 * site also works on a plain static server. Cloudflare and Netlify still serve both forms.
 * `has(path)` answers whether a site-relative file exists; `page` is this file's site path.
 */
export function portableLinks(html: string, page: string, has: (path: string) => boolean): string {
  return html.replace(/(\shref=)(["'])([^"'#?:]*)([^"']*)\2/gi, (all, attr: string, q: string, path: string, rest: string) => {
    if (!path || rest.startsWith(':') || path.endsWith('/') || path.startsWith('//') || /\.[a-z0-9]+$/i.test(path)) return all
    const target = posix.join(path.startsWith('/') ? '' : posix.dirname(page), path).replace(/^\/+/, '')
    const fixed = has(`${target}.html`) ? `${path}.html` : has(`${target}/index.html`) ? `${path}/` : path
    return `${attr}${q}${fixed}${rest}${q}`
  })
}

// shortcut: root links (/rooms) resolve against the project root, so a site built into dist/ keeps its links; rewrite per output folder if that comes up.
async function portableSite(root: string): Promise<void> {
  const has = (rel: string) => existsSync(join(root, rel))
  for (const rel of await fs.readdir(root, { recursive: true })) {
    if (!/\.html?$/i.test(rel)) continue
    const file = join(root, rel)
    const html = await fs.readFile(file, 'utf8').catch(() => null)
    if (html === null) continue
    const next = portableLinks(html, rel.split(/[\\/]/).join('/'), has)
    if (next !== html) await fs.writeFile(file, next)
  }
}

/** The first https://<host>.vercel.app URL in `out`, or null. */
export function previewUrl(out: string): string | null {
  const m = /https:\/\/[a-z0-9-]+\.vercel\.app/i.exec(out)
  return m ? m[0] : null
}

function deployError(out: string): string {
  if (/logged out|not authenticated|vercel login/i.test(out)) return 'Sign in to Vercel first: Settings, Hosting.'
  const lines = out.trim().split('\n').filter(Boolean)
  const tail = (lines[lines.length - 1] ?? '').slice(0, 300)
  if (tail) return 'Vercel could not deploy: ' + tail
  return 'Vercel could not deploy: the Vercel CLI (npx) is not available or returned no output. Install Node.js, restart the app and try again.'
}

/** Stage the project and deploy it to the owner's Vercel, returning the live URL. */
export async function deployPreview(project: { name: string; path: string }, run: Runner = defaultRunner): Promise<string> {
  const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'prototype'
  const stage = await stageProject(project.path)
  try {
    const r = await run(['--yes', 'vercel@latest', 'deploy', '--yes', '--project', slug, '--create-if-missing'], stage, 10 * 60_000)
    if (!r.ok) throw new Error(deployError(r.out))
    const url = previewUrl(r.out)
    if (!url) throw new Error(deployError(r.out))
    return url
  } finally {
    await fs.rm(stage, { recursive: true, force: true }).catch(() => {})
  }
}

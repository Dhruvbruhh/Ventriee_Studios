import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  dependencyLicenceFindings, fontLicenceFindings, licenceOf, type DependencyLicence, type FontFile
} from '../../shared/licenses'
import type { ComplianceFinding } from '../../shared/compliance'

/** Read huge dependency trees at most this many packages. */
const MAX_PACKAGES = 400
const FONT_FILE = /\.(?:woff2?|ttf|otf|eot)$/i
const LICENCE_FILE = /^(?:licen[sc]e|ofl|copying|notice)(?:\.[a-z]+)?$/i
const MAX_FONTS = 60

function readJson(path: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}

function licenceField(json: Record<string, unknown> | null): string {
  if (!json) return ''
  if (typeof json.license === 'string') return json.license
  // The old npm shape: an array of {type, url}.
  if (Array.isArray(json.licenses)) {
    return json.licenses.map((l) => (typeof l === 'string' ? l : String((l as { type?: unknown })?.type ?? ''))).join(' OR ')
  }
  return ''
}

/** Lockfile entries: `packages` (npm 7+) or `dependencies` (npm 6). */
function lockfileLicences(root: string): DependencyLicence[] {
  const json = readJson(join(root, 'package-lock.json'))
  if (!json) return []
  const out: DependencyLicence[] = []
  const packages = json.packages as Record<string, { version?: string; license?: string }> | undefined
  if (packages) {
    for (const [path, entry] of Object.entries(packages)) {
      const name = path.split('node_modules/').pop() ?? ''
      if (!name || !path) continue
      out.push({ name, version: entry?.version, licence: typeof entry?.license === 'string' ? entry.license : '', source: 'lockfile' })
    }
  }
  const deps = json.dependencies as Record<string, { version?: string }> | undefined
  if (!packages && deps) {
    for (const [name, entry] of Object.entries(deps)) out.push({ name, version: entry?.version, licence: '', source: 'lockfile' })
  }
  return out
}

/** Installed metadata wins: it is the copy that actually ships. */
function installedLicences(root: string): DependencyLicence[] {
  const dir = join(root, 'node_modules')
  if (!existsSync(dir)) return []
  const out: DependencyLicence[] = []
  const add = (name: string, packageDir: string) => {
    if (out.length >= MAX_PACKAGES) return
    const json = readJson(join(packageDir, 'package.json'))
    if (!json) return
    out.push({
      name: typeof json.name === 'string' ? json.name : name,
      version: typeof json.version === 'string' ? json.version : undefined,
      licence: licenceField(json),
      source: 'installed'
    })
  }
  let entries: string[]
  try {
    entries = readdirSync(dir).sort()
  } catch {
    return []
  }
  for (const entry of entries) {
    if (entry.startsWith('.')) continue
    if (entry.startsWith('@')) {
      let scoped: string[] = []
      try {
        scoped = readdirSync(join(dir, entry)).sort()
      } catch {
        continue
      }
      for (const name of scoped) add(`${entry}/${name}`, join(dir, entry, name))
    } else {
      add(entry, join(dir, entry))
    }
  }
  return out
}

function projectLicence(root: string): string {
  const declared = licenceField(readJson(join(root, 'package.json')))
  if (declared) return declared
  // The licence file is the owner's own declaration too. Only its SPDX tag or a
  // known licence name on a heading line is read; prose is never interpreted.
  for (const name of ['LICENSE', 'LICENCE', 'LICENSE.md', 'LICENCE.md', 'COPYING']) {
    let head = ''
    try {
      head = readFileSync(join(root, name), 'utf8').slice(0, 2000)
    } catch {
      continue
    }
    const tag = head.match(/SPDX-License-Identifier:\s*([^\n*]+)/i)
    if (tag) return tag[1].trim()
    for (const line of head.split(/\r?\n/).slice(0, 5)) {
      const title = line.trim().replace(/,?\s*version\s*[\d.]+/i, '').replace(/\b(?:public|licen[sc]e)\b/gi, '').trim()
      const found = licenceOf(title)
      if (title && found.cls !== 'unknown') return found.id
    }
  }
  return ''
}

/** Font files the project ships, with any licence file beside them or at the root. */
function bundledFonts(root: string): FontFile[] {
  const fonts: FontFile[] = []
  const hasRootLicence = (() => {
    try {
      return readdirSync(root).some((e) => LICENCE_FILE.test(e))
    } catch {
      return false
    }
  })()
  const walk = (dir: string, rel: string, depth: number) => {
    if (fonts.length >= MAX_FONTS || depth > 8) return
    let entries: string[]
    try {
      entries = readdirSync(dir).sort()
    } catch {
      return
    }
    const beside = entries.some((e) => LICENCE_FILE.test(e))
    for (const entry of entries) {
      if (entry.startsWith('.') || entry === 'node_modules') continue
      const abs = join(dir, entry)
      const relPath = rel ? `${rel}/${entry}` : entry
      if (FONT_FILE.test(entry)) {
        fonts.push({ path: relPath, licenceFile: beside || hasRootLicence ? entry : null })
      } else {
        // Only descend one level below a known asset folder; a font tree is not deep.
        if (!/\./.test(entry)) walk(abs, relPath, depth + 1)
      }
    }
  }
  walk(root, '', 0)
  return fonts
}

/** Disk half of the licence screen: reads metadata only, never writes. */
export function scanLicences(root: string): ComplianceFinding[] {
  const installed = installedLicences(root)
  // The lockfile fills gaps the installed tree cannot (a dev install with no node_modules).
  const seen = new Set(installed.map((d) => d.name))
  const fromLock = lockfileLicences(root).filter((d) => !seen.has(d.name))
  const deps = [...installed, ...fromLock]
  return [
    ...(deps.length ? dependencyLicenceFindings(deps, projectLicence(root)) : []),
    ...fontLicenceFindings(bundledFonts(root))
  ]
}

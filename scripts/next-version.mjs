#!/usr/bin/env node
// Next release version: the last tag (LATEST, e.g. "0.3.8") plus one patch, or package.json's
// version when that is higher (a manual bump such as 0.4.0 wins). Used by release.yml.
import { readFileSync } from 'node:fs'

export function nextVersion(pkg, latest) {
  const parse = (v) => (/^\d+\.\d+\.\d+$/.test(v ?? '') ? v.split('.').map(Number) : null)
  const base = parse(pkg)
  if (!base) throw new Error(`package.json version is not x.y.z: ${pkg}`)
  const last = parse(latest)
  if (!last) return base.join('.')
  const higher = base[0] - last[0] || base[1] - last[1] || base[2] - last[2]
  return (higher > 0 ? base : [last[0], last[1], last[2] + 1]).join('.')
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
  console.log(nextVersion(pkg, process.env.LATEST))
}

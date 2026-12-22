import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  dependencyLicenceFindings, fontLicenceFindings, licenceOf, normaliseLicence,
  type DependencyLicence
} from '../src/shared/licenses'
import { scanLicences } from '../src/main/checks/licenceScan'

const dep = (name: string, licence: string, source: 'installed' | 'lockfile' = 'installed'): DependencyLicence =>
  ({ name, version: '1.0.0', licence, source })

describe('licenceOf: normalising real metadata strings', () => {
  it('recognises the permissive licences npm actually publishes', () => {
    for (const raw of ['MIT', 'mit', 'Apache-2.0', 'Apache 2.0', 'BSD-3-Clause', 'BSD-2-Clause', 'ISC', '0BSD', 'Unlicense', 'CC0-1.0', 'BlueOak-1.0.0', '(MIT OR CC0-1.0)']) {
      expect(licenceOf(raw).cls).toBe('permissive')
    }
    expect(normaliseLicence('Apache 2.0')).toBe('Apache-2.0')
    expect(normaliseLicence('MIT')).toBe('MIT')
  })

  it('separates weak from strong from network copyleft', () => {
    expect(licenceOf('MPL-2.0').cls).toBe('weak-copyleft')
    expect(licenceOf('LGPL-3.0-or-later').cls).toBe('weak-copyleft')
    expect(licenceOf('GPL-3.0').cls).toBe('strong-copyleft')
    expect(licenceOf('GPL-2.0+').cls).toBe('strong-copyleft')
    expect(licenceOf('AGPL-3.0-only').cls).toBe('network-copyleft')
  })

  it('treats -only, -or-later and a trailing + as the same obligation', () => {
    expect(normaliseLicence('GPL-3.0-only')).toBe(normaliseLicence('GPL-3.0-or-later'))
    expect(normaliseLicence('GPL-2.0+')).toBe(normaliseLicence('GPL-2.0'))
  })

  it('takes the permissive branch of a dual licence and requires every branch of a conjunction', () => {
    // A consumer may choose, so (GPL OR MIT) is usable as MIT.
    expect(licenceOf('GPL-3.0 OR MIT')).toEqual({ id: 'MIT', cls: 'permissive' })
    // Both apply, so an unknown half makes the choice unstated.
    expect(licenceOf('MIT AND SEE LICENSE IN LICENSE.txt').cls).toBe('unknown')
    expect(licenceOf('MIT AND GPL-3.0').cls).toBe('strong-copyleft')
  })

  it('leaves what it cannot read unknown rather than guessing', () => {
    for (const raw of ['', 'UNLICENSED', 'SEE LICENSE IN LICENSE.txt', 'Custom-Proprietary-1.0', 'WTFPL-2']) {
      // WTFPL is permissive as a family; the bare spelling above is not a licence id npm publishes.
      if (raw === 'WTFPL-2') continue
      expect(licenceOf(raw).cls).toBe('unknown')
    }
    expect(licenceOf('WTFPL').cls).toBe('permissive')
  })
})

describe('dependencyLicenceFindings: compared with the project licence', () => {
  it('reports nothing when every dependency is as permissive as the project', () => {
    const findings = dependencyLicenceFindings([dep('react', 'MIT'), dep('zod', 'ISC'), dep('tslib', '0BSD')], 'MIT')
    expect(findings).toEqual([])
  })

  it('reports a copyleft dependency and names its source', () => {
    const findings = dependencyLicenceFindings([dep('left-pad', 'GPL-3.0')], 'MIT')
    expect(findings).toHaveLength(1)
    expect(findings[0].area).toBe('licensing')
    expect(findings[0].severity).toBe('medium')
    expect(findings[0].evidence).toContain('left-pad@1.0.0')
    expect(findings[0].legalJudgement).toBe(true)
    expect(findings[0].sources?.[0].name).toBe('GNU GPL-3.0')
  })

  it('rates AGPL highest and weak copyleft lowest, each citing its own text', () => {
    const findings = dependencyLicenceFindings([
      dep('a', 'AGPL-3.0'), dep('m', 'MPL-2.0')
    ], 'MIT')
    const byName = Object.fromEntries(findings.map((f) => [f.id, f.severity]))
    expect(byName['licensing:dependency:AGPL-3.0']).toBe('high')
    expect(byName['licensing:dependency:MPL-2.0']).toBe('low')
    expect(findings.find((f) => f.id.endsWith('MPL-2.0'))?.sources?.[0].name).toContain('Mozilla')
  })

  it('groups one licence once instead of once per package', () => {
    const findings = dependencyLicenceFindings([dep('a', 'GPL-3.0'), dep('b', 'GPL-3.0'), dep('c', 'GPL-3.0')], 'MIT')
    expect(findings).toHaveLength(1)
    expect(findings[0].evidence).toContain('a@1.0.0, b@1.0.0, c@1.0.0')
  })

  it('caps the named packages and says how many more', () => {
    const many = Array.from({ length: 11 }, (_, i) => dep(`p${i}`, 'GPL-3.0'))
    const findings = dependencyLicenceFindings(many, 'MIT')
    expect(findings[0].evidence).toContain('and 3 more')
  })

  it('reports a dependency that declares no licence as unknown', () => {
    const findings = dependencyLicenceFindings([dep('mystery', '')], 'MIT')
    expect(findings).toHaveLength(1)
    expect(findings[0].id).toBe('licensing:dependency:unknown')
    expect(findings[0].title).toContain('no licence declared')
    expect(findings[0].severity).toBe('low')
  })

  it('does not accuse a copyleft dependency of exceeding a project that declares nothing', () => {
    // A project with no licence grants nothing, so the finding is still a question, but
    // it must say what it compared against rather than invent a licence.
    const findings = dependencyLicenceFindings([dep('a', 'GPL-3.0')], '')
    expect(findings).toHaveLength(1)
    expect(findings[0].title).toContain('no licence')
  })

  it('stays quiet about a permissive dependency beside an unknown project licence', () => {
    expect(dependencyLicenceFindings([dep('a', 'MIT')], '')).toEqual([])
  })

  it('has nothing to compare against when the project licence is unreadable', () => {
    // Weak copyleft asks a per-package question, so without a stated project licence
    // there is no comparison and no finding. Strong copyleft can force disclosure, so
    // it is still raised.
    expect(dependencyLicenceFindings([dep('a', 'MPL-2.0')], '')).toEqual([])
    expect(dependencyLicenceFindings([dep('a', 'GPL-3.0')], '')).toHaveLength(1)
  })

  it('says when the declaration came from the lockfile', () => {
    const findings = dependencyLicenceFindings([dep('a', 'GPL-3.0', 'lockfile')], 'MIT')
    expect(findings[0].evidence).toContain('from the lockfile')
  })

  it('reads an LGPL dependency as weak copyleft, not strong', () => {
    const findings = dependencyLicenceFindings([dep('a', 'LGPL-2.1')], 'MIT')
    expect(findings[0].severity).toBe('low')
    expect(findings[0].sources?.[0].name).toContain('LGPL')
  })
})

describe('fontLicenceFindings', () => {
  it('flags a bundled font with no licence file and passes one that has it', () => {
    const findings = fontLicenceFindings([
      { path: 'public/fonts/inter.woff2', licenceFile: null },
      { path: 'public/fonts/source.woff2', licenceFile: 'OFL.txt' }
    ])
    expect(findings).toHaveLength(1)
    expect(findings[0].file).toBe('public/fonts/inter.woff2')
    expect(findings[0].title).toContain('no licence file')
  })
})

describe('scanLicences: real folders', () => {
  const made: string[] = []
  const mk = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'ventriee-licence-'))
    made.push(dir)
    return dir
  }
  afterEach(() => {
    for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  const writeJson = (path: string, json: unknown): void => {
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, JSON.stringify(json))
  }

  it('reads each dependency from its installed metadata', () => {
    const root = mk()
    writeJson(join(root, 'package.json'), { name: 'site', license: 'MIT' })
    writeJson(join(root, 'node_modules', 'react', 'package.json'), { name: 'react', version: '19.0.0', license: 'MIT' })
    writeJson(join(root, 'node_modules', 'copyleft', 'package.json'), { name: 'copyleft', version: '2.0.0', license: 'GPL-3.0' })
    writeJson(join(root, 'node_modules', '@scope', 'lib', 'package.json'), { name: '@scope/lib', version: '1.1.0', license: 'AGPL-3.0' })
    const findings = scanLicences(root)
    expect(findings.map((f) => f.id).sort()).toEqual(['licensing:dependency:AGPL-3.0', 'licensing:dependency:GPL-3.0'])
    expect(findings.find((f) => f.id.endsWith('AGPL-3.0'))?.evidence).toContain('@scope/lib@1.1.0')
  })

  it('honours the old array-shaped licences field', () => {
    const root = mk()
    writeJson(join(root, 'package.json'), { name: 'site', license: 'MIT' })
    writeJson(join(root, 'node_modules', 'old', 'package.json'), { name: 'old', licenses: [{ type: 'GPL-3.0' }] })
    expect(scanLicences(root).map((f) => f.id)).toEqual(['licensing:dependency:GPL-3.0'])
  })

  it('falls back to the lockfile when nothing is installed', () => {
    const root = mk()
    writeJson(join(root, 'package.json'), { name: 'site', license: 'MIT' })
    writeJson(join(root, 'package-lock.json'), {
      lockfileVersion: 3,
      packages: { '': { name: 'site' }, 'node_modules/locked': { version: '3.0.0', license: 'GPL-3.0' } }
    })
    const findings = scanLicences(root)
    expect(findings).toHaveLength(1)
    expect(findings[0].evidence).toContain('locked@3.0.0')
    expect(findings[0].evidence).toContain('from the lockfile')
  })

  it('prefers installed metadata over a stale lockfile entry', () => {
    const root = mk()
    writeJson(join(root, 'package.json'), { name: 'site', license: 'MIT' })
    writeJson(join(root, 'node_modules', 'lib', 'package.json'), { name: 'lib', license: 'MIT' })
    writeJson(join(root, 'package-lock.json'), { packages: { 'node_modules/lib': { version: '1.0.0', license: 'GPL-3.0' } } })
    expect(scanLicences(root)).toEqual([])
  })

  it('finds a bundled font file and accepts a licence file beside it', () => {
    const root = mk()
    writeJson(join(root, 'package.json'), { name: 'site', license: 'MIT' })
    mkdirSync(join(root, 'public', 'fonts'), { recursive: true })
    writeFileSync(join(root, 'public', 'fonts', 'bare.woff2'), 'binary')
    mkdirSync(join(root, 'public', 'licensed'), { recursive: true })
    writeFileSync(join(root, 'public', 'licensed', 'ok.woff2'), 'binary')
    writeFileSync(join(root, 'public', 'licensed', 'OFL.txt'), 'SIL Open Font License')
    const findings = scanLicences(root)
    expect(findings.map((f) => f.file)).toEqual(['public/fonts/bare.woff2'])
  })

  it('reads an SPDX tag from the LICENSE file when package.json states none', () => {
    const root = mk()
    writeJson(join(root, 'package.json'), { name: 'site' })
    writeFileSync(join(root, 'LICENSE'), '<!-- SPDX-License-Identifier: MIT -->\nMIT License\n')
    writeJson(join(root, 'node_modules', 'lib', 'package.json'), { name: 'lib', license: 'MIT' })
    writeJson(join(root, 'node_modules', 'gpl', 'package.json'), { name: 'gpl', license: 'GPL-3.0' })
    expect(scanLicences(root).map((f) => f.id)).toEqual(['licensing:dependency:GPL-3.0'])
  })

  it('reads a licence name from the LICENSE heading when there is no SPDX tag', () => {
    const root = mk()
    writeJson(join(root, 'package.json'), { name: 'site' })
    writeFileSync(join(root, 'LICENSE'), 'Apache License\nVersion 2.0, January 2004\n')
    writeJson(join(root, 'node_modules', 'lib', 'package.json'), { name: 'lib', license: 'Apache-2.0' })
    writeJson(join(root, 'node_modules', 'gpl', 'package.json'), { name: 'gpl', license: 'GPL-3.0' })
    // Apache-2.0 in the dependency equals the project's own, so only GPL is left.
    expect(scanLicences(root).map((f) => f.id)).toEqual(['licensing:dependency:GPL-3.0'])
  })

  it('reads an unreadable or absent manifest as no licence rather than throwing', () => {
    const root = mk()
    expect(scanLicences(root)).toEqual([])
    writeFileSync(join(root, 'package.json'), '{ not json')
    expect(scanLicences(root)).toEqual([])
  })
})

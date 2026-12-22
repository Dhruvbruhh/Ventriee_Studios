import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { scanComplianceProject } from '../src/main/checks/complianceScan'

const root = mkdtempSync(join(tmpdir(), 'ventriee-compliance-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** A tiny site with every check's trigger, so the file walk is exercised end to end. */
const SITE = {
  'package.json': JSON.stringify({ name: 'site', license: 'AGPL-3.0-only', dependencies: {} }),
  'src/index.html': [
    '<html><body>',
    '<h1>Guaranteed results</h1>',
    '<img src="https://cdn.example.com/hero.jpg">',
    '<form><input type="email" name="email"></form>',
    '</body></html>'
  ].join('\n'),
  'src/app.ts': "document.body.dataset.ready = 'yes'"
}

describe('scanComplianceProject', () => {
  it('reads a real folder and reports every area it checks', () => {
    for (const [path, text] of Object.entries(SITE)) {
      mkdirSync(join(root, path, '..'), { recursive: true })
      writeFileSync(join(root, path), text)
    }
    const report = scanComplianceProject(root)
    expect(report.root).toBe(root)
    expect(report.files).toBe(3)
    expect(report.truncated).toBe(false)
    const areas = new Set(report.findings.map((f) => f.area))
    expect(areas.has('licensing')).toBe(true)
    expect(areas.has('assets')).toBe(true)
    expect(areas.has('privacy')).toBe(true)
    expect(areas.has('claims')).toBe(true)
    expect(report.summary.total).toBe(report.findings.length)
  })

  it('writes nothing into the folder it screens', () => {
    const listing = () => readdirSync(root).sort().join('|')
    const before = listing()
    scanComplianceProject(root)
    expect(listing()).toBe(before)
  })

  it('screens a clean folder without inventing findings', () => {
    const clean = mkdtempSync(join(tmpdir(), 'ventriee-compliance-clean-'))
    try {
      writeFileSync(join(clean, 'package.json'), JSON.stringify({ name: 'clean', license: 'MIT' }))
      writeFileSync(join(clean, 'LICENSE'), 'MIT License\n')
      writeFileSync(join(clean, 'index.html'), '<html><body><h1>A calm place to stay</h1><img src="/img/hero.jpg" alt="The old town at dusk"></body></html>')
      expect(scanComplianceProject(clean).findings).toEqual([])
    } finally {
      rmSync(clean, { recursive: true, force: true })
    }
  })
})

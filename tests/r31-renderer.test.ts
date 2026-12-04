import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bySeverity, summarize } from '../src/shared/security'

/**
 * R31 area 4: the review panels, composer and question panels each had their own copy of
 * one small piece of logic. These check the shared copies, and that no panel grew a
 * second copy back.
 */

const read = (path: string) => readFileSync(path, 'utf8')
const shell = read('src/renderer/src/shell.tsx')
const compliance = read('src/renderer/src/panels/CompliancePanel.tsx')
const security = read('src/renderer/src/panels/SecurityPanel.tsx')

describe('bySeverity', () => {
  it('puts the worst finding first and leaves the input alone', () => {
    const input = [{ severity: 'low' as const }, { severity: 'critical' as const }, { severity: 'medium' as const }]
    expect(bySeverity(input).map((f) => f.severity)).toEqual(['critical', 'medium', 'low'])
    expect(input.map((f) => f.severity)).toEqual(['low', 'critical', 'medium'])
  })

  it('agrees with the summary it is shown beside', () => {
    const findings = [{ severity: 'high' as const }, { severity: 'high' as const }, { severity: 'low' as const }]
    const summary = summarize(findings)
    expect(bySeverity(findings).map((f) => f.severity)).toEqual(['high', 'high', 'low'])
    expect(summary).toMatchObject({ high: 2, low: 1, total: 3 })
  })
})

describe('R31 area 4 shared markup', () => {
  it('keeps the finding card and the severity chip in one place', () => {
    expect(shell).toContain('export function FindingCard')
    for (const panel of [compliance, security]) {
      expect(panel).toContain('<FindingCard')
      expect(panel).not.toContain('security-finding-head')
    }
  })

  it('has no panel sorting findings itself', () => {
    for (const panel of [compliance, security]) {
      expect(panel).toContain('bySeverity(')
      expect(panel).not.toContain('SEVERITY_ORDER')
    }
  })

  it('grows every composer through the one helper', () => {
    expect(shell).toContain('export function useAutoGrow')
    for (const file of ['CommandBar', 'SimpleMode']) {
      const source = read(`src/renderer/src/components/${file}.tsx`)
      expect(source).toContain('useAutoGrow(ref, draft,')
      expect(source).not.toContain("el.style.height = 'auto'")
    }
    // The planner composer is KokonutUI's AIAutocomplete, which sizes itself to its text; capped like the others.
    const workspace = read('src/renderer/src/components/Workspace.tsx')
    expect(workspace).toContain('<AIAutocomplete')
    expect(workspace).toContain('max-h-[190px]')
  })

  it('asks clarify and autopilot questions with one form', () => {
    const form = read('src/renderer/src/components/Clarify.tsx')
    const autopilot = read('src/renderer/src/components/AutopilotStatus.tsx')
    expect(form).toContain('export function QuestionsForm')
    expect(autopilot).toContain('<QuestionsForm')
    expect(autopilot).not.toContain('setAnswers')
  })
})

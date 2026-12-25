import { expect, it } from 'vitest'
import { cutBrief } from '../src/main/orchestration/orchestrator'

it('marks a long brief as cut and names the file with the whole text', () => {
  expect(cutBrief('short', null)).toBe('short')
  const long = 'x'.repeat(12_142)
  const out = cutBrief(long, 'D:/p/.ventriee/owner-brief.md')
  expect(out).toContain('12142 characters in all')
  expect(out).toContain('D:/p/.ventriee/owner-brief.md')
  expect(out.length).toBeLessThan(6200)
})

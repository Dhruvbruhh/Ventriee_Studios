import { describe, expect, it } from 'vitest'
import { onlyChecks, outcomeReport, ownerNeeds } from '../src/main/orchestration/outcome'

const t = (title: string, status = 'done') => ({ title, status })

describe('outcome report (W49)', () => {
  it('reports a clean run with what was built and where to see it', () => {
    const text = outcomeReport({
      ended: 'done',
      failed: [],
      done: [t('Login page'), t('Dashboard')],
      skipped: [],
      where: 'open http://localhost:4173'
    })
    expect(text).toContain('Run complete. Every task passed its evidence check.')
    expect(text).toContain('What was built (2): Login page; Dashboard')
    expect(text).toContain('See it: open http://localhost:4173')
    expect(text).not.toContain('Skipped')
  })

  it('names risky work whose review never ran, and only that', () => {
    const text = outcomeReport({
      ended: 'done', failed: [], skipped: [], where: '',
      done: [{ ...t('Security'), verify: true, review: 'Evidence pass only — independent review did not run (x). 1 file(s) changed' }, { ...t('Fees'), verify: true, review: 'Reviewer Vera: pass' }, { ...t('Copy'), review: 'Evidence pass only — independent review did not run (y).' }]
    })
    expect(text).toContain('Not reviewed by a second model, because the review could not run: Security.')
  })

  it('tells the owner what only they can supply, once each', () => {
    const needs = ownerNeeds('OWNER MUST: <what to get>\n- **OWNER MUST:** Add the mailbox password to .env\nOWNER MUST: Add the mailbox password to .env\nThe OWNER MUST: not be matched here')
    expect(needs).toEqual(['Add the mailbox password to .env'])
    expect(outcomeReport({ ended: 'done', failed: [], done: [t('Form')], skipped: [], where: '', needs })).toContain('Needs you before it fully works:\n- Add the mailbox')
  })

  it('knows a task that checks from one that must change something', () => {
    const task = (title: string, description = '') => onlyChecks({ title, description })
    expect(task('Verify the finished site end to end and fix failures')).toBe(true)
    expect(task('Booking form security', 'Review the built site without changing files.')).toBe(true)
    expect(task('Build the reviews page', 'Show guest reviews and check the dates')).toBe(false)
    expect(task('Checkout page')).toBe(false)
  })

  it('lists failures first with their titles', () => {
    const text = outcomeReport({
      ended: 'done',
      failed: [t('Payments', 'failed'), t('Refunds', 'rework')],
      done: [t('Login page')],
      skipped: [],
      where: 'the result is in the project folder'
    })
    expect(text).toContain('Run finished with 2 unfinished tasks: Payments; Refunds')
    expect(text).toContain('What was built (1): Login page')
    expect(text).toContain('See it: the result is in the project folder')
  })

  it('caps the built list and counts the rest', () => {
    const done = Array.from({ length: 9 }, (_, i) => t(`Task ${i + 1}`))
    const text = outcomeReport({ ended: 'done', failed: [], done, skipped: [], where: '' })
    expect(text).toContain('What was built (9): Task 1; Task 2; Task 3; Task 4; Task 5; Task 6; +3 more')
    // No preview: no "See it" line at all.
    expect(text).not.toContain('See it')
  })

  it('keeps the paused wording and surfaces skipped items', () => {
    const text = outcomeReport({ ended: 'paused', failed: [], done: [t('Setup')], skipped: ['OAuth (no credentials)'], where: '' })
    expect(text).toContain('Run paused: every remaining task belongs to a paused worker.')
    expect(text).toContain('Skipped: OAuth (no credentials)')
  })

  it('does not call a stopped run complete (regression: owner-presses-stop)', () => {
    const text = outcomeReport({ ended: 'stopped', failed: [], done: [t('Setup')], skipped: [], where: '' })
    expect(text).toContain('Run stopped before every task was done.')
    expect(text).not.toContain('Run complete')
  })

  it('appends the forecast-versus-actual cost line so the estimate is checkable (R11)', () => {
    const text = outcomeReport({
      ended: 'done',
      failed: [],
      done: [t('Setup')],
      skipped: [],
      where: '',
      forecast: 'Cost: forecast ~$0.40, actual $0.53.'
    })
    expect(text).toContain('Cost: forecast ~$0.40, actual $0.53.')
  })

  it('omits the cost line when the run has no forecast', () => {
    const text = outcomeReport({ ended: 'done', failed: [], done: [t('Setup')], skipped: [], where: '', forecast: null })
    expect(text).not.toContain('Cost:')
  })

  it('appends what the post-delivery check-and-repair pass found (R18)', () => {
    const text = outcomeReport({
      ended: 'done', failed: [], done: [t('Setup')], skipped: [], where: '',
      repair: 'Self-repair: npm run test was fixed in 1 round, and the project\'s checks now pass.'
    })
    expect(text).toContain('was fixed in 1 round')
  })

  it('omits the repair line when the pass did not run', () => {
    const text = outcomeReport({ ended: 'done', failed: [], done: [t('Setup')], skipped: [], where: '', repair: null })
    expect(text).not.toContain('Self-repair')
  })

  it('appends the background checks so they report in the chat (R21)', () => {
    const text = outcomeReport({
      ended: 'done', failed: [], done: [t('Setup')], skipped: [], where: '',
      checks: 'Background checks (read-only, not a release gate):\n- Security: 0 finding(s) (0 critical, 0 high) across 4 files.'
    })
    expect(text).toContain('Background checks (read-only, not a release gate):')
    expect(text).toContain('Security: 0 finding(s)')
  })

  it('omits the background block when no check ran', () => {
    const text = outcomeReport({ ended: 'done', failed: [], done: [t('Setup')], skipped: [], where: '', checks: null })
    expect(text).not.toContain('Background checks')
  })
})

import { describe, expect, it } from 'vitest'
import { checklistBlock } from '../src/shared/checklists'

describe('checklists for the agent that builds', () => {
  it('sends the ones a task calls for', () => {
    expect(checklistBlock('Build the sign-in page. Email and password.')).toContain('- Login:')
    expect(checklistBlock('Contact form. Validates and sends through /api/contact')).toContain('- Forms and server routes:')
    expect(checklistBlock('Build the home page for the gym')).toContain('- Public pages:')
  })
  it('sends nothing for other work, or for what the owner ruled out', () => {
    expect(checklistBlock('Rename the photos by date')).toBe('')
    expect(checklistBlock('Sort the price list. There is no login and no newsletter.')).toBe('')
  })
})

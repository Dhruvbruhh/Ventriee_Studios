import { describe, expect, it } from 'vitest'
import { parseIntent, guessIntent, protocolFor, classifyIntent } from '../src/main/orchestration/intent'

describe('chat intent (W46)', () => {
  it('parses the one-word model reply', () => {
    expect(parseIntent('prototype')).toBe('prototype')
    expect(parseIntent('Fix')).toBe('fix')
    expect(parseIntent('  question  ')).toBe('question')
    expect(parseIntent('feature')).toBe('feature')
    // Anything unparseable is treated as a feature ask, the safest default.
    expect(parseIntent('sorry, I did not understand')).toBe('feature')
  })

  it('guesses locally when the model is unreachable', () => {
    expect(guessIntent('How does auth work?')).toBe('question')
    expect(guessIntent('The save button crashes when the file is empty')).toBe('fix')
    expect(guessIntent('Build me an MVP for a hotel management tool')).toBe('prototype')
    expect(guessIntent('Reply with exactly the word pong')).toBe('question')
    expect(guessIntent('thanks, looks good')).toBe('question')
    expect(guessIntent('go')).toBe('feature')
    expect(guessIntent('Add a dark mode toggle to settings')).toBe('feature')
    // A question that merely mentions "build" is still a question (regression:
    // the prototype pattern used to match the bare word and swallow it).
    expect(guessIntent('Why is the build slow?')).toBe('question')
  })

  it('hears an order in rough, misspelled and Hinglish messages', () => {
    for (const said of [
      'can you make website for my shop?', 'can u mak a websit for my shop', 'website for my gym', 'i need app for my school attendance',
      'pls create simple online store where people order cakes', 'I want a website that is not broken like my old one',
      'I want an app to report broken street lights', 'mera gym ka website banao', 'mujhe apne dukaan ke liye website chahiye',
      'kya tum meri shop ka app bana sakte ho?', 'ek website bana do', 'मेरे जिम की वेबसाइट बना दो'
    ]) expect(guessIntent(said), said).toBe('prototype')
  })

  it('still answers questions and repairs what exists', () => {
    for (const asked of ['what is the best web stack for a shop site?', 'website kaise banate hai?', 'how much does a website for my shop cost?', 'Does the app work offline?', 'is my website online?']) expect(guessIntent(asked), asked).toBe('question')
    for (const broken of ['make the app not crash on save', 'my website is broken', 'I need my website fixed', 'website nahi chal raha', 'Fix the website for my gym']) expect(guessIntent(broken), broken).toBe('fix')
  })

  it('leaves the questions to the buttons when autopilot builds by itself', () => {
    expect(protocolFor('prototype', true)).toMatch(/Ask no questions/)
    expect(protocolFor('question', true)).toBe(protocolFor('question'))
  })

  it('asks the model first and uses its word', async () => {
    const seen: Array<{ system: string; prompt: string }> = []
    const intent = await classifyIntent(async (input) => {
      seen.push(input)
      return 'fix'
    }, 'it crashed')
    expect(intent).toBe('fix')
    expect(seen[0].prompt).toBe('it crashed')
    expect(seen[0].system).toMatch(/Classify/)
  })

  it('falls back to the heuristic when the model call fails', async () => {
    expect(await classifyIntent(async () => { throw new Error('engine down') }, 'Why is the build slow?')).toBe('question')
  })

  it('gives each intent a usable protocol', () => {
    expect(protocolFor('prototype')).toMatch(/Here's what I'll do/)
    expect(protocolFor('prototype')).toMatch(/3-5 focused questions/)
    expect(protocolFor('feature')).toMatch(/Out of scope/)
    expect(protocolFor('fix')).toMatch(/reproduce/i)
    // Questions get answers, not interrogation.
    expect(protocolFor('question')).toMatch(/answer/i)
    expect(protocolFor('question')).not.toMatch(/3-5/)
  })
})

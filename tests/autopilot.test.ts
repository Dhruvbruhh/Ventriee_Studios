import { describe, expect, it } from 'vitest'
import { autopilotAction, autopilotLine, runAutopilot, type AutopilotDeps, type AutopilotStage } from '../src/main/orchestration/autopilot'
import { guessIntent } from '../src/main/orchestration/intent'

type Prompt = { id: string; enhanced?: boolean; assigned?: boolean }

/** Records the order of every injected call, so the sequencing itself is what gets checked. */
function deps(over: Partial<AutopilotDeps<Prompt>> = {}) {
  const calls: string[] = []
  const base: AutopilotDeps<Prompt> = {
    clarify: async () => {
      calls.push('clarify')
      return []
    },
    createPrompt: async (brief) => {
      calls.push(`create:${brief}`)
      return { id: 'p1' }
    },
    enhance: async (p) => {
      calls.push('enhance')
      return { ...p, enhanced: true }
    },
    assign: async (p) => {
      calls.push('assign')
      return { ...p, assigned: true }
    },
    report: (stage: AutopilotStage) => calls.push(`report:${stage}`),
    ...over
  }
  return { calls, deps: base }
}

describe('runAutopilot order', () => {
  it('runs clarify, prompt, enhance, assign and reports each stage once', async () => {
    const { calls, deps: d } = deps()
    const result = await runAutopilot(d, { brief: 'a gym site' })
    expect(result).toMatchObject({ reason: 'done', stages: ['clarify', 'prompt', 'enhance', 'assign'] })
    expect(calls).toEqual([
      'clarify',
      'report:clarify',
      'create:a gym site',
      'report:prompt',
      'enhance',
      'report:enhance',
      'assign',
      'report:assign'
    ])
  })

  it('returns the value the last stage produced, carrying earlier work forward', async () => {
    const { deps: d } = deps()
    const result = await runAutopilot(d, { brief: 'x' })
    expect(result.reason === 'done' && result.value).toEqual({ id: 'p1', enhanced: true, assigned: true })
  })
})

describe('runAutopilot stops', () => {
  it('stops at clarify when the brief needs answers, and builds nothing', async () => {
    const { calls, deps: d } = deps({ clarify: async () => [{ question: 'Which city?', answer: 'Leeds' }] })
    const result = await runAutopilot(d, { brief: 'a hotel site' })
    expect(result).toMatchObject({ reason: 'questions', stages: ['clarify'], brief: 'a hotel site' })
    expect(result.reason === 'questions' && result.questions).toHaveLength(1)
    expect(calls).not.toContain('report:prompt')
    expect(calls.some((c) => c.startsWith('create:'))).toBe(false)
  })

  it('keeps the brief with the questions so answering resumes against the same text', async () => {
    const brief = 'a bakery site with online orders'
    const { deps: d } = deps({ clarify: async () => [{ question: 'Deliveries?', answer: 'No' }] })
    const result = await runAutopilot(d, { brief })
    expect(result.reason === 'questions' && result.brief).toBe(brief)
  })

  it('stopped stage errors carry the stage that failed and the stages that already ran', async () => {
    const { calls, deps: d } = deps({
      enhance: async () => {
        throw new Error('model refused')
      }
    })
    const result = await runAutopilot(d, { brief: 'x' })
    expect(result).toEqual({ reason: 'error', stages: ['clarify', 'prompt'], stoppedAt: 'enhance', error: 'model refused' })
    expect(calls).not.toContain('assign')
  })

  it('never throws: a non-Error rejection becomes text', async () => {
    const { deps: d } = deps({
      createPrompt: async () => Promise.reject('nope')
    })
    await expect(runAutopilot(d, { brief: 'x' })).resolves.toMatchObject({ reason: 'error', stoppedAt: 'prompt', error: 'nope' })
  })

  it('stops before prompt when clarify itself fails', async () => {
    const { calls, deps: d } = deps({
      clarify: async () => {
        throw new Error('offline')
      }
    })
    const result = await runAutopilot(d, { brief: 'x' })
    expect(result).toMatchObject({ reason: 'error', stages: [], stoppedAt: 'clarify', error: 'offline' })
    expect(calls).toEqual([])
  })
})

describe('runAutopilot with an existing prompt', () => {
  it('enhances the prompt the owner already made instead of creating a second one', async () => {
    const { calls, deps: d } = deps()
    const result = await runAutopilot(d, { brief: 'a gym site', prompt: { id: 'handmade' } })
    expect(calls).toEqual(['clarify', 'report:clarify', 'enhance', 'report:enhance', 'assign', 'report:assign'])
    expect(result).toMatchObject({ reason: 'done', stages: ['clarify', 'prompt', 'enhance', 'assign'] })
    expect(result.reason === 'done' && result.value.id).toBe('handmade')
  })
})

describe('autopilotAction', () => {
  it('never plans for a question', () => {
    expect(autopilotAction('question')).toBe('skip')
  })

  it('plans a repair for a fix report, so an existing product is not rebuilt', () => {
    expect(autopilotAction('fix')).toBe('fix')
  })

  it('plans a build for new work and for a feature change', () => {
    expect(autopilotAction('prototype')).toBe('build')
    expect(autopilotAction('feature')).toBe('build')
  })

  it('agrees with the local classifier on plain wording', () => {
    expect(autopilotAction(guessIntent('What is the best stack for a hotel site?'))).toBe('skip')
    expect(autopilotAction(guessIntent('Build me a hotel site'))).toBe('build')
    expect(autopilotAction(guessIntent('The nav is broken on mobile'))).toBe('fix')
  })
})

describe('autopilotLine', () => {
  it('says the run is ready when it finished', () => {
    expect(autopilotLine({ reason: 'done', stages: [], value: null })).toContain('Starting the build')
  })

  it('counts the questions, singular and plural, and stops claiming a build starts', () => {
    expect(autopilotLine({ reason: 'questions', stages: [], questions: [{ question: 'a', answer: 'b' }], brief: '' })).toContain('1 question before building')
    expect(
      autopilotLine({
        reason: 'questions',
        stages: [],
        questions: [
          { question: 'a', answer: 'b' },
          { question: 'c', answer: 'd' }
        ],
        brief: ''
      })
    ).toContain('2 questions before building')
  })

  it('names the stage and the reason on a stop', () => {
    expect(autopilotLine({ reason: 'error', stages: [], stoppedAt: 'assign', error: 'no workers' })).toBe('I stopped while splitting the plan into steps. Something went wrong: no workers')
    // A code nobody outside software knows becomes what to do next.
    expect(autopilotLine({ reason: 'error', stages: [], stoppedAt: 'prompt', error: 'HTTP 429 too many requests' })).toBe('I stopped while writing the plan. The AI is getting too many requests right now. Wait a few minutes, then try again.')
  })
})

import { describe, expect, it } from 'vitest'
import { currentSteps, leftForOwner, plainSummary, projectName, simplePhase, waitingForAi } from '../src/renderer/src/components/SimpleMode'
import { QuestionsForm } from '../src/renderer/src/components/Clarify'
import { Store } from '../src/main/core/store'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { outcomeReport } from '../src/main/orchestration/outcome'
import type { Message, PromptDoc, RunEvent, Task } from '../src/shared/types'

const prompt = { id: 'p1' } as PromptDoc
const task = (status: Task['status']): Task => ({ id: `t-${status}-${Math.random()}`, status } as Task)

describe('simplePhase: chat → plan → build → done gate', () => {
  it('starts in chat when nothing exists', () => {
    expect(simplePhase({ tasks: [], prompts: [], running: false })).toBe('chat')
  })

  it('moves to plan once a plan is generated but no work has started', () => {
    expect(simplePhase({ tasks: [], prompts: [prompt], running: false })).toBe('plan')
  })

  it('is building while a run is active, even if some tasks are already done', () => {
    expect(simplePhase({ tasks: [task('done'), task('running')], prompts: [prompt], running: true })).toBe('building')
  })

  it('stays building when the run stopped with unfinished (failed) tasks', () => {
    expect(simplePhase({ tasks: [task('done'), task('failed')], prompts: [prompt], running: false })).toBe('building')
  })

  it('reports done only when the run stopped and every task is done', () => {
    expect(simplePhase({ tasks: [task('done'), task('done')], prompts: [prompt], running: false })).toBe('done')
  })

  it('is not done while a task still waits for approval', () => {
    expect(simplePhase({ tasks: [task('done'), task('approval')], prompts: [prompt], running: false })).toBe('building')
  })
})

describe('Simple mode for someone who cannot prompt', () => {
  it('is the first screen of a new install, and never replaces the screen someone already uses', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'simple-')), 'v.db')
    const fresh = new Store(file)
    expect(fresh.settings().simpleMode).toBe(true)
    fresh.saveSettings({ simpleMode: false })
    fresh.db.close()
    const again = new Store(file)
    expect(again.settings().simpleMode).toBe(false)
    // An older install saved its settings before Simple mode came first.
    again.db.kvSet('settings', JSON.stringify({ theme: 'light' }))
    again.db.close()
    const old = new Store(file)
    expect(old.settings()).toMatchObject({ theme: 'light', simpleMode: false })
    old.db.close()
  })

  it('names the project after the idea', () => {
    expect(projectName('can u make website for my gym?')).toBe('Website for my gym')
    expect(projectName('I want to build an online shop where people order cakes')).toBe('Online shop where people order')
    expect(projectName('can u make website for my gym? its called iron house in pune')).toBe('Iron House')
    expect(projectName('website for my cafe named "Chai & Co", with menu')).toBe('Chai & Co')
    expect(projectName('make a todo app. it should be blue')).toBe('Todo app')
    expect(projectName('please')).toBe('My project')
  })

  it('shows only the goal and the features of the brief', () => {
    const brief = '## Objective\nA **website** for a gym.\n\nMore detail.\n\n## Requirements\n- secret\n\n## Features\n- `Class` times\n1. Prices\n\n## Technology Stack\n- React'
    expect(plainSummary(brief)).toEqual({ goal: 'A website for a gym.', features: ['Class times', 'Prices'] })
    expect(plainSummary('no sections')).toEqual({ goal: '', features: [] })
  })

  it('counts only the steps of the change being made', () => {
    const at = (createdAt: number, status: Task['status']) => ({ ...task(status), createdAt })
    const old = at(1, 'done'), open = at(1, 'failed'), fresh = at(5, 'ready')
    expect(currentSteps([old, open, fresh], 3)).toEqual([open, fresh])
    // A new plan with no steps yet keeps the finished build on screen.
    expect(currentSteps([old], 3)).toEqual([old])
  })

  it('says it is waiting only while nothing works and the limit was hit lately', () => {
    const note = (ago: number) => ({ type: 'note', message: '"Menu" waits: every model that may do it has used up its allowance', createdAt: 10_000_000 - ago } as RunEvent)
    expect(waitingForAi([task('ready')], [note(60_000)], 10_000_000)).toBe(true)
    expect(waitingForAi([task('running')], [note(60_000)], 10_000_000)).toBe(false)
    expect(waitingForAi([task('ready')], [note(40 * 60_000)], 10_000_000)).toBe(false)
  })

  it('offers answers to tap, with the studio deciding until one is picked', () => {
    const html = renderToStaticMarkup(createElement(QuestionsForm, { idPrefix: 'q', answersTitle: '', cancelLabel: 'Not now', questions: [{ question: 'Who is it for?', answer: 'Members', options: ['Members', 'Trainers'] }], onDone: () => {}, onCancel: () => {} }))
    expect(html).toMatch(/aria-pressed="false"[^>]*>Members</)
    expect(html).toMatch(/aria-pressed="true"[^>]*>You decide</)
  })
})

describe('leftForOwner', () => {
  const note = (content: string, createdAt: number) => ({ recipient: 'owner', type: 'note', content, createdAt } as Message)
  const report = (needs: string[]) => outcomeReport({ ended: 'done', failed: [], done: [], skipped: [], needs, where: 'open it', repair: 'Self-repair: fixed.' })

  it('shows what the finish report asks of the owner, without code marks', () => {
    expect(leftForOwner([note(report(['Your **phone number**: the one shown is a sample', 'Your `opening hours`']), 1), note('The app closed in the middle of a run.', 2)]))
      .toEqual(['Your phone number: the one shown is a sample', 'Your opening hours'])
  })

  it('goes by the latest report', () => {
    expect(leftForOwner([note(report(['Your phone number']), 1), note(report([]), 2)])).toEqual([])
    expect(leftForOwner([])).toEqual([])
  })
})

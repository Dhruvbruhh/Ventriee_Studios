import { expect, it } from 'vitest'
import { workDone } from '../src/renderer/src/components/Workspace'

it('shows planning as the first fifth, tasks as the rest, and 100 only when every task is done', () => {
  expect(workDone(1, 0, 0)).toBe(0)
  expect(workDone(4, 0, 0)).toBe(15)
  expect(workDone(5, 0, 8)).toBe(20)
  expect(workDone(6, 4, 8)).toBe(58)
  expect(workDone(6, 8, 8)).toBe(100)
})

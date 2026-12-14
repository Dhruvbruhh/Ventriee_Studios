import { describe, expect, it } from 'vitest'
import { layoutTasks } from '../src/renderer/src/lib/taskGraph'

const task = (id: string, dependsOn: string[], createdAt: number) => ({ id, dependsOn, createdAt })

describe('layoutTasks', () => {
  it('handles empty input', () => {
    expect(layoutTasks([])).toEqual({ nodes: [], edges: [], cols: 0, rows: 0 })
  })

  it('lays out a diamond a->b,c->d', () => {
    const { nodes, edges, cols, rows } = layoutTasks([
      task('a', [], 1),
      task('b', ['a'], 2),
      task('c', ['a'], 3),
      task('d', ['b', 'c'], 4)
    ])
    expect(cols).toBe(3)
    expect(rows).toBe(2)
    expect(nodes).toEqual([
      { id: 'a', col: 0, row: 0 },
      { id: 'b', col: 1, row: 0 },
      { id: 'c', col: 1, row: 1 },
      { id: 'd', col: 2, row: 0 }
    ])
    expect(edges).toEqual([
      { from: 'a', to: 'b' },
      { from: 'a', to: 'c' },
      { from: 'b', to: 'd' },
      { from: 'c', to: 'd' }
    ])
  })

  it('ignores missing and self dependencies', () => {
    const { nodes, edges, cols, rows } = layoutTasks([
      task('a', ['a', 'ghost'], 1),
      task('b', ['ghost'], 2)
    ])
    expect(edges).toEqual([])
    expect(cols).toBe(1)
    expect(rows).toBe(2)
    expect(nodes).toEqual([
      { id: 'a', col: 0, row: 0 },
      { id: 'b', col: 0, row: 1 }
    ])
  })

  it('terminates when dependencies form a cycle', () => {
    const { nodes, edges, cols, rows } = layoutTasks([
      task('a', ['c'], 1),
      task('b', ['a'], 2),
      task('c', ['b'], 3)
    ])
    expect(edges).toHaveLength(3)
    expect(cols).toBe(3)
    expect(rows).toBe(1)
    // The edge closing the cycle (b depending on a, mid-walk) does not count.
    expect(nodes.find((n) => n.id === 'b')).toEqual({ id: 'b', col: 0, row: 0 })
    expect(nodes.find((n) => n.id === 'c')).toEqual({ id: 'c', col: 1, row: 0 })
    expect(nodes.find((n) => n.id === 'a')).toEqual({ id: 'a', col: 2, row: 0 })
  })
})

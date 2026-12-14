export interface GraphNode {
  id: string
  col: number
  row: number
}

export interface GraphEdge {
  from: string
  to: string
}

export function layoutTasks(
  tasks: Array<{ id: string; dependsOn: string[]; createdAt: number }>
): { nodes: GraphNode[]; edges: GraphEdge[]; cols: number; rows: number } {
  if (!tasks.length) return { nodes: [], edges: [], cols: 0, rows: 0 }

  const known = new Set(tasks.map((t) => t.id))
  // Only real dependencies count: unknown ids and a task on itself are dropped.
  const deps = new Map<string, string[]>()
  const edges: GraphEdge[] = []
  for (const task of tasks) {
    const list = [...new Set(task.dependsOn.filter((d) => d !== task.id && known.has(d)))]
    deps.set(task.id, list)
    for (const from of list) edges.push({ from, to: task.id })
  }

  // Longest dependency path from a root. A dependency already on the DFS stack
  // closes a cycle, so it contributes nothing and the walk always ends.
  const colOf = new Map<string, number>()
  const visiting = new Set<string>()
  const col = (id: string): number => {
    const done = colOf.get(id)
    if (done !== undefined) return done
    if (visiting.has(id)) return -1
    visiting.add(id)
    let c = 0
    for (const dep of deps.get(id) ?? []) {
      if (visiting.has(dep)) continue
      c = Math.max(c, col(dep) + 1)
    }
    visiting.delete(id)
    colOf.set(id, c)
    return c
  }
  // Deterministic entry order, so a cycle lands at the same cols every time.
  const ordered = [...tasks].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const task of ordered) col(task.id)

  const byCol = new Map<number, typeof tasks>()
  for (const task of ordered) {
    const c = colOf.get(task.id) ?? 0
    const group = byCol.get(c)
    if (group) group.push(task)
    else byCol.set(c, [task])
  }

  const nodes: GraphNode[] = []
  let rows = 0
  for (const c of [...byCol.keys()].sort((a, b) => a - b)) {
    const group = byCol.get(c)!
    rows = Math.max(rows, group.length)
    group.forEach((task, row) => nodes.push({ id: task.id, col: c, row }))
  }

  return { nodes, edges, cols: (byCol.size ? Math.max(...byCol.keys()) + 1 : 0), rows }
}

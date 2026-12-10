// promptfoo assertion: the reply is a usable Ventriee plan sized to the brief.
const DIFFICULTY = new Set(['low', 'medium', 'high'])

module.exports = (output, context) => {
  const vars = context.vars
  const text = String(output).replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '')
  let plan
  try { plan = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) } catch (e) { return { pass: false, score: 0, reason: `Not JSON: ${e.message}` } }
  const tasks = Array.isArray(plan.tasks) ? plan.tasks : []
  const problems = []
  if (tasks.length < vars.minTasks || tasks.length > vars.maxTasks) problems.push(`${tasks.length} tasks, wanted ${vars.minTasks}-${vars.maxTasks}`)
  const keys = new Set(tasks.map((t) => t.key))
  for (const t of tasks) {
    for (const field of ['key', 'title', 'description', 'acceptance', 'role']) if (!t[field]) problems.push(`task ${t.key ?? '?'} has no ${field}`)
    if (!DIFFICULTY.has(t.difficulty)) problems.push(`task ${t.key} difficulty "${t.difficulty}"`)
    for (const dep of t.dependsOn ?? []) if (!keys.has(dep)) problems.push(`task ${t.key} depends on unknown ${dep}`)
  }
  if (vars.needsHigh && !tasks.some((t) => t.difficulty === 'high')) problems.push('no high-difficulty task for complex work')
  if (vars.maxTasks <= 3 && tasks.some((t) => t.role === 'qa')) problems.push('small edit scheduled a QA task')
  const roles = tasks.map((t) => t.role)
  for (const role of vars.endsWith ?? []) if (!roles.includes(role)) problems.push(`missing a ${role} task`)
  return problems.length
    ? { pass: false, score: Math.max(0, 1 - problems.length / 5), reason: problems.slice(0, 5).join('; ') }
    : { pass: true, score: 1, reason: `${tasks.length} tasks, valid` }
}

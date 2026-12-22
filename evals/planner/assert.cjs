// promptfoo assertion: the reply is a usable Ventriee plan sized to the brief.
const DIFFICULTY = new Set(['low', 'medium', 'high'])

module.exports = (output, context) => {
  const vars = context.vars
  const text = String(output).replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '')
  // Some providers prefix the reply with the model's reasoning, which can hold braces:
  // take the first '{' from which the rest of the reply parses.
  let plan
  let error = 'no JSON object'
  const end = text.lastIndexOf('}') + 1
  for (let at = text.indexOf('{'); at !== -1 && !plan; at = text.indexOf('{', at + 1)) {
    try { plan = JSON.parse(text.slice(at, end)) } catch (e) { error = e.message }
  }
  if (!plan) return { pass: false, score: 0, reason: `Not JSON: ${error}` }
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
  for (const role of String(vars.endsWith ?? '').split(',').filter(Boolean)) if (!roles.includes(role)) problems.push(`missing a ${role} task`)
  return problems.length
    ? { pass: false, score: Math.max(0, 1 - problems.length / 5), reason: problems.slice(0, 5).join('; ') }
    : { pass: true, score: 1, reason: `${tasks.length} tasks, valid` }
}

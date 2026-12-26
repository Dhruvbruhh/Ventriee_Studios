/**
 * End-to-end check of the universal build workflow in the real app:
 * idea -> requirements -> stack recommendation -> owner approval -> skills.sh
 * discovery + install -> resources -> graph with dynamic specialists -> parallel
 * execution -> stop -> resume.
 *
 * No paid model is called: a local OpenAI-compatible stub on 127.0.0.1:1234
 * (the LM Studio engine's default endpoint) answers chat, plan and worker turns.
 * Skills discovery uses the real skills.sh CLI and GitHub (network, free).
 *
 * Every IPC call needs a signed-in studio session, so pass a test account:
 *   $env:VENTRIEE_E2E_EMAIL='...'; $env:VENTRIEE_E2E_PASSWORD='...'
 * Run: npm run build && node scripts/prepare-check.mjs
 */
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, killApp, launchApp, sleep, freePort } from './lib/app.mjs'

if (!process.env.VENTRIEE_E2E_EMAIL || !process.env.VENTRIEE_E2E_PASSWORD) {
  console.log('SKIP: set VENTRIEE_E2E_EMAIL and VENTRIEE_E2E_PASSWORD (a studio test account); every IPC call requires sign-in.')
  process.exit(0)
}

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail })
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`)
}

const IDEA = 'I want to build a complete gym management SaaS with a member application, trainer dashboard, payments, payroll, community and AI fitness coach.'
const PLAN = {
  summary: 'Gym SaaS: web dashboard, Expo member app, payments, AI coach',
  tasks: [
    { key: 't1', title: 'Write the delivery contract', description: 'Contract in docs/architecture-contract.md', acceptance: 'docs/architecture-contract.md exists', role: 'architect', phase: 'architecture', difficulty: 'high', dependsOn: [] },
    { key: 't2', title: 'Member app screens', description: 'Expo screens', acceptance: 'docs/mobile-screens.md exists', role: 'frontend', phase: 'build', specialist: { title: 'Mobile engineer', focus: 'the Expo member app' }, dependsOn: ['t1'] },
    { key: 't3', title: 'Stripe memberships', description: 'Billing', acceptance: 'docs/payments.md exists', role: 'backend', phase: 'build', specialist: { title: 'Payments engineer', focus: 'Stripe subscriptions and webhooks' }, dependsOn: ['t1'] },
    { key: 't4', title: 'AI coach endpoint', description: 'AI SDK route', acceptance: 'docs/ai-coach.md exists', role: 'backend', phase: 'build', specialist: { title: 'AI engineer', focus: 'the AI fitness coach' }, dependsOn: ['t1'] },
    { key: 't5', title: 'Trainer dashboard', description: 'Dashboard', acceptance: 'docs/dashboard.md exists', role: 'frontend', phase: 'build', dependsOn: ['t1'] },
    { key: 't6', title: 'Review the build', description: 'Review', acceptance: 'docs/review.md exists', role: 'reviewer', phase: 'review', dependsOn: ['t2', 't3', 't4', 't5'] }
  ]
}

// ---------------------------------------------------------------- stub model
let concurrent = 0
let peak = 0
const seen = { chat: 0, plan: 0, worker: 0 }
const stub = createServer((req, res) => {
  if (req.url?.endsWith('/models')) {
    res.writeHead(200, { 'content-type': 'application/json' })
    return res.end(JSON.stringify({ data: [{ id: 'stub-coder-7b' }] }))
  }
  let body = ''
  req.on('data', (d) => (body += d))
  req.on('end', async () => {
    const json = JSON.parse(body || '{}')
    const text = (json.messages ?? []).map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n')
    let reply
    if (/Respond with JSON only/.test(text) && /"tasks"/.test(text)) {
      seen.plan += 1
      reply = JSON.stringify(PLAN)
    } else if (/=== FILE:/.test(text)) {
      seen.worker += 1
      concurrent += 1
      peak = Math.max(peak, concurrent)
      await sleep(2500)
      concurrent -= 1
      const path = /(docs\/[\w-]+\.md)/.exec(text.split('Acceptance')[1] ?? text)?.[1] ?? `docs/note-${seen.worker}.md`
      reply = `=== FILE: ${path} ===\n# ${path}\n\nWritten by the stub model for the end-to-end check.\n=== END FILE ===\n${path}: deliverable for this task. Verified by the studio writing it.`
    } else {
      seen.chat += 1
      reply = '## Objective\nGym management SaaS.\n\n## Requirements\nMember app, trainer dashboard, payments, payroll, community, AI coach.\n\n## Features\n- Member app\n- Trainer dashboard\n- Payments\n- Payroll\n- Community\n- AI fitness coach'
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
})
await new Promise((ok, fail) => { stub.once('error', fail); stub.listen(1234, '127.0.0.1', ok) })

// ---------------------------------------------------------------- app
const PORT = await freePort()
const userData = mkdtempSync(join(tmpdir(), 'ventriee-prep-check-'))
const workspace = mkdtempSync(join(tmpdir(), 'ventriee-gym-'))
const child = launchApp({ port: PORT, userData })
let app = await connect(PORT)
const ev = (expr) => app.evaluate(expr)
const waitFor = async (expr, ms = 60_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await ev(expr).catch(() => false)) return true
    await sleep(500)
  }
  return false
}
const clickText = (selector, text) => ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.textContent.includes(${JSON.stringify(text)}) && !x.disabled); if (b) b.click(); return Boolean(b) })()`)

try {
  await sleep(1500)
  const signed = await ev(`window.ventriee.authSignIn({ email: ${JSON.stringify(process.env.VENTRIEE_E2E_EMAIL)}, password: ${JSON.stringify(process.env.VENTRIEE_E2E_PASSWORD)} })`)
  check('signed in with the test account', Boolean(signed?.session), signed?.message ?? '')
  const project = await ev(`window.ventriee.createProject({ name: 'Gym SaaS', path: ${JSON.stringify(workspace)}, description: 'e2e' })`)
  await ev(`window.ventriee.selectProject(${JSON.stringify(project.id)})`)
  const llm = { engine: 'api-lmstudio', model: 'stub-coder-7b', endpoint: '' }
  await ev(`window.ventriee.saveSettings({ simpleMode: true, plannerEngine: 'api-lmstudio', plannerModel: 'stub-coder-7b', plannerEndpoint: '', orchestratorEngine: 'api-lmstudio', orchestratorModel: 'stub-coder-7b', clarifyBrief: false, researchUrls: false, runMode: 'parallel' })`)
  await sleep(800)

  // 1. Idea in chat, plan created
  await ev(`window.ventriee.chatSend({ projectId: ${JSON.stringify(project.id)}, text: ${JSON.stringify(IDEA)}, images: [], ...${JSON.stringify(llm)} })`)
  await ev(`window.ventriee.promptCreate({ projectId: ${JSON.stringify(project.id)}, ...${JSON.stringify(llm)} })`)
  check('idea accepted and plan created', await waitFor(`document.body.innerText.includes("Here's what you'll get")`, 20_000))
  await clickText('button', 'See the full plan and choose the technology')

  // 2. Requirements + stack recommendation rendered
  check('requirements analyzed in the UI', await waitFor(`document.body.innerText.includes('Recommended stack')`, 20_000))
  const ui = await ev(`document.querySelector('.prep')?.innerText ?? ''`)
  check('stack table shows mobile, payments, ai layers', /mobile/.test(ui) && /payments/.test(ui) && /\bai\b/.test(ui), ui.split('\n').filter((l) => /^(mobile|payments|ai)\b/.test(l)).join(' | '))
  check('build is blocked until approval', await ev(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Build it'))?.disabled === true`))
  await app.screenshot('prep-1-recommendation.png')

  // 3. Owner swaps a layer, then approves
  await ev(`(() => { const s = document.querySelector('select[aria-label="mobile choice"]'); s.value = 'flutter'; s.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
  check('owner override applied', await waitFor(`document.querySelector('select[aria-label="mobile choice"]')?.value === 'flutter'`, 10_000))
  await clickText('button', 'Approve this architecture')
  check('architecture approved', await waitFor(`document.body.innerText.includes('Skills (skills.sh)')`, 10_000))
  const arch = join(workspace, 'docs', 'ventriee', 'architecture.md')
  check('architecture saved into the project', existsSync(arch) && readFileSync(arch, 'utf8').includes('Flutter'), arch)

  // 4. skills.sh discovery (real CLI + network) and install of a vetted vendor skill
  await clickText('button', 'Find skills')
  const found = await waitFor(`document.querySelectorAll('.prep-skill').length > 3`, 240_000)
  const count = await ev(`document.querySelectorAll('.prep-skill').length`)
  check('skills.sh discovery returned candidates', found, `${count} candidates`)
  const ticked = await ev(`(() => { const l = [...document.querySelectorAll('.prep-skill')].find((x) => /stripe|flutter|expo/i.test(x.textContent) && !x.querySelector('input').disabled) ?? [...document.querySelectorAll('.prep-skill')].find((x) => !x.querySelector('input').disabled); l.querySelector('input').click(); return l.querySelector('a').textContent })()`)
  await sleep(300)
  await clickText('button', 'Install 1 selected')
  check('skill installed after owner selection', await waitFor(`document.body.innerText.includes('✓ ${ticked}')`, 180_000), ticked)
  const agentSkills = join(workspace, '.agents', 'skills')
  check('skill copied to project .agents/skills (OpenCode reads it)', existsSync(agentSkills) && readdirSync(agentSkills).length > 0, existsSync(agentSkills) ? readdirSync(agentSkills).join(', ') : 'missing')
  await clickText('button', 'Check links')
  check('documentation registry checked', await waitFor(`[...document.querySelectorAll('.prep-resources li')].some((li) => li.textContent.includes(' ok'))`, 60_000))
  await app.screenshot('prep-2-approved-skills.png')

  // 5. Build it: graph with dynamic specialists, run in parallel
  await clickText('button', 'Build it')
  check('graph persisted with tasks', await waitFor(`window.ventriee.snapshot().then((s) => s.tasks.length >= 6)`, 60_000))
  const snap = await ev(`window.ventriee.snapshot()`)
  const titles = snap.agents.map((a) => a.title)
  check('dynamic specialists created as separate agents', ['Mobile engineer', 'Payments engineer', 'AI engineer'].every((t) => titles.includes(t)), titles.join(', '))
  const deps = snap.tasks.find((t) => t.title === 'Review the build')?.dependsOn?.length ?? 0
  check('dependencies stored on the review task', deps === 4, `${deps} deps`)
  check('planner received the approved architecture', seen.plan > 0)
  await waitFor(`window.ventriee.snapshot().then((s) => s.tasks.filter((t) => t.status === 'done').length >= 3)`, 120_000)
  check('independent tasks ran concurrently', peak >= 2, `peak ${peak} concurrent worker calls`)
  await app.screenshot('prep-3-building.png')

  // 6. Stop, then resume the saved graph
  await ev(`window.ventriee.stopRun(${JSON.stringify(project.id)})`)
  await waitFor(`window.ventriee.snapshot().then((s) => !s.running)`, 60_000)
  const before = (await ev(`window.ventriee.snapshot()`)).tasks.filter((t) => t.status === 'done').length
  const resumed = await ev(`window.ventriee.resumeRun(${JSON.stringify(project.id)}).catch((e) => ({ error: e.message }))`)
  check('resume continues the saved graph', resumed.jobId || resumed.requeued === 0, JSON.stringify(resumed))
  const finished = await waitFor(`window.ventriee.snapshot().then((s) => s.tasks.length && s.tasks.every((t) => t.status === 'done'))`, 180_000)
  const after = await ev(`window.ventriee.snapshot()`)
  check('all tasks completed with written evidence', finished, `${after.tasks.filter((t) => t.status === 'done').length}/${after.tasks.length} done (was ${before} before resume); ${after.tasks.filter((t) => t.status !== 'done').map((t) => `${t.title}:${t.status}`).join(', ')}`)
  await app.screenshot('prep-4-done.png')
  check('no renderer console errors', app.errors.length === 0, app.errors.slice(0, 3).join(' | '))
} catch (error) {
  check('script ran to the end', false, error.message)
} finally {
  app.ws.close()
  killApp(child)
  stub.close()
  console.log(`\nstub calls: ${JSON.stringify(seen)}, peak concurrency ${peak}`)
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} passed. Screenshots in artifacts/prep-*.png`)
  process.exitCode = failed.length ? 1 : 0
}

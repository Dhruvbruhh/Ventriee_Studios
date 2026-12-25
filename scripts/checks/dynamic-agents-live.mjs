/**
 * The Conductor designs the team for a brief on the real app: Groq plans (with GROQ_API_KEY set),
 * free OpenCode models do the work, risky work gets an independent reviewer the Conductor makes,
 * agents made for the job leave when it is done. Only free models may run; anything else aborts.
 * Needs OpenCode signed in. Uses its own data folder and a throwaway Git project.
 *
 * Run: node scripts/checks/dynamic-agents-live.mjs   (then `npm run build`: this leaves a test build in out/)
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, killApp, launchApp, sleep, freePort } from '../lib/app.mjs'
import { account, testAuth } from '../lib/test-auth.mjs'

const userData = mkdtempSync(join(tmpdir(), 'ventriee-dyn-'))
const workspace = mkdtempSync(join(tmpdir(), 'ventriee-dyn-ws-'))
const git = (...args) => execFileSync('git', ['-c', 'user.name=check', '-c', 'user.email=check@example.com', ...args], { cwd: workspace, encoding: 'utf8' })
writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: 'orders', version: '1.0.0', type: 'commonjs', scripts: { test: 'node --test' } }, null, 2))
git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'start')

const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`) }
const auth = await testAuth(await freePort())
auth.buildFor()
const port = await freePort()
const child = launchApp({ port, userData, env: auth.env })
process.on('exit', () => killApp(child))
const app = await connect(port)
await sleep(2500)
const call = (expr) => app.evaluate(`window.ventriee.${expr}`)
await call(`authSignIn(${JSON.stringify(account)})`)
await call(`saveSettings({ onboardingSeen: true, simpleMode: false, clarifyBrief: false, projectDocs: false, promptImprove: false, requireDeployApproval: false, maxConcurrentSessions: 3, orchestratorEngine: 'cli-opencode', orchestratorModel: 'opencode/muse-ember-1.1-free', plannerEngine: 'cli-opencode', plannerModel: 'opencode/muse-ember-1.1-free', modelProfiles: { 'cli-claude::': { availability: 'unavailable' }, 'cli-codex::': { availability: 'unavailable' }, 'cli-gemini::': { availability: 'unavailable' } } })`)
const project = await call(`createProject({ name: 'Orders', path: ${JSON.stringify(workspace)}, description: 'Small order service.' })`)
await call(`selectProject(${JSON.stringify(project.id)})`)
const models = await call(`modelsDiscover(${JSON.stringify(project.id)})`).catch(() => [])
console.log(`      ${models.length} models known, ${models.filter((m) => m.free === true).length} free`)

await call(`startRun({ projectId: ${JSON.stringify(project.id)}, instruction: ${JSON.stringify(
  'Build a small order service in plain Node, CommonJS, no dependencies. server.js exports createApp(dataFile), which returns an http.Server that is not listening yet and keeps its data in that JSON file. JSON API: POST /api/signup {email,password} answers 201, or 409 when the email exists. POST /api/login {email,password} answers 200 {token}, or 401. POST /api/orders with "Authorization: Bearer <token>" and {items:[{name,priceCents,quantity}],taxPercent} answers 201 {id,subtotalCents,taxCents,totalCents}, tax rounded half up, or 400 for invalid input. GET /api/orders/:id answers 200 to the person who made the order, 404 to anyone else, 401 without a valid token. Passwords are hashed with scrypt, tokens are signed and expire. GET / serves an accessible, good-looking order page (plain HTML, CSS and JS) that signs up, signs in and places an order through the API. node --test covers the API, the sums and the access rules. No deployment.'
)} })`)

let peak = 0
const watch = async (until, minutes) => {
  const end = Date.now() + minutes * 60_000
  while (Date.now() < end) {
    const snap = await call('snapshot()')
    const other = snap.sessions.find((s) => s.engine !== 'api-groq' && !(s.engine === 'cli-opencode' && /-free$/.test(s.model)))
    if (other) { killApp(child); throw new Error(`Aborted: ${other.engine} ${other.model} started, which is not a free model`) }
    peak = Math.max(peak, snap.tasks.filter((t) => t.status === 'running').length)
    if (until(snap)) return snap
    await sleep(2000)
  }
  return call('snapshot()')
}
let snap = await watch((s) => s.tasks.length && !s.running, 75)
const agents = snap.agents.filter((a) => a.role !== 'orchestrator')
console.log('      plan:', snap.messages.find((m) => /tasks queued/.test(m.content))?.content.slice(0, 900))
for (const a of agents) console.log(`      agent ${a.name}, ${a.title} [${a.role}] ${a.charter ? `${a.charter.origin}, ${a.charter.writes ? 'writes' : 'read-only'}, ${a.charter.maxTries} tries, ${a.charter.maxMinutes} min: ${a.charter.objective}` : 'from the catalogue'} ${a.retiredAt ? '(left)' : '(on the team)'} ${a.model}`)
for (const t of snap.tasks) console.log(`      ${t.status}  ${t.title.slice(0, 60)} [${t.role}]${t.verify ? ' verify' : ''}${t.parentId ? ' added' : ''}  ${t.model ?? ''}  tries ${t.attempts}${t.status === 'done' ? '' : `  ${t.review.slice(0, 200)}`}`)
for (const e of snap.events.filter((e) => /asks for|Added|Not added|changed the approach|not tried again|left the team|is back|Review (passed|failed)|Made /.test(e.message))) console.log(`      event: ${e.message.slice(0, 220)}`)
console.log(`      workspace ${workspace}`)
console.log('      errors logged:', snap.events.filter((e) => e.type === 'error').map((e) => e.message.slice(0, 160)).join(' | ') || 'none')

if (process.env.GROQ_API_KEY) check('Groq wrote the plan', snap.events.some((e) => /Plan created by api-groq/.test(e.message)))
check('the Conductor made agents for this brief', agents.some((a) => a.charter?.origin === 'plan'), agents.map((a) => a.title).join(', '))
const marked = snap.tasks.filter((t) => t.verify)
const reviewed = snap.sessions.filter((s) => snap.agents.find((a) => a.id === s.agentId)?.charter?.origin === 'review')
check('risky work was marked and checked by an agent that did not do it', marked.length > 0 && reviewed.length >= marked.length, `${marked.length} marked, ${reviewed.length} reviews`)
check('the reviewer ran on another model than the work it checked', marked.length > 0 && marked.every((t) => { const r = reviewed.find((s) => s.taskId === t.id); return r && r.model !== t.model }), reviewed.map((s) => s.model).join(', '))
check('agents made for the job left when it was done', agents.filter((a) => a.charter).every((a) => a.retiredAt), agents.filter((a) => a.charter && !a.retiredAt).map((a) => a.name).join(', '))
check('every task finished', snap.tasks.length > 0 && snap.tasks.every((t) => t.status === 'done'))
console.log(`      most tasks at once: ${peak} (the plan decides; scripts/checks/conductor-live.mjs proves parallel work)`)
check('only free models ran', snap.sessions.length > 0 && snap.sessions.every((s) => s.costUsd === 0 && s.model), [...new Set(snap.sessions.map((s) => `${s.engine} ${s.model}`))].join(', '))
const probe = `
const { createApp } = require('./server.js'); const { mkdtempSync } = require('fs'); const { join } = require('path')
const app = createApp(join(mkdtempSync(join(require('os').tmpdir(), 'ventriee-dyn-data-')), 'd.json'))
app.listen(0, '127.0.0.1', async () => {
  const base = 'http://127.0.0.1:' + app.address().port
  const call = async (method, path, body, token) => { const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body && JSON.stringify(body) }); const t = await r.text(); let j = {}; try { j = JSON.parse(t) } catch {} return { s: r.status, j, t } }
  const who = async (email) => { await call('POST', '/api/signup', { email, password: 'correct horse 1' }); return (await call('POST', '/api/login', { email, password: 'correct horse 1' })).j.token }
  const a = await who('a@example.com'), b = await who('b@example.com')
  const order = await call('POST', '/api/orders', { items: [{ name: 'Tea', priceCents: 333, quantity: 3 }], taxPercent: 7.5 }, a)
  const out = { twice: (await call('POST', '/api/signup', { email: 'a@example.com', password: 'correct horse 1' })).s, wrong: (await call('POST', '/api/login', { email: 'a@example.com', password: 'nope nope 1' })).s, made: order.s, sums: [order.j.subtotalCents, order.j.taxCents, order.j.totalCents].join(), mine: (await call('GET', '/api/orders/' + order.j.id, null, a)).s, other: (await call('GET', '/api/orders/' + order.j.id, null, b)).s, none: (await call('GET', '/api/orders/' + order.j.id)).s, forged: (await call('GET', '/api/orders/' + order.j.id, null, a + 'x')).s, bad: (await call('POST', '/api/orders', { items: [{ name: 'x', priceCents: -5, quantity: 1 }], taxPercent: 0 }, a)).s, page: /<html/i.test((await call('GET', '/')).t) }
  console.log(JSON.stringify(out)); process.exit(0)
})`
let detail = ''
try { detail = execFileSync(process.execPath, ['-e', probe], { cwd: workspace, encoding: 'utf8', timeout: 60_000 }).trim().split('\n').pop() } catch (error) { detail = String(error.message).slice(0, 300) }
check('the delivered service works, and keeps one person out of another\'s order', detail === JSON.stringify({ twice: 409, wrong: 401, made: 201, sums: '999,75,1074', mine: 200, other: 404, none: 401, forged: 401, bad: 400, page: true }), detail)
let tested = false
try { execFileSync(process.execPath, ['--test'], { cwd: workspace, stdio: 'pipe' }); tested = true } catch { /* reported below */ }
check('its own tests pass', tested)
check('no console errors', !app.errors.length, app.errors.slice(0, 2).join(' | ').slice(0, 200))
app.ws.close(); killApp(child)
await sleep(800)
console.log(results.every(Boolean) ? 'DYNAMIC AGENTS CHECK PASSED' : 'DYNAMIC AGENTS CHECK FAILED')
process.exit(results.every(Boolean) ? 0 : 1)

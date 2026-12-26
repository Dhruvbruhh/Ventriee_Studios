/**
 * The whole conductor with real free workers: plan a brief, route to free models, run tasks
 * in parallel, kill the app mid-run, start it again, resume, then run the delivered code.
 * Needs OpenCode signed in. Only free OpenCode models and Groq's free tier may run: plans are
 * switched off and any other engine aborts it. With GROQ_API_KEY set, Groq must write
 * the plan. Uses its own data folder and a throwaway Git project.
 *
 * Run: node scripts/checks/conductor-live.mjs   (then `npm run build`: this leaves a test build in out/)
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, existsSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, killApp, launchApp, sleep, freePort } from '../lib/app.mjs'
import { account, testAuth } from '../lib/test-auth.mjs'

const userData = mkdtempSync(join(tmpdir(), 'ventriee-live-'))
const workspace = mkdtempSync(join(tmpdir(), 'ventriee-live-ws-'))
const git = (...args) => execFileSync('git', ['-c', 'user.name=check', '-c', 'user.email=check@example.com', ...args], { cwd: workspace, encoding: 'utf8' })
writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: 'textkit', version: '1.0.0', type: 'commonjs', scripts: { test: 'node --test' } }, null, 2))
git('init', '-q'); git('config', 'user.name', 'check'); git('config', 'user.email', 'check@example.com'); git('add', '-A'); git('commit', '-qm', 'start')

const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`) }
const open = async () => {
  const port = await freePort()
  const child = launchApp({ port, userData, env: auth.env })
  process.on('exit', () => killApp(child))
  const app = await connect(port)
  await sleep(2500)
  return { child, ...app }
}

const auth = await testAuth(await freePort())
auth.buildFor()
let app = await open()
const call = (expr) => app.evaluate(`window.ventriee.${expr}`)
await call(`authSignIn(${JSON.stringify(account)})`)
await call(`saveSettings({ onboardingSeen: true, simpleMode: false, clarifyBrief: false, projectDocs: false, promptImprove: false, requireDeployApproval: false, maxConcurrentSessions: 3, orchestratorEngine: 'cli-opencode', orchestratorModel: 'opencode/muse-ember-1.1-free', plannerEngine: 'cli-opencode', plannerModel: 'opencode/muse-ember-1.1-free', modelProfiles: { 'cli-claude::': { availability: 'unavailable' }, 'cli-codex::': { availability: 'unavailable' }, 'cli-gemini::': { availability: 'unavailable' } } })`)
const settings = (await call('snapshot()')).settings
check('paid models are off by default', settings.allowPaidModels === false && settings.allowTrainingModels === false)
const project = await call(`createProject({ name: 'Textkit', path: ${JSON.stringify(workspace)}, description: 'Small CommonJS text library.' })`)
await call(`selectProject(${JSON.stringify(project.id)})`)
const models = await call(`modelsDiscover(${JSON.stringify(project.id)})`).catch(() => [])
console.log(`      ${models.length} models known, ${models.filter((m) => m.free === true).length} free`)

await call(`startRun({ projectId: ${JSON.stringify(project.id)}, instruction: ${JSON.stringify(
  'Build a tiny CommonJS library, no dependencies, plain Node. slug.js exports slug(text): lower case, words joined by "-", other characters removed. count.js exports count(text): the number of words. index.js re-exports both as { slug, count }. test/index.test.js tests both with node:test. slug.js and count.js are independent of each other. Plan exactly these four small tasks. No website, no design, no deployment.'
)} })`)

const tasks = async () => (await call('snapshot()')).tasks
// Started from Git Bash, the app inherits PWD, which once sent OpenCode workers here.
const strays = () => execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { encoding: 'utf8' })
const before = strays()
let peak = 0
const onlyFree = (snap) => {
  const other = snap.sessions.find((s) => s.engine !== 'api-groq' && !(s.engine === 'cli-opencode' && /-free$/.test(s.model)))
  if (other) { killApp(app.child); throw new Error(`Aborted: ${other.engine} ${other.model} started, which is not a free model`) }
}
const watch = async (until, minutes) => {
  const end = Date.now() + minutes * 60_000
  while (Date.now() < end) {
    const snap = await call('snapshot()')
    onlyFree(snap)
    peak = Math.max(peak, snap.tasks.filter((t) => t.status === 'running').length)
    if (until(snap)) return snap
    await sleep(1500)
  }
  return call('snapshot()')
}
let snap = await watch((s) => s.tasks.some((t) => t.status === 'done') || (!s.running && s.tasks.length), 12)
console.log('      before the kill:', snap.tasks.map((t) => `${t.title.slice(0, 40)} [${t.role}] ${t.status} <- ${t.dependsOn.length}`).join(' | '))
check('a free model wrote the plan', (snap.jobs ?? []).length ? snap.jobs.some((j) => j.planSource === 'model') : snap.messages.some((m) => /model plan/.test(m.content)))
if (process.env.GROQ_API_KEY) check('Groq wrote the plan', snap.events.some((e) => /Plan created by api-groq/.test(e.message)), snap.events.filter((e) => /Groq|api-groq/.test(e.message)).map((e) => e.message).join(' | ').slice(0, 300))
check('the brief became a task graph with dependencies', snap.tasks.length >= 3 && snap.tasks.some((t) => t.dependsOn.length))
const doneBefore = snap.tasks.filter((t) => t.status === 'done').map((t) => t.id)
check('work was finished before the kill, and some was left', doneBefore.length > 0 && doneBefore.length < snap.tasks.length)

killApp(app.child); try { app.ws.close() } catch { /* gone */ }
await sleep(3000)
app = await open()
if (!(await call('authStatus()').catch(() => null))) await call(`authSignIn(${JSON.stringify(account)})`)
await sleep(1500)
snap = await call('snapshot()')
check('finished work survived the restart', doneBefore.every((id) => snap.tasks.find((t) => t.id === id)?.status === 'done'))
check('the owner is told to resume', snap.messages.some((m) => /press Resume/.test(m.content)))
const left = await call(`resumeRun(${JSON.stringify(project.id)})`)
console.log(`      resumed ${left} task(s)`)
const click = (text) => app.evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((b) => b.offsetParent && b.textContent.trim() === ${JSON.stringify(text)}); b?.click(); return Boolean(b) })()`)
await click('Office'); await sleep(1200); await click('Graph'); await sleep(1500)
await app.screenshot('conductor-graph-running.png')
snap = await watch((s) => !s.running, 25)
for (const t of snap.tasks) console.log(`      ${t.status}  ${t.title.slice(0, 60)}  ${t.model ?? ''}  tries ${t.attempts}${t.status === 'done' ? '' : `  ${t.review.slice(0, 200)}`}`)
check('every task finished after the resume', snap.tasks.length > 0 && snap.tasks.every((t) => t.status === 'done'))
check('no worker wrote into the app\'s own folder', strays() === before, strays())
console.log('      errors logged:', snap.events.filter((e) => e.type === 'error').map((e) => e.message.slice(0, 160)).join(' | ') || 'none')
check('tasks ran at the same time', peak >= 2, `peak ${peak}`)
const used = [...new Set(snap.sessions.map((s) => `${s.engine} ${s.model}`))]
check('only free models ran', snap.sessions.length > 0 && snap.sessions.every((s) => s.costUsd === 0 && s.model), used.join(', '))
const files = readdirSync(workspace)
let works = false, detail = files.join(' ')
try {
  const out = execFileSync(process.execPath, ['-e', "const k=require('./index.js');process.stdout.write(k.slug('Hello, Big World!')+' '+k.count('one two  three'))"], { cwd: workspace, encoding: 'utf8' })
  works = out === 'hello-big-world 3'; detail = out
} catch (error) { detail = `${detail}; ${String(error.message).slice(0, 200)}` }
check('the delivered library works', works, detail)
let tested = false
try { execFileSync(process.execPath, ['--test'], { cwd: workspace, stdio: 'pipe' }); tested = existsSync(join(workspace, 'test')) } catch { /* reported below */ }
check('its own tests pass', tested)
// The finished graph, then the tools around it, on the same real project.
await sleep(1000); await app.screenshot('conductor-graph-done.png')
const graph = await app.evaluate(`({ nodes: document.querySelectorAll('.tg-node').length, done: document.querySelectorAll('.tg-st-done').length, edges: document.querySelectorAll('.tg-edge').length, fits: document.querySelector('.rail').getBoundingClientRect().right <= innerWidth + 1 })`)
check('the graph shows the real tasks and what waits for what', graph.nodes === snap.tasks.length && graph.done === snap.tasks.length && graph.edges > 0 && graph.fits, JSON.stringify(graph))
const id = JSON.stringify(project.id)
const term = await app.evaluate(`(async () => {
  let text = ''; const off = window.ventriee.onTermData((d) => { text += d.data })
  const t = await window.ventriee.termOpen(${id}, 100, 30); const tid = typeof t === 'string' ? t : t.id
  await new Promise((r) => setTimeout(r, 2500))
  await window.ventriee.termWrite(tid, 'node -p "40+2+String.fromCharCode(33)"\\r')
  for (let i = 0; i < 40 && !text.includes('42!'); i++) await new Promise((r) => setTimeout(r, 250))
  await window.ventriee.termClose(tid); off?.(); return text.includes('42!')
})()`).catch((e) => String(e.message).slice(0, 200))
check('the terminal runs a command', term === true, term === true ? '' : String(term))
const edit = await app.evaluate(`(async () => {
  const f = await window.ventriee.filesRead(${id}, 'slug.js')
  await window.ventriee.filesSave(${id}, { ...f, text: f.text + '// edited by the owner\\n' })
  const again = await window.ventriee.filesRead(${id}, 'slug.js')
  const stale = await window.ventriee.filesSave(${id}, { ...f, text: 'overwritten' }).then(() => 'saved', () => 'refused')
  const git = await window.ventriee.gitStatus(${id})
  return { edited: again.text.includes('edited by the owner'), stale, git: JSON.stringify(git).includes('slug.js') }
})()`).catch((e) => ({ error: String(e.message).slice(0, 300) }))
check('a file can be read and changed', edit.edited === true, edit.error)
check('a save over a newer version is refused', edit.stale === 'refused')
check('Git shows the change', edit.git === true)
const page = await freePort()
const site = createServer((_q, r) => { r.setHeader('content-type', 'text/html'); r.end('<h1 id=t>Textkit</h1><button onclick="t.textContent=\'Clicked\'">go</button>') }).listen(page, '127.0.0.1')
const run = await call(`browserRun(${JSON.stringify(`goto http://127.0.0.1:${page}\nclick button\nexpect #t contains Clicked`)})`).catch((e) => ({ ok: false, error: String(e.message).slice(0, 200) }))
site.close()
check('the test browser opens a page, clicks and checks', run.ok === true, run.ok ? '' : JSON.stringify(run).slice(0, 300))
check('no console errors', !app.errors.length, app.errors.slice(0, 2).join(' | ').slice(0, 200))

app.ws.close(); killApp(app.child)
await sleep(800)
console.log(results.every(Boolean) ? 'CONDUCTOR CHECK PASSED' : 'CONDUCTOR CHECK FAILED')
process.exit(results.every(Boolean) ? 0 : 1)

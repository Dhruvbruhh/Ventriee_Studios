/**
 * A real client website from one owner's message, on the real app: Groq plans (with
 * GROQ_API_KEY set), free OpenCode models build, in an empty folder the way an owner starts.
 * Only free models may run; anything else aborts. Leaves the site and a run report behind for
 * a person to look at, because "is it good" is not something a script can say.
 *
 * Run: node scripts/checks/website-live.mjs   (then `npm run build`: this leaves a test build in out/)
 */
import { mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, killApp, launchApp, sleep, freePort, timed, ended } from '../lib/app.mjs'
import { account, testAuth } from '../lib/test-auth.mjs'

const BRIEF = `Make a website for our hotel, Palm House, in Assagao, Goa. It is a restored 1920s Portuguese villa with 9 rooms, a pool and a garden restaurant. We want people to book directly with us instead of through booking sites.

Rooms: Garden Room (4 of them, 6,500 rupees a night), Verandah Room (3, 8,500), Palm Suite (2, 13,000). Breakfast is included. Check-in 2 pm, check-out 11 am.

We need: home, rooms, restaurant, gallery, about, contact. A booking request form with dates, room, guests, name, phone and email: it should check the dates make sense and show the total price for the stay. We have no photos yet, so make it look good without them. Most guests look on their phone. Phone +91 98220 00000, email stay@palmhouse.example, address 14 Mazal Vaddo, Assagao, Goa 403507.

It should feel warm and calm, not like a template.`

const userData = mkdtempSync(join(tmpdir(), 'ventriee-site-'))
const workspace = mkdtempSync(join(tmpdir(), 'ventriee-site-ws-'))
const auth = await testAuth(await freePort())
auth.buildFor()
const port = await freePort()
const child = launchApp({ port, userData, env: auth.env })
process.on('exit', () => killApp(child))
const app = await connect(port)
await sleep(2500)
// A CDP call that never answers once hung this watcher for 40 min after the run ended.
const call = (expr, ms = 120_000) => timed(app.evaluate(`window.ventriee.${expr}`), ms, expr.split('(')[0])
await call(`authSignIn(${JSON.stringify(account)})`)
await call(`saveSettings({ onboardingSeen: true, clarifyBrief: false, orchestratorEngine: 'cli-opencode', orchestratorModel: 'opencode/muse-ember-1.1-free', plannerEngine: 'cli-opencode', plannerModel: 'opencode/muse-ember-1.1-free', modelProfiles: { 'cli-claude::': { availability: 'unavailable' }, 'cli-codex::': { availability: 'unavailable' }, 'cli-gemini::': { availability: 'unavailable' } } })`)
const project = await call(`createProject({ name: 'Palm House', path: ${JSON.stringify(workspace)}, description: '' })`)
await call(`selectProject(${JSON.stringify(project.id)})`)
await call(`modelsDiscover(${JSON.stringify(project.id)})`).catch(() => [])
const started = Date.now()
await call(`startRun({ projectId: ${JSON.stringify(project.id)}, profile: 'website', instruction: ${JSON.stringify(BRIEF)} })`)
let snap, last = '', misses = 0
const end = Date.now() + 150 * 60_000
do {
  await sleep(3000)
  try { snap = await call('snapshot()', 30_000); misses = 0 } catch (e) { if (++misses >= 5) throw e; console.log(`snapshot: ${e.message}`); continue }
  const other = snap.sessions.find((s) => s.engine !== 'api-groq' && !(s.engine === 'cli-opencode' && /-free$/.test(s.model)))
  if (other) { killApp(child); throw new Error(`Aborted: ${other.engine} ${other.model} started, which is not a free model`) }
  const line = snap.tasks.map((t) => `${t.status}:${t.attempts}`).join(' ')
  if (line !== last) { last = line; console.log(`[${Math.round((Date.now() - started) / 60_000)} min] ${line}`) }
} while (!(snap && ended(snap)) && Date.now() < end)
await sleep(2000)
snap = await call('snapshot()', 30_000)
const files = []
const walk = (dir, base = '') => { for (const e of readdirSync(dir)) { if (/^(node_modules|\.git|\.ventriee|graphify-out|\.next|dist)$/.test(e)) continue; const p = join(dir, e), r = `${base}${e}`; if (statSync(p).isDirectory()) walk(p, `${r}/`); else files.push(`${r} ${statSync(p).size}`) } }
walk(workspace)
writeFileSync('artifacts/website-run.json', JSON.stringify({ workspace, userData, minutes: (Date.now() - started) / 60_000, snap, files }, null, 1))
console.log(`took ${Math.round((Date.now() - started) / 60_000)} min, workspace ${workspace}`)
for (const a of snap.agents) console.log(`agent ${a.name}, ${a.title} [${a.role}] ${a.charter?.origin ?? ''}`)
for (const t of snap.tasks) console.log(`${t.status} ${t.title} [${t.role}]${t.verify ? ' verify' : ''}${t.parentId ? ' added' : ''} tries ${t.attempts} <- ${t.dependsOn.length}${t.status === 'done' ? '' : `\n   ${t.review.slice(0, 400)}`}`)
for (const e of snap.events.filter((e) => e.type === 'error')) console.log(`error: ${e.message.slice(0, 300)}`)
console.log(snap.messages.at(-1)?.content.slice(0, 2500))
console.log(files.join('\n'))
const preview = await call(`previewStart(${JSON.stringify(project.id)})`).catch((e) => ({ error: e.message }))
await sleep(15_000)
console.log('preview:', JSON.stringify(preview).slice(0, 500))
await timed(app.screenshot('website-in-app.png'), 30_000, 'screenshot').catch(() => {})
console.log('console errors:', app.errors.slice(0, 3).join(' | ').slice(0, 400) || 'none')
app.ws.close(); killApp(child)
await sleep(800)
const ok = snap.tasks.length > 0 && snap.tasks.every((t) => t.status === 'done') && !(snap.jobs ?? []).some((j) => j.status !== 'done')
console.log(ok ? 'PASS' : 'FAIL')
process.exit(ok ? 0 : 1)

/**
 * Project preparation in the real app: idea -> requirements -> stack recommendation ->
 * owner override -> approval (architecture.md + spec.json written) -> official docs checked.
 * No model is called. skills.sh install is left to tests/skills-live.test.ts (LIVE_SKILLS=1),
 * because it downloads a CLI and clones from GitHub.
 *
 * Run: node scripts/checks/prepare-check.mjs   (then `npm run build`: this leaves a test build in out/)
 */
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, killApp, launchApp, sleep, freePort } from '../lib/app.mjs'
import { account, testAuth } from '../lib/test-auth.mjs'

const IDEA = 'A gym management app for members on iPhone and Android, with class booking, monthly subscriptions paid by card, and an AI coach. Owners manage it on the web.'

const userData = mkdtempSync(join(tmpdir(), 'ventriee-prep-'))
const workspace = mkdtempSync(join(tmpdir(), 'ventriee-prep-ws-'))
const auth = await testAuth(await freePort())
auth.buildFor()
const port = await freePort()
const child = launchApp({ port, userData, env: auth.env })
process.on('exit', () => killApp(child))
const app = await connect(port)
await sleep(2500)
const call = (expr) => app.evaluate(`window.ventriee.${expr}`)
const fail = (msg) => { console.error(`FAIL ${msg}`); process.exit(1) }

await call(`authSignIn(${JSON.stringify(account)})`)
const project = await call(`createProject({ name: 'Gym', path: ${JSON.stringify(workspace)}, description: '' })`)
const id = JSON.stringify(project.id)

let s = await call(`prepAnalyze({ projectId: ${id}, idea: ${JSON.stringify(IDEA)} })`)
const layers = s.recommendation.layers.map((l) => `${l.layer}=${l.pick.name}`)
console.log(`spec: ${s.spec.category}; platforms ${s.spec.platforms.join(', ')}; capabilities ${s.spec.capabilities.join(', ')}`)
console.log(`stack: ${layers.join(' | ')}`)
if (!s.spec.platforms.length || !layers.length) fail('no spec or no stack')

const swap = s.recommendation.layers.find((l) => l.alternatives.length)
if (swap) {
  const want = swap.alternatives[0].id
  s = await call(`prepChoose({ projectId: ${id}, layer: ${JSON.stringify(swap.layer)}, optionId: ${JSON.stringify(want)} })`)
  const kept = s.recommendation.layers.find((l) => l.layer === swap.layer)?.pick.id === want
  console.log(`override ${swap.layer} -> ${want}: ${kept ? 'kept' : 'LOST'}`)
  if (!kept) fail('override not kept')
}

s = await call(`prepApprove(${id})`)
const dir = join(workspace, 'docs', 'ventriee')
const arch = join(dir, 'architecture.md')
console.log(`approved: ${Boolean(s.approvedAt)}; architecture.md ${existsSync(arch) ? `${readFileSync(arch, 'utf8').length} chars` : 'MISSING'}; spec.json ${existsSync(join(dir, 'spec.json')) ? 'written' : 'MISSING'}`)
if (!s.approvedAt || !existsSync(arch)) fail('approval did not write architecture.md')

s = await call(`prepCheckResources(${id})`)
console.log(`docs reachable: ${s.resources.filter((r) => r.status === 'ok').length}/${s.resources.length}`)
if (!s.resources.length) fail('no resources')

const again = await call(`prepGet(${id})`)
if (!again?.approvedAt) fail('state not persisted')
console.log('PASS')
process.exit(0)

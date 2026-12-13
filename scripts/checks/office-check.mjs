/**
 * Visual check for the office floor.
 * Creates a project (14 workers), screenshots the office, clicks a desk,
 * then forces real agent statuses through IPC to prove the state mapping.
 *
 * Run: node scripts/checks/office-check.mjs
 */
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, killApp, launchApp, sleep, freePort } from '../lib/app.mjs'

const PORT = await freePort()
const userData = mkdtempSync(join(tmpdir(), 'ventriee-office-'))
const workspace = mkdtempSync(join(tmpdir(), 'ventriee-office-ws-'))
mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })

const child = launchApp({ port: PORT, userData })
const app = await connect(PORT)
const { evaluate, screenshot, errors } = app
await sleep(2000)

const project = await evaluate(`window.ventriee.createProject({
  name: 'Office check',
  path: ${JSON.stringify(workspace)},
  description: 'Office floor visual verification.'
})`)
await evaluate(`window.ventriee.selectProject(${JSON.stringify(project.id)})`)
await sleep(3500)

const floor = await evaluate(`(() => {
  const boxes = [...document.querySelectorAll('.office-scene .worker-head')].map((e) => e.getBoundingClientRect())
  return { workers: boxes.length, visible: boxes.filter((b) => b.width > 10 && b.top >= 0 && b.bottom <= innerHeight).length }
})()`)
console.log('floor:', JSON.stringify(floor))
await screenshot('office-idle.png')

// Click a worker's face through the real input pipeline, so anything covering it would show up.
const face = await evaluate(`(() => { const r = document.querySelector('.worker-head').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } })()`)
for (const type of ['mousePressed', 'mouseReleased']) await app.send('Input.dispatchMouseEvent', { type, ...face, button: 'left', clickCount: 1 })
await sleep(400)
const clicked = await evaluate(`document.querySelector('.drawer-name')?.textContent ?? null`)
console.log('desk click opened the inspector:', JSON.stringify(clicked))
if (clicked) {
  await sleep(350)
  await screenshot('office-inspector.png')
}
// Close via the drawer's own close button (the Escape handler depends on
// window focus, which the CDP input call does not always have).
await evaluate(`document.querySelector('.drawer-close')?.click()`)
await sleep(600)

// Force real statuses: one working, one error, one paused.
const workers = await evaluate(`window.ventriee.snapshot()`)
const [w1, w2, w3] = workers.agents
await evaluate(`window.ventriee.updateAgent(${JSON.stringify(w1.id)}, { status: 'working', currentTaskId: null })`)
await evaluate(`window.ventriee.updateAgent(${JSON.stringify(w2.id)}, { status: 'error', lastError: 'Simulated failure for visual check' })`)
await evaluate(`window.ventriee.updateAgent(${JSON.stringify(w3.id)}, { status: 'paused' })`)
await sleep(3500)
await evaluate(`window.ventriee.selectProject(${JSON.stringify(project.id)})`)
await sleep(2500)
await screenshot('office-states.png')

const summary = await evaluate(`({
  typing: document.querySelectorAll('.worker.is-typing').length,
  needsYou: document.querySelectorAll('.worker.is-error .worker-mark').length,
  legend: document.querySelectorAll('.office-legend .legend-item').length,
  drawerClosed: !document.querySelector('.drawer')
})`)
console.log('summary:', JSON.stringify(summary))
console.log('console errors:', errors.length ? errors.slice(0, 5) : 'none')

const ok = floor.workers > 0 && floor.visible === floor.workers && clicked && summary.typing && summary.needsYou && summary.legend === 4 && summary.drawerClosed && !errors.length
console.log(ok ? 'OFFICE CHECK PASSED' : 'OFFICE CHECK FAILED')

app.ws.close()
killApp(child)
await sleep(1000)
process.exit(ok ? 0 : 1)

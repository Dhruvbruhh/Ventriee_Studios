/** R30 visual check: chat page under autopilot, Build page, Compliance and Media pages. */
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, killApp, launchApp, sleep, freePort } from '../lib/app.mjs'

const PORT = await freePort()
const userData = mkdtempSync(join(tmpdir(), 'ventriee-r30-'))
const workspace = mkdtempSync(join(tmpdir(), 'ventriee-r30-ws-'))
mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })

const child = launchApp({ port: PORT, userData })
const app = await connect(PORT)
const { evaluate, screenshot, errors } = app
await sleep(1800)

// Every non-auth IPC channel requires a real Supabase session, so this harness needs one.
// Sign in once in the window it opens, or point it at a profile that is already signed in.
const session = await evaluate(`window.ventriee.authStatus()`)
if (!session) {
  console.log('AUTH REQUIRED: sign in to the studio window that just opened, then re-run. Nothing was checked.')
  app.ws.close()
  killApp(child)
  process.exit(2)
}

const project = await evaluate(`window.ventriee.createProject({ name: 'R30 check', path: ${JSON.stringify(workspace)}, description: 'Visual check of the chat page, Build, Compliance and Media.' })`)
await evaluate(`window.ventriee.selectProject(${JSON.stringify(project.id)})`)
await sleep(1500)
await evaluate(`window.ventriee.saveSettings({ autopilot: true, onboardingSeen: true, simpleMode: false })`)
await sleep(900)

const chat = await evaluate(`({
  solo: Boolean(document.querySelector('.plan.solo')),
  aside: Boolean(document.querySelector('.plan-side')),
  stage: document.querySelector('.stage-line')?.innerText ?? '',
  stagesBar: Boolean(document.querySelector('.stages'))
})`)
console.log('chat under autopilot:', JSON.stringify(chat))
await screenshot('r30-chat-autopilot.png')

await evaluate(`window.ventriee.saveSettings({ autopilot: false })`)
await sleep(900)
const manual = await evaluate(`({
  solo: Boolean(document.querySelector('.plan.solo')),
  aside: Boolean(document.querySelector('.plan-side')),
  stagesBar: Boolean(document.querySelector('.stages'))
})`)
console.log('chat with autopilot off:', JSON.stringify(manual))
await screenshot('r30-chat-manual.png')

// All pages -> Build / Compliance / Media
const openPage = async (label) => {
  await evaluate(`document.querySelector('.dock-bar .dock-item[aria-label="All pages"]').click()`)
  await sleep(400)
  await evaluate(`[...document.querySelectorAll('.launcher-item')].find((b) => b.textContent.trim() === ${JSON.stringify(label)})?.click()`)
  await sleep(1800)
  return evaluate(`({ title: document.querySelector('.modal-title')?.innerText ?? '', height: document.querySelector('.modal')?.getBoundingClientRect().height ?? 0, fits: (document.querySelector('.modal')?.scrollHeight ?? 0) <= (document.querySelector('.modal')?.clientHeight ?? 1) })`)
}
console.log('build page:', JSON.stringify(await openPage('Build')))
await screenshot('r30-build.png')
await evaluate(`document.querySelector('.modal .icon-btn[aria-label="Close"]')?.click()`)
await sleep(400)
console.log('compliance page:', JSON.stringify(await openPage('Compliance')))
await screenshot('r30-compliance.png')
await evaluate(`document.querySelector('.modal .icon-btn[aria-label="Close"]')?.click()`)
await sleep(400)
console.log('media page:', JSON.stringify(await openPage('Media')))
await screenshot('r30-media.png')

console.log('console errors:', errors.length ? errors.slice(0, 3) : 'none')
app.ws.close()
killApp(child)
await sleep(800)
process.exit(0)

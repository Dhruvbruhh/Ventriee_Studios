/**
 * Uses the app the way someone who cannot prompt would: a new profile, one tap or one rough sentence, tapped answers,
 * then a build, a failure and a change. The AI and the sign-in are stand-ins on this computer, so it costs nothing.
 * Builds into artifacts/, so an app running from out/ is left alone. Needs a free port 1234 (LM Studio's).
 */
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { connect, freePort, killApp, launchApp, sleep } from '../lib/app.mjs'
import { account, testAuth } from '../lib/test-auth.mjs'

let failed = 0
const check = (name, ok, detail = '') => { if (!ok) failed += 1; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`) }

const BRIEF = '## Objective\nA website where people can see your gym, its class times and prices, and ask to join.\n\n## Requirements\n- Works on phones\n\n## Features\n- Class times for every day\n- Prices for each membership\n- A form to join\n- A map and phone number\n\n## Technology Stack\n- Static HTML'
const PAGE = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>Iron Gym</title></head><body><h1>Iron Gym</h1>${'<p>Open every day from 6 am to 10 pm. Strength, yoga and boxing classes with trainers who know your name.</p>'.repeat(6)}<a href="tel:100">Call us</a></body></html>`
const PLAN = { summary: 'Gym website', tasks: [
  { key: 't1', title: 'Make the home page', description: 'Home page in index.html', acceptance: 'index.html exists', role: 'frontend', phase: 'build', dependsOn: [] },
  { key: 't2', title: 'Write the class times', description: 'Class times in docs/classes.md', acceptance: 'docs/classes.md exists', role: 'frontend', phase: 'build', dependsOn: ['t1'] }
] }
const seen = { briefs: [], clarify: 0 }
let broken = false
const stub = createServer((req, res) => {
  if (req.url?.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'stub-coder-7b' }] }))
  let body = ''
  req.on('data', (d) => (body += d)).on('end', async () => {
    const text = (JSON.parse(body || '{}').messages ?? []).map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n')
    let reply = 'You want a website for your gym. I am starting on it now.'
    if (/Reply with exactly one word/.test(text)) reply = /buttons green/.test(text) ? 'fix' : 'prototype'
    else if (/check this brief for missing requirements/.test(text)) {
      seen.clarify += 1
      reply = JSON.stringify({ questions: [
        { question: 'How should people join?', options: ['Fill in a form', 'Call you', 'WhatsApp'], default: 'Fill in a form' },
        { question: 'Do you want to show prices?', options: ['Yes', 'No'], default: 'Yes' }
      ] })
    } else if (/Write the development brief|Brief to improve/.test(text)) {
      seen.briefs.push(text)
      if (broken) { res.writeHead(429); return res.end('{"error":{"message":"HTTP 429 too many requests"}}') }
      await sleep(1500)
      reply = BRIEF
    } else if (/Respond with JSON only/.test(text) && /"tasks"/.test(text)) reply = JSON.stringify(PLAN)
    else if (/=== FILE:/.test(text)) {
      await sleep(2500)
      const path = /classes\.md/.test(text.split('Acceptance')[1] ?? '') ? 'docs/classes.md' : 'index.html'
      reply = `=== FILE: ${path} ===\n${PAGE}\n=== END FILE ===\nWrote ${path}.`
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
})
await new Promise((ok, fail) => { stub.once('error', fail); stub.listen(1234, '127.0.0.1', ok) })

const out = join(process.cwd(), 'artifacts', 'beginner-out')
const authPort = await freePort()
const auth = await testAuth(authPort)
execFileSync('npx', ['electron-vite', 'build', '--outDir', `"${out}"`], { stdio: 'pipe', shell: true, env: { ...process.env, VITE_SUPABASE_URL: `https://127.0.0.1:${authPort}`, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' } })
const port = await freePort()
// Without the real coding tools on PATH the work can only go to the stand-in, never to somebody's allowance.
const tools = ['opencode', 'codex', 'claude', 'gemini', 'ollama', 'freebuff']
const PATH = (process.env.PATH ?? process.env.Path ?? '').split(delimiter).filter((d) => d && !tools.some((t) => ['', '.cmd', '.exe'].some((e) => existsSync(join(d, t + e))))).join(delimiter)
process.env.PATH = PATH // case-insensitive on Windows, so no second Path is left behind
const child = launchApp({ port, userData: mkdtempSync(join(tmpdir(), 'ventriee-beginner-')), env: auth.env, entry: join(out, 'main', 'index.js') })
process.on('exit', () => killApp(child))
const app = await connect(port)
const ev = (e) => app.evaluate(e)
const until = async (e, ms = 30_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) if (await ev(e).catch(() => false)) return true; return false }
const says = (t, ms) => until(`document.body.innerText.includes(${JSON.stringify(t)})`, ms)
const click = (t) => ev(`(() => { const b = [...document.querySelectorAll('button')].filter((x) => !x.disabled && x.offsetParent && x.textContent.trim().startsWith(${JSON.stringify(t)})).at(-1); b?.click(); return Boolean(b) })()`)
const type = (t) => ev(`(() => { const b = document.getElementById('owner-input'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(b, ${JSON.stringify(t)}); b.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
const shot = async (n) => { await sleep(500); await app.screenshot(`beginner-${n}.png`) }
const project = () => ev('window.ventriee.snapshot().then((s) => s.projects.find((p) => p.id === s.activeProjectId) ?? null)')
const made = []

try {
  await sleep(1500)
  await ev(`window.ventriee.authSignIn(${JSON.stringify(account)})`)
  await ev('location.reload()').catch(() => {})
  check('a new install opens in Simple mode', await says('What would you like to build?'))
  check('setup walks through the key first', await says('Create API Key'))
  await shot('1-setup')
  await ev(`window.ventriee.saveSettings({ onboardingSeen: true, plannerEngine: 'api-lmstudio', plannerModel: 'stub-coder-7b', orchestratorEngine: 'api-lmstudio', orchestratorModel: 'stub-coder-7b', groqConductor: false, projectDocs: false, researchUrls: false, promptImprove: false, resourceIntel: false, requireDeployApproval: false })`)
  await sleep(800)
  await click('Gym')
  check('a tapped starter fills the box', /my gym/.test(await ev(`document.getElementById('owner-input').value`)))
  await shot('2-home')

  await type('can u make website for my gym?')
  await sleep(200)
  await click('Send')
  check('a rough message is taken as an order and asked about', await says('How should people join?', 60_000))
  const first = await project()
  if (first) made.push(first.path)
  await app.send('Emulation.setDeviceMetricsOverride', { width: 400, height: 800, deviceScaleFactor: 1, mobile: false })
  await shot('3-questions-narrow')
  check('the questions fit a narrow window', await ev('document.documentElement.scrollWidth <= innerWidth && document.querySelector(".simple").scrollWidth <= document.querySelector(".simple").clientWidth'))
  await app.send('Emulation.clearDeviceMetricsOverride')
  check('it got its own project and folder', first?.name === 'Website for my gym' && existsSync(first.path), first?.path)
  await shot('3-questions')
  await click('WhatsApp')
  await sleep(200)
  await shot('4-answered')
  await click('Continue')
  check('it says it is planning', await says('Planning your project', 5000))
  check('it builds', await says('Building your project', 60_000))
  await shot('5-building')
  check('the tapped answer reached the brief', /How should people join\?\nWhatsApp/.test(seen.briefs[0] ?? ''))
  check('the questions were asked once', seen.clarify === 1, `${seen.clarify}`)
  check('it finishes', await says('All done', 90_000), await ev(`document.querySelector('.simple-progress h1')?.textContent`))
  // Needs the internet: the skills come from their makers' repositories.
  const skills = await ev('window.ventriee.snapshot().then((s) => s.skills.map((x) => x.id))')
  check('it found skills by itself', skills.includes('frontend-design') && skills.includes('seo'), skills.join(', '))
  check('the owner reads what they got', await says('Class times for every day', 3000))
  await shot('6-done')
  // The same screens on a narrow window and in the light theme.
  const fits = () => ev('document.documentElement.scrollWidth <= innerWidth && document.querySelector(".simple").scrollWidth <= document.querySelector(".simple").clientWidth')
  await app.send('Emulation.setDeviceMetricsOverride', { width: 400, height: 800, deviceScaleFactor: 1, mobile: false })
  await shot('6-done-narrow')
  check('the finished screen fits a narrow window', await fits())
  await app.send('Emulation.clearDeviceMetricsOverride')
  await ev(`window.ventriee.saveSettings({ theme: 'light' })`)
  await shot('6-done-light')
  check('a change can be asked for after the build', await ev(`Boolean(document.getElementById('owner-input'))`))

  await type('make the buttons green')
  await sleep(200)
  await click('Send')
  check('a change starts work in the same project', await until(`document.querySelector('.simple-progress h1')?.textContent.startsWith('Building')`, 40_000) && /make the buttons green/.test(seen.briefs.at(-1)) && (await project())?.path === first?.path)
  check('only the steps of the change are counted', await says('0 of 2 steps done', 3000))
  check('no questions for a small change', seen.clarify === 1, `${seen.clarify}`)
  await shot('6b-change')
  await ev('window.ventriee.snapshot().then((s) => window.ventriee.stopRun(s.activeProjectId))').catch(() => {})

  await click('New idea')
  broken = true
  await type('mujhe apni dukaan ke liye website chahiye')
  await sleep(200)
  await click('Send')
  await says('How should people join?', 60_000)
  const second = await project()
  if (second && second.path !== first?.path) made.push(second.path)
  check('a new idea never lands in the old project', Boolean(second) && second.path !== first?.path, second?.path)
  await click('Decide everything for me')
  check('a failure says what to do next', await says('Wait a few minutes, then try again', 60_000))
  await shot('7-failure')
  broken = false
  await click('Try again')
  check('trying again goes on without asking twice', await says('Building your project', 60_000) && seen.clarify === 2, `${seen.clarify}`)

  const words = await ev(`document.querySelector('.simple').innerText`)
  check('no engine or stack talk on screen', !/\b(engine|stack|architecture|orchestrator|framework)\b/i.test(words), /\b(engine|stack|architecture|orchestrator|framework)\b/i.exec(words)?.[0])
  await ev('window.ventriee.snapshot().then((s) => window.ventriee.stopRun(s.activeProjectId))').catch(() => {})
} finally {
  app.ws.close(); killApp(child); auth.close(); stub.close()
  await sleep(2500)
  // Only the folders this check made, each inside the studio's own projects folder.
  for (const path of made) if (path.startsWith(join(homedir(), 'Ventriee Projects'))) try { rmSync(path, { recursive: true, force: true }) } catch (e) { console.log(`left behind: ${path} (${e.message})`) }
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)

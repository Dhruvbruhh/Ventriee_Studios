import { BrowserWindow, dialog, session } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BROWSER_BUSY, isLocalHost, parseSteps, showsText, type BrowserStep } from './browserSteps'
import type { BrowserLog, BrowserRunResult, BrowserStepResult } from '../../shared/types'

/** A page that is still drawing gets this long before a step says something is missing. */
const APPEAR_MS = 5000
const LOG_LIMIT = 300

/** A separate, sandboxed browser window whose tabs scripts drive while the owner watches. */
export class BrowserAutomation {
  /** Open tabs in creation order; exactly one is visible (the active one). */
  private tabs: BrowserWindow[] = []
  private active = 0
  private consoleLog: BrowserLog[] = []
  private networkLog: BrowserLog[] = []
  private hooked = false
  private busy = false
  /** Set per run: hidden windows, local addresses only. */
  private headless = false

  constructor(private shotDir: () => string, private downloadDir: () => string, private onEvent: (r: BrowserStepResult) => void, private partition = 'persist:ventriee-automation') {}

  private queue: Promise<void> = Promise.resolve()

  /**
   * Wait for the browser and get it clean: no tabs, logs, window size or sign-in left by the last user.
   * A review is several scripts long, so without a turn two reviews would read each other's pages.
   * Returns the call that hands it on.
   */
  async turn(): Promise<() => void> {
    let release!: () => void
    const mine = new Promise<void>((done) => { release = done })
    const before = this.queue
    this.queue = before.then(() => mine)
    await before
    for (const t of this.tabs.splice(0)) if (!t.isDestroyed()) t.destroy()
    this.active = 0
    this.consoleLog = []
    this.networkLog = []
    await session.fromPartition(this.partition).clearStorageData().catch(() => undefined)
    return release
  }

  logs() {
    const win = this.tabs[this.active]
    return { console: this.consoleLog.slice(-LOG_LIMIT), network: this.networkLog.slice(-LOG_LIMIT), url: win && !win.isDestroyed() ? win.webContents.getURL() : '' }
  }

  close() {
    for (const t of this.tabs) if (!t.isDestroyed()) t.close()
    this.tabs = []
    this.active = 0
  }

  private push(list: BrowserLog[], entry: BrowserLog) {
    list.push(entry)
    if (list.length > LOG_LIMIT * 2) list.splice(0, list.length - LOG_LIMIT)
  }

  private activeWin(): BrowserWindow | null {
    const win = this.tabs[this.active]
    return win && !win.isDestroyed() ? win : null
  }

  /** The active tab, creating the first one on demand. */
  private window(): BrowserWindow {
    const cur = this.activeWin()
    if (cur) return cur
    const ses = session.fromPartition(this.partition)
    if (!this.hooked) {
      this.hooked = true
      ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
      ses.webRequest.onCompleted({ urls: ['*://*/*'] }, (d) => this.push(this.networkLog, { at: Date.now(), level: d.statusCode >= 400 ? 'error' : 'info', text: `${d.method} ${d.statusCode} ${d.url}` }))
      ses.webRequest.onErrorOccurred({ urls: ['*://*/*'] }, (d) => this.push(this.networkLog, { at: Date.now(), level: 'error', text: `${d.method} ${d.error} ${d.url}` }))
      ses.on('will-download', (_e, item) => {
        mkdirSync(this.downloadDir(), { recursive: true })
        const target = join(this.downloadDir(), item.getFilename().replace(/[\\/:*?"<>|]+/g, '_'))
        item.setSavePath(target)
        item.once('done', (_ev, state) => this.push(this.consoleLog, { at: Date.now(), level: state === 'completed' ? 'info' : 'error', text: `Download ${state}: ${target}` }))
      })
    }
    const win = new BrowserWindow({
      width: 1280, height: 820, title: 'Ventriee browser', autoHideMenuBar: true, show: false,
      webPreferences: { partition: this.partition, backgroundThrottling: false, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false }
    })
    // target=_blank / window.open become a new tab instead of navigating the current one.
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) this.openTab(url)
      return { action: 'deny' }
    })
    win.webContents.on('will-navigate', (e, url) => { if (!/^https?:/i.test(url)) e.preventDefault() })
    win.webContents.on('console-message', (e) => !e.message.startsWith('Electron Security Warning') && this.push(this.consoleLog, { at: Date.now(), level: e.level === 'error' ? 'error' : e.level === 'warning' ? 'warn' : 'info', text: e.message.slice(0, 2000) }))
    win.on('closed', () => {
      const i = this.tabs.indexOf(win)
      if (i !== -1) this.tabs.splice(i, 1)
      if (this.active >= this.tabs.length) this.active = Math.max(0, this.tabs.length - 1)
      // Keep exactly one window on screen until the studio closes the browser.
      const next = this.activeWin()
      if (next) this.reveal(next)
    })
    this.tabs.push(win)
    this.active = this.tabs.length - 1
    return win
  }

  /** A new tab behind the scenes; it becomes visible when a step targets it. */
  private openTab(url?: string): BrowserWindow {
    const prevActive = this.active
    const prev = this.activeWin()
    this.active = this.tabs.length // window() appends and selects the new tab
    const win = this.window()
    if (prev) this.reveal(prev) // the caller decides visibility; a link click should not steal focus
    this.active = prevActive
    if (url) void win.loadURL(url).catch(() => { /* step results report failures, not the open handler */ })
    return win
  }

  private show(win: BrowserWindow) {
    this.active = Math.max(0, this.tabs.indexOf(win))
    this.reveal(win)
  }

  private reveal(win: BrowserWindow) {
    if (this.headless) { if (win.isVisible()) win.hide() } else if (!win.isVisible()) win.show()
  }

  private js<T>(code: string): Promise<T> {
    return this.window().webContents.executeJavaScript(code, true) as Promise<T>
  }

  /** Ask the page until the answer is good or time is up; the last answer decides. */
  private async settled<T>(code: string, good: (value: T) => boolean): Promise<T> {
    for (const until = Date.now() + APPEAR_MS; ;) {
      // A click can load a new page under the question; ask again on the new one.
      const value = await this.js<T>(code).catch((error) => { if (Date.now() > until) throw error; return undefined as T })
      if ((value !== undefined && good(value)) || Date.now() > until) return value
      await new Promise((r) => setTimeout(r, 150))
    }
  }

  /** Run page-context JavaScript and return its value as JSON (read-only audits use this). */
  async evaluate(code: string): Promise<string> {
    const value = await this.js<unknown>(`JSON.stringify(${code})`)
    return typeof value === 'string' ? value : 'null'
  }

  private async approve(host: string, approved: Set<string>, action: string) {
    if (isLocalHost(host) || approved.has(host)) return
    // A hidden run has nobody to answer the dialog.
    if (this.headless) throw new Error(`Headless runs only ${action} on local addresses, not ${host}`)
    const win = this.window()
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Allow on this site', 'Stop'], defaultId: 1, cancelId: 1,
      message: `Let the automated browser ${action} on ${host}?`,
      detail: 'Clicking and typing on a real website can submit forms, buy things or change an account. Local addresses never ask.'
    })
    if (response !== 0) throw new Error(`Stopped: not allowed to ${action} on ${host}`)
    approved.add(host)
  }

  private async step(s: BrowserStep, approved: Set<string>): Promise<{ output: string; image?: string }> {
    const win = this.window()
    const wc = win.webContents
    const host = () => { try { return new URL(wc.getURL()).hostname } catch { return '' } }
    const sel = (selector: string) => JSON.stringify(selector)
    switch (s.action) {
      case 'goto': {
        let status = 0
        const onNavigate = (_e: unknown, _url: string, code: number) => { status = code }
        wc.on('did-navigate', onNavigate)
        try {
          await wc.loadURL(s.url).catch((e: Error) => { if (!/ERR_ABORTED/.test(e.message)) throw new Error(`Could not open ${s.url}: ${e.message}`) })
        } finally {
          wc.off('did-navigate', onNavigate)
        }
        if (status >= 400) throw new Error(`${wc.getURL()} answered HTTP ${status}`)
        return { output: `Opened ${wc.getURL()} — "${wc.getTitle()}"${status ? ` (HTTP ${status})` : ''}` }
      }
      case 'click': {
        await this.approve(host(), approved, 'click')
        const found = await this.settled<string>(`(() => { const el = document.querySelector(${sel(s.selector)}); if (!el) return ''; if (el.disabled) return 'disabled'; el.scrollIntoView({ block: 'center' }); el.click(); return 'ok' })()`, (v) => v === 'ok')
        if (found !== 'ok') throw new Error(found ? `${s.selector} is disabled` : `Nothing matches ${s.selector}`)
        await new Promise((r) => setTimeout(r, 300))
        return { output: `Clicked ${s.selector}` }
      }
      case 'type': {
        await this.approve(host(), approved, 'type')
        const ok = await this.settled<boolean>(`(() => { const el = document.querySelector(${sel(s.selector)}); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.focus(); if (el.select) el.select(); else document.execCommand('selectAll'); return true })()`, Boolean)
        if (!ok) throw new Error(`Nothing matches ${s.selector}`)
        await wc.insertText(s.text)
        return { output: `Typed ${s.text.length} characters into ${s.selector}` }
      }
      case 'press': {
        await this.approve(host(), approved, 'press keys')
        const keyCode = s.key === 'Space' ? ' ' : s.key
        wc.sendInputEvent({ type: 'keyDown', keyCode })
        if (keyCode.length === 1 || keyCode === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: keyCode === 'Enter' ? '\r' : keyCode })
        wc.sendInputEvent({ type: 'keyUp', keyCode })
        await new Promise((r) => setTimeout(r, 300))
        return { output: `Pressed ${s.key}` }
      }
      case 'wait':
        await new Promise((r) => setTimeout(r, s.ms))
        return { output: `Waited ${s.ms} ms` }
      case 'waitfor': {
        const until = Date.now() + 10_000
        while (Date.now() < until) {
          if (await this.js<boolean>(`!!document.querySelector(${sel(s.selector)})`)) return { output: `Found ${s.selector}` }
          await new Promise((r) => setTimeout(r, 200))
        }
        throw new Error(`${s.selector} did not appear within 10 s`)
      }
      case 'scroll':
        await this.js(`window.scrollTo(0, ${s.to === 'top' ? 0 : s.to === 'bottom' ? 'document.documentElement.scrollHeight' : Number(s.to)})`)
        return { output: `Scrolled to ${s.to}` }
      case 'screenshot': {
        const image = await wc.capturePage()
        mkdirSync(this.shotDir(), { recursive: true })
        const file = join(this.shotDir(), `${Date.now()}-${s.name}.png`)
        writeFileSync(file, image.toPNG())
        const preview = image.resize({ width: Math.min(640, image.getSize().width) }).toDataURL()
        return { output: `Saved ${file}`, image: preview }
      }
      case 'text': {
        const text = await this.js<string | null>(`(() => { const el = document.querySelector(${sel(s.selector)}); return el ? el.innerText : null })()`)
        if (text === null) throw new Error(`Nothing matches ${s.selector}`)
        return { output: text.trim().slice(0, 5000) }
      }
      case 'viewport':
        win.setContentSize(s.width, s.height)
        await new Promise((r) => setTimeout(r, 300))
        return { output: `Viewport ${s.width}×${s.height}` }
      case 'tab': {
        if (s.target === 'new') {
          const t = this.openTab('about:blank')
          this.show(t)
          return { output: `Opened tab ${this.active + 1}` }
        }
        if (s.target === 'close') {
          if (this.tabs.length < 2) throw new Error('The last tab cannot be closed')
          const n = this.active + 1
          // Splice synchronously: the next step must never land on a closing
          // window that still passes isDestroyed() during teardown.
          const win = this.activeWin()
          const i = this.tabs.indexOf(win!)
          this.tabs.splice(i, 1)
          this.active = Math.min(i, this.tabs.length - 1)
          const survivor = this.activeWin()
          if (survivor) this.reveal(survivor)
          win?.destroy() // the 'closed' handler finds no tab entry, so it is a no-op
          return { output: `Closed tab ${n}` }
        }
        const n = Number(s.target)
        const t = this.tabs[n - 1]
        if (!t || t.isDestroyed()) throw new Error(`No tab ${n} (open: ${this.tabs.length})`)
        this.show(t)
        return { output: `Switched to tab ${n} (${t.webContents.getURL() || 'empty'})` }
      }
      case 'expect': {
        const text = await this.settled<string[]>(`[...document.querySelectorAll(${sel(s.selector)})].slice(0, 300).map((el) => el.innerText ?? '')`, (v) => v.some((t) => showsText(t, s.text)))
        if (!text?.length) throw new Error(`Expected ${s.selector} to exist, but nothing matches`)
        // Any match will do: "a contains Book now" means one of the links, and the first is often "Skip to content".
        if (!text.some((t) => showsText(t, s.text))) throw new Error(`Expected ${s.selector} to contain "${s.text}", found ${text.map((t) => t.trim()).filter(Boolean).slice(0, 5).map((t) => `"${t.slice(0, 80)}"`).join(', ') || 'no text'}`)
        return { output: `${s.selector} contains "${s.text}"` }
      }
      case 'absent': {
        // What is left in a hidden dialog or a form field still reached the browser, so those count too.
        const found = await this.settled<boolean>(`(() => { const t = ${sel(s.text)}.toLowerCase(); return document.body.textContent.toLowerCase().includes(t) || [...document.querySelectorAll('input,textarea')].some((e) => e.value.toLowerCase().includes(t)) })()`, (v) => !v)
        if (found) throw new Error(`"${s.text}" must not be on the page, but it is`)
        return { output: `"${s.text}" is not on the page` }
      }
      case 'overflow': {
        // Sideways scroll on a phone or tablet is a layout bug: name the widest offenders.
        const out = await this.js<string>(`(() => {
          const vw = document.documentElement.clientWidth, sw = document.documentElement.scrollWidth
          if (sw <= vw + 1) return 'No horizontal overflow'
          const wide = [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > vw + 1)
            .slice(0, 5).map((el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : el.classList[0] ? '.' + el.classList[0] : ''))
          return 'Overflow: page is ' + sw + 'px wide in a ' + vw + 'px viewport' + (wide.length ? ' (' + wide.join(', ') + ')' : '')
        })()`)
        return { output: out }
      }
      case 'inspect': {
        const items = await this.js<string[]>(`(() => {
          const pick = (el) => el.id ? '#' + CSS.escape(el.id) : el.getAttribute('name') ? el.tagName.toLowerCase() + '[name="' + el.getAttribute('name') + '"]' : el.getAttribute('aria-label') ? el.tagName.toLowerCase() + '[aria-label="' + el.getAttribute('aria-label') + '"]' : el.tagName.toLowerCase()
          return [...document.querySelectorAll('a[href], button, input, select, textarea, [role=button]')].filter((el) => el.offsetParent !== null).slice(0, 60)
            .map((el) => pick(el) + '  ' + (el.innerText || el.value || el.placeholder || el.getAttribute('href') || '').trim().replace(/\\s+/g, ' ').slice(0, 60))
        })()`)
        return { output: items.join('\n') || 'No interactive elements found' }
      }
    }
  }

  /** Run a script; each step reports through onEvent as it finishes. */
  async run(script: string, input = '', opts: { headless?: boolean } = {}): Promise<BrowserRunResult> {
    const { steps, errors } = parseSteps(script, input)
    if (errors.length) return { ok: false, results: [], error: errors.join('\n') }
    if (!steps.length) return { ok: false, results: [], error: 'No steps to run' }
    if (this.busy) return { ok: false, results: [], error: BROWSER_BUSY }
    this.busy = true
    const approved = new Set<string>()
    const results: BrowserStepResult[] = []
    this.headless = !!opts.headless
    try {
      this.reveal(this.window())
      for (const s of steps) {
        const started = Date.now()
        try {
          const { output, image } = await this.step(s, approved)
          const r: BrowserStepResult = { line: s.line, action: s.action, ok: true, output, image, ms: Date.now() - started }
          results.push(r)
          this.onEvent(r)
        } catch (e) {
          const r: BrowserStepResult = { line: s.line, action: s.action, ok: false, output: e instanceof Error ? e.message : String(e), ms: Date.now() - started }
          results.push(r)
          this.onEvent(r)
          return { ok: false, results, error: `Line ${s.line} failed: ${r.output}` }
        }
      }
      return { ok: true, results }
    } finally {
      this.busy = false
    }
  }
}

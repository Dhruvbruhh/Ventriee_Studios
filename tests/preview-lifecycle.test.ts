import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '../src/shared/types'

const children = vi.hoisted(() => [] as any[])
vi.mock('node:child_process', async (real) => ({ ...await real<typeof import('node:child_process')>(), spawn: vi.fn(() => {
  const child = new EventEmitter() as any
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  children.push(child)
  return child
}) }))
import { framable, PreviewService } from '../src/main/preview/preview'

let root: string
let service: PreviewService
afterEach(() => {
  service?.unwatch('p')
  if (root) rmSync(root, { recursive: true, force: true })
  children.length = 0
})
function setup() {
  root = mkdtempSync(join(tmpdir(), 'ventriee-lifecycle-'))
  const project = { id: 'p', path: root } as Project
  service = new PreviewService(() => {})
  return project
}

it('lets the preview panel show a secured site, and keeps its other rules', () => {
  expect(framable({ 'X-Frame-Options': ['DENY'], 'content-security-policy': ["default-src 'self'; frame-ancestors 'none'; object-src 'none'"], 'x-content-type-options': ['nosniff'] }))
    .toEqual({ 'content-security-policy': ["default-src 'self'; object-src 'none'"], 'x-content-type-options': ['nosniff'] })
})

describe('preview lifecycle', () => {
  it('opens a static site by itself, follows it to the build folder, and serves nothing outside it', async () => {
    const project = setup()
    writeFileSync(join(root, 'package.json'), '{"secret":1}')
    mkdirSync(join(root, 'src'))
    writeFileSync(join(root, 'src/index.html'), 'from src')
    writeFileSync(join(root, 'src/rooms.html'), 'rooms')
    await service.openStatic(project)
    const url = service.get(project.id).url!
    const text = async (path: string) => { const r = await fetch(url + path); return r.ok ? r.text() : r.status }
    expect(await text('/')).toBe('from src')
    expect(await text('/rooms')).toBe('rooms')
    expect(await text('/package.json')).toBe(404)
    expect(await text('/..%2fpackage.json')).toBe(404)
    mkdirSync(join(root, 'dist'))
    writeFileSync(join(root, 'dist/index.html'), 'from dist')
    await service.openStatic(project)
    expect(service.get(project.id).url).toBe(url)
    expect(await text('/')).toBe('from dist')
  })

  it('stops serving plain files once the project has its own server, and never serves hidden files', async () => {
    const project = setup()
    writeFileSync(join(root, 'index.html'), 'home')
    writeFileSync(join(root, '.env'), 'KEY=1')
    await service.openStatic(project)
    expect((await fetch(`${service.get(project.id).url}/.env`)).status).toBe(404)
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { start: 'node server.js' } }))
    await service.openStatic(project)
    expect(service.get(project.id)).toMatchObject({ kind: 'node', url: null, status: 'manual' })
    expect(children).toHaveLength(0)
  })

  it('finds a server that never prints its address', async () => {
    const project = setup()
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { start: 'node server.js' } }))
    await service.start(project)
    const env = (vi.mocked(spawn).mock.calls.at(-1) as unknown as [string, string[], { env: NodeJS.ProcessEnv }])[2].env
    expect(service.get(project.id).status).toBe('starting')
    const server = createServer((_req, res) => res.end('hi')).listen(Number(env.PORT), '127.0.0.1')
    try {
      await vi.waitFor(() => expect(service.get(project.id)).toMatchObject({ status: 'ready', url: `http://127.0.0.1:${env.PORT}` }), 4000)
    } finally {
      server.close()
    }
  })

  it('never starts a project that has to run code by itself', async () => {
    const project = setup()
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { start: 'node server.js' } }))
    await service.openStatic(project)
    expect(children).toHaveLength(0)
  })

  it('allows a failed dependency install to be retried', async () => {
    const project = setup()
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { dev: 'vite' }, dependencies: { vite: '*' } }))
    const first = service.install(project)
    children[0].emit('close', 1)
    expect((await first).status).toBe('error')
    const second = service.install(project)
    expect(children).toHaveLength(2)
    children[1].emit('close', 1)
    await second
  })

  it('ignores a stopped process exiting after its replacement started', async () => {
    const project = setup()
    writeFileSync(join(root, 'main.py'), 'print("hello")')
    await service.start(project)
    const old = children[0]
    service.stop(project.id)
    await service.start(project)
    old.emit('close', 1)
    expect(service.get(project.id).status).toBe('starting')
    children[1].emit('close', 0)
    expect(service.get(project.id).status).toBe('ready')
  })
})

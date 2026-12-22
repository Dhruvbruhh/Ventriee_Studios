import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { canvasReport, humanBytes, isModelPath, threeDGuidance, wants3D } from '../src/shared/threeD'
import { checkCanvas, findModels } from '../src/main/checks/threeD'

const root = mkdtempSync(join(tmpdir(), 'ventriee-3d-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('wants3D', () => {
  it('recognises a 3D request and a 3D stack', () => {
    expect(wants3D('Build an interactive 3D hero for the hotel')).toBe(true)
    expect(wants3D('Load the GLB in a react-three-fiber canvas')).toBe(true)
    expect(wants3D('Use three.js for the product viewer')).toBe(true)
    expect(wants3D('A landing page with a contact form')).toBe(false)
  })

  it('does not match a plain measurement or an unrelated word', () => {
    expect(wants3D('Add 3 d column gaps to the grid')).toBe(false)
    expect(wants3D('Fix the 4th section spacing')).toBe(false)
  })
})

describe('findModels', () => {
  it('finds GLB and GLTF files with their real sizes, and skips build output', () => {
    mkdirSync(join(root, 'public', 'models'), { recursive: true })
    mkdirSync(join(root, 'node_modules', 'pkg'), { recursive: true })
    writeFileSync(join(root, 'public', 'models', 'urn.glb'), Buffer.alloc(2048))
    writeFileSync(join(root, 'public', 'models', 'scene.gltf'), '{"asset":{}}')
    writeFileSync(join(root, 'node_modules', 'pkg', 'vendored.glb'), Buffer.alloc(10))
    writeFileSync(join(root, 'public', 'models', 'notes.md'), '# notes')

    const found = findModels(root)
    expect(found.map((f) => f.path)).toEqual(['public/models/scene.gltf', 'public/models/urn.glb'])
    expect(found.find((f) => f.path.endsWith('urn.glb'))?.bytes).toBe(2048)
  })

  it('returns nothing for a folder that does not exist, instead of throwing', () => {
    expect(findModels(join(root, 'missing'))).toEqual([])
  })
})

describe('isModelPath and humanBytes', () => {
  it('accepts the two model formats and nothing else', () => {
    expect(isModelPath('a/b.glb')).toBe(true)
    expect(isModelPath('a/b.GLTF')).toBe(true)
    expect(isModelPath('a/b.obj')).toBe(false)
  })

  it('prints a size a person can act on', () => {
    expect(humanBytes(2048)).toBe('2 KB')
    expect(humanBytes(6 * 1024 * 1024)).toBe('6.0 MB')
  })
})

describe('threeDGuidance', () => {
  it('names the real models and says the budget is met', () => {
    const text = threeDGuidance([{ path: 'public/models/urn.glb', bytes: 2_000_000 }])
    expect(text).toContain('public/models/urn.glb (1.9 MB)')
    expect(text).toContain('Every model is inside it')
    expect(text).toContain('prefers-reduced-motion')
  })

  it('names over-budget models and says what to do, never claims they fit', () => {
    const text = threeDGuidance([{ path: 'public/models/huge.glb', bytes: 12 * 1024 * 1024 }])
    expect(text).toContain('Over budget: public/models/huge.glb at 12.0 MB')
    expect(text).toContain('Decimate or compress')
  })

  it('says plainly when no model exists yet, and never invents a path', () => {
    const text = threeDGuidance([])
    expect(text).toContain('No GLB model exists')
    expect(text).toContain('MESHY_API_KEY')
    expect(text).not.toContain('Models in the project')
    expect(text).not.toContain('Every model is inside it')
  })

  it('tells the worker not to install a package silently', () => {
    expect(threeDGuidance([])).toContain('Nothing is installed for you')
  })
})

describe('canvasReport', () => {
  it('passes a sized canvas with a real context', () => {
    const report = canvasReport([{ selector: '#scene', width: 800, height: 600, bufferWidth: 800, bufferHeight: 600, context: 'webgl2' }])
    expect(report.ran).toBe(true)
    expect(report.problems).toEqual([])
    expect(report.summary).toContain('1 canvas(es)')
  })

  it('reports a canvas with no box, no context and no buffer, each as its own problem', () => {
    const report = canvasReport([
      { selector: '#collapsed', width: 0, height: 0, bufferWidth: 0, bufferHeight: 0, context: 'webgl' },
      { selector: '#unpainted', width: 400, height: 300, bufferWidth: 400, bufferHeight: 300, context: null },
      { selector: '#empty', width: 400, height: 300, bufferWidth: 0, bufferHeight: 0, context: 'webgl' }
    ])
    expect(report.ran).toBe(true)
    expect(report.problems).toEqual([
      '#collapsed is rendered with no size (0x0)',
      '#unpainted has no drawing context, so nothing can be painted',
      '#empty has a zero-sized drawing buffer'
    ])
  })

  it('is not a pass when the page has no canvas at all', () => {
    const report = canvasReport([])
    expect(report.ran).toBe(false)
    expect(report.summary).toBe('No canvas on the page')
  })
})

describe('checkCanvas', () => {
  const okNav = { ok: true, results: [{ ok: true, output: 'opened' }] }

  it('reads the canvases the open page returned', async () => {
    const browser = {
      run: async () => okNav,
      evaluate: async () => JSON.stringify([{ selector: 'canvas', width: 600, height: 400, bufferWidth: 600, bufferHeight: 400, context: 'webgl2' }]),
      logs: () => ({ console: [], network: [], url: '' })
    }
    const report = await checkCanvas(browser as never, 'http://localhost:5173')
    expect(report.ran).toBe(true)
    expect(report.problems).toEqual([])
  })

  it('says it did not run when there is no preview or no browser, never a pass', async () => {
    expect((await checkCanvas(null, 'http://localhost:5173')).ran).toBe(false)
    const noUrl = await checkCanvas({ run: async () => okNav, evaluate: async () => '[]', logs: () => ({ console: [], network: [], url: '' }) }, '')
    expect(noUrl.ran).toBe(false)
    expect(noUrl.reason).toBe('no preview')
  })

  it('does not pretend to pass when the page cannot be opened', async () => {
    const browser = {
      run: async () => ({ ok: false, results: [], error: 'ERR_CONNECTION_REFUSED' }),
      evaluate: async () => '[]',
      logs: () => ({ console: [], network: [], url: '' })
    }
    const report = await checkCanvas(browser as never, 'http://localhost:9999')
    expect(report.ran).toBe(false)
    expect(report.reason).toBe('ERR_CONNECTION_REFUSED')
  })

  it('does not pretend to pass when the payload is unreadable', async () => {
    const browser = {
      run: async () => okNav,
      evaluate: async () => 'null',
      logs: () => ({ console: [], network: [], url: '' })
    }
    const report = await checkCanvas(browser as never, 'http://localhost:5173')
    expect(report.ran).toBe(false)
    expect(report.reason).toBe('unreadable payload')
  })

  it('never throws, whatever the browser does', async () => {
    const browser = {
      run: async () => { throw new Error('window gone') },
      evaluate: async () => '[]',
      logs: () => ({ console: [], network: [], url: '' })
    }
    const report = await checkCanvas(browser as never, 'http://localhost:5173')
    expect(report.ran).toBe(false)
    expect(report.summary).toContain('window gone')
  })
})

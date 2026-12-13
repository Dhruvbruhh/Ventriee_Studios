/**
 * R24, the walking half: find the GLB models in a project and ask the rendered
 * page what its canvases really are. The judgements live in `shared/threeD.ts`,
 * so they are testable without a disk or a browser.
 */

import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { canvasReport, isModelPath, type CanvasFact, type CanvasReport, type ModelAsset } from '../../shared/threeD'
import type { VisualQaBrowser } from './visualQa'

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'out', 'build', 'coverage', '.next', '.vite', '.turbo', '.cache'])
/** A model walk stops here so a huge asset tree cannot stall a dispatch. */
const MAX_MODELS = 40

/** Every `.glb`/`.gltf` in the project, with its real size. Deterministic order. */
export function findModels(root: string): ModelAsset[] {
  const found: ModelAsset[] = []
  const walk = (dir: string, rel: string) => {
    if (found.length >= MAX_MODELS) return
    let entries: string[]
    try {
      entries = readdirSync(dir)
    } catch {
      return
    }
    for (const entry of entries.sort()) {
      if (found.length >= MAX_MODELS) return
      if (SKIP_DIRS.has(entry)) continue
      const abs = join(dir, entry)
      const relPath = rel ? `${rel}/${entry}` : entry
      let stats
      try {
        stats = statSync(abs)
      } catch {
        continue
      }
      if (stats.isDirectory()) walk(abs, relPath)
      else if (stats.isFile() && isModelPath(entry)) found.push({ path: relPath, bytes: stats.size })
    }
  }
  walk(root, '')
  return found
}

/** Everything a canvas probe needs, as one injected page script. */
const PROBE = `(() => {
  const canvases = [...document.querySelectorAll('canvas')].slice(0, 20)
  return canvases.map((c, i) => {
    const box = c.getBoundingClientRect()
    let context = null
    try {
      // Read the context the page already made; never create one, which would
      // change what the page is doing.
      if (c.getContext('webgl2')) context = 'webgl2'
      else if (c.getContext('webgl')) context = 'webgl'
      else if (c.getContext('2d')) context = '2d'
    } catch { context = null }
    return {
      selector: c.id ? '#' + CSS.escape(c.id) : 'canvas' + (i ? ':nth-of-type(' + (i + 1) + ')' : ''),
      width: Math.round(box.width),
      height: Math.round(box.height),
      bufferWidth: Number(c.width) || 0,
      bufferHeight: Number(c.height) || 0,
      context
    }
  })
})()`

export interface CanvasBrowser extends VisualQaBrowser {
  evaluate: (code: string) => Promise<string>
}

/**
 * Read the canvases on the page that is already open, without navigating again.
 * Null when the page returned something unreadable, so a caller can say it did
 * not run instead of guessing.
 */
export async function readCanvases(browser: { evaluate: (code: string) => Promise<string> }): Promise<CanvasFact[] | null> {
  try {
    const parsed = JSON.parse(await browser.evaluate(PROBE))
    return Array.isArray(parsed) ? (parsed as CanvasFact[]) : null
  } catch {
    return null
  }
}

/**
 * Open the preview and judge its canvases. Never throws: no preview, an
 * unreachable page or an unreadable payload comes back as `ran: false` with the
 * reason, never as a pass.
 */
export async function checkCanvas(browser: CanvasBrowser | null, url: string): Promise<CanvasReport & { reason?: string }> {
  if (!browser) return { ran: false, problems: [], summary: 'No browser is available', reason: 'no browser' }
  if (!url) return { ran: false, problems: [], summary: 'No running preview', reason: 'no preview' }
  try {
    const nav = await browser.run(`goto ${url}\nwait 2500`)
    if (!nav.ok) return { ran: false, problems: [], summary: `Could not open ${url}`, reason: nav.error ?? 'the browser step failed' }
    const facts = await readCanvases(browser)
    if (!facts) return { ran: false, problems: [], summary: 'The page returned no readable canvas list', reason: 'unreadable payload' }
    return canvasReport(facts)
  } catch (error) {
    return { ran: false, problems: [], summary: `The canvas check could not run: ${(error as Error).message}`, reason: (error as Error).message }
  }
}

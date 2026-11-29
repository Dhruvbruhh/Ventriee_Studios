/**
 * R24, the build side of 3D: what a worker needs to know about the models that
 * exist, and the budget they have to fit. Pure data and text, so the rules are
 * testable without a project, a store or a browser.
 *
 * Nothing here installs a package. The 3D libraries belong to the project being
 * built, and the guidance says so instead of assuming one is present.
 */

/** One model file as the walker found it. */
export interface ModelAsset {
  /** Project-relative path, forward slashes. */
  path: string
  bytes: number
}

/** Per-model budget. A hero prop over this delays first paint on a phone. */
export const MODEL_BUDGET_BYTES = 5 * 1024 * 1024

const MODEL_EXT = /\.(glb|gltf)$/i

/** True when the task or the plan is about a 3D scene, not a flat page. */
export function wants3D(text: string): boolean {
  return /\b(3-?d|three\.?js|react three fiber|r3f|webgl|glb|gltf|model viewer|3d model|3d scene)\b/i.test(text)
}

export const isModelPath = (path: string): boolean => MODEL_EXT.test(path)

export const humanBytes = (bytes: number): string =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

/** What the browser reported about one canvas. */
export interface CanvasFact {
  selector: string
  /** CSS box the owner sees. */
  width: number
  height: number
  /** The drawing buffer, which is what actually gets painted. */
  bufferWidth: number
  bufferHeight: number
  /** `webgl`, `webgl2`, `2d`, or null when a context could not be created. */
  context: string | null
}

export interface CanvasReport {
  /** False when the page has no canvas at all, so nothing was checked. */
  ran: boolean
  problems: string[]
  summary: string
}

/**
 * Judge the canvases a page rendered. Pixel contents are deliberately not judged:
 * a WebGL buffer reads back blank without `preserveDrawingBuffer`, so "blank
 * pixels" would be a false alarm. A canvas with no box or no context is a real
 * defect and is reported as one.
 */
export function canvasReport(facts: CanvasFact[]): CanvasReport {
  if (!facts.length) return { ran: false, problems: [], summary: 'No canvas on the page' }
  const problems: string[] = []
  facts.forEach((c, i) => {
    const where = c.selector || `canvas ${i + 1}`
    // One root cause per canvas: a collapsed canvas has no buffer either, and
    // reporting both would tell the owner to fix the same thing twice.
    if (c.width <= 0 || c.height <= 0) problems.push(`${where} is rendered with no size (${c.width}x${c.height})`)
    else if (!c.context) problems.push(`${where} has no drawing context, so nothing can be painted`)
    else if (c.bufferWidth <= 0 || c.bufferHeight <= 0) problems.push(`${where} has a zero-sized drawing buffer`)
  })
  return {
    ran: true,
    problems,
    summary: problems.length
      ? `${facts.length} canvas(es) checked: ${problems[0]}`
      : `${facts.length} canvas(es) sized and painted` 
  }
}


/**
 * The block a writing worker gets when the project has (or wants) 3D. States the
 * real files and their real sizes, so a worker optimises what exists instead of
 * guessing, and never claims a budget it did not measure.
 */
export function threeDGuidance(models: ModelAsset[], budgetBytes = MODEL_BUDGET_BYTES): string {
  const over = models.filter((m) => m.bytes > budgetBytes)
  const lines = [
    '## 3D assets',
    models.length
      ? `Models in the project:\n${models.map((m) => `- ${m.path} (${humanBytes(m.bytes)})`).join('\n')}`
      : 'No GLB model exists in the project yet. The owner can produce one from the Media page (Meshy text-to-3D, `MESHY_API_KEY`); until then build the scene around a placeholder rather than inventing a file path that does not exist.',
    '',
    `- Load a model with a loader from the project's own dependency list (three.js, or react-three-fiber when React is already there). Nothing is installed for you: if the package is missing, say so instead of adding it silently.`,
    '- Import through the bundler, so the model is served as an asset rather than a string path: `new URL(\'../public/models/x.glb\', import.meta.url)` or the equivalent for the stack.',
    '- Load lazily: the model loader and the scene belong in a component behind `React.lazy`/dynamic import, so first paint does not wait for the geometry.',
    `- Budget: ${humanBytes(budgetBytes)} per model.${over.length ? ` Over budget: ${over.map((m) => `${m.path} at ${humanBytes(m.bytes)}`).join(', ')}. Decimate or compress rather than shipping it as it is.` : models.length ? ' Every model is inside it.' : ''}`,
    '- Render a still placeholder and a fallback image until the model has loaded, and make the scene usable when WebGL is unavailable.',
    '- Respect `prefers-reduced-motion` for any camera or scroll-driven 3D motion, and stop the render loop when the canvas is off screen.',
    '- A canvas with a zero width or height, or with no WebGL context, is a defect: visual QA checks for both.'
  ]
  return lines.join('\n')
}

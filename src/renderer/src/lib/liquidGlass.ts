/**
 * Liquid glass: one WebGL2 canvas per area that draws the area's own backdrop and
 * refracts it inside the rounded rectangles of its `[data-glass]` children.
 *
 * The shader is the point: a rounded-rect SDF per shape gives the edge distance,
 * which drives a rim curve `m`, a bent sample offset, chromatic dispersion,
 * a pointer-driven specular and a soft drop shadow. No backdrop-filter.
 */

export const MAX_GLASS_SHAPES = 12

export type LiquidGlassOptions = {
  /** Width of the refracting rim, in CSS px. */
  rimWidth?: number
  /** How far the rim pulls the backdrop inward. */
  bend?: number
  /** Red/blue sample spread at the rim (0 = none). */
  dispersion?: number
  /** Background magnification inside the glass. */
  zoom?: number
  /** Specular strength. */
  highlight?: number
  /** Luminance above which brights are compressed, so text keeps contrast over a glowing backdrop. */
  brightness?: number
  /** Cap on refracting shapes per area (1..12). */
  maxShapes?: number
  /** What marks a glass child. */
  selector?: string
  /** A picture the canvas paints itself (cover-scaled) instead of the animated glow. */
  image?: string | null
  /**
   * An overlay area (a dialog scrim) floats above live app content: the canvas is transparent
   * outside its shapes, so the page shows through, and paints the glow only inside them.
   */
  overlay?: boolean
}

export type LiquidGlassHandle = {
  set(options: LiquidGlassOptions): void
  refresh(): void
  destroy(): void
}

/** Every uniform the shader declares, as the JS side spells it (u + Capitalised). */
export const GLASS_UNIFORMS = [
  'res', 'dev', 'time', 'bgA', 'bgB', 'accent', 'image', 'hasImage', 'imgScale', 'count',
  'shapes', 'radii', 'light', 'rim', 'bend', 'disp', 'zoom', 'highlight', 'bright', 'motion', 'overlay'
] as const

export type GlassUniform = (typeof GLASS_UNIFORMS)[number]

export type ResolvedOptions = Required<LiquidGlassOptions>

export const DEFAULT_GLASS_OPTIONS: ResolvedOptions = {
  rimWidth: 38,
  bend: 1.4,
  dispersion: 0.22,
  zoom: 1.06,
  highlight: 0.9,
  brightness: 0.58,
  maxShapes: MAX_GLASS_SHAPES,
  selector: '[data-glass]',
  image: null,
  overlay: false
}

export type GlassShape = { x: number; y: number; w: number; h: number; r: number }
export type RectLike = { left: number; top: number; width: number; height: number }

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const finite = (n: unknown, fallback: number) => (typeof n === 'number' && Number.isFinite(n) ? n : fallback)

export function resolveOptions(options: LiquidGlassOptions = {}): ResolvedOptions {
  return {
    rimWidth: Math.max(1, finite(options.rimWidth, DEFAULT_GLASS_OPTIONS.rimWidth)),
    bend: Math.max(0, finite(options.bend, DEFAULT_GLASS_OPTIONS.bend)),
    dispersion: clamp(finite(options.dispersion, DEFAULT_GLASS_OPTIONS.dispersion), 0, 0.9),
    zoom: Math.max(0.2, finite(options.zoom, DEFAULT_GLASS_OPTIONS.zoom)),
    highlight: clamp(finite(options.highlight, DEFAULT_GLASS_OPTIONS.highlight), 0, 3),
    brightness: clamp(finite(options.brightness, DEFAULT_GLASS_OPTIONS.brightness), 0.3, 1),
    maxShapes: clamp(Math.round(finite(options.maxShapes, MAX_GLASS_SHAPES)), 1, MAX_GLASS_SHAPES),
    selector: options.selector?.trim() || DEFAULT_GLASS_OPTIONS.selector,
    image: options.image ?? null,
    overlay: Boolean(options.overlay)
  }
}

/** A computed border-radius as pixels. Percentages resolve against the shorter side, so a pill stays a pill. */
export function resolveRadius(value: string | number | null | undefined, width: number, height: number): number {
  const limit = Math.max(0, Math.min(width, height) / 2)
  if (typeof value === 'number') return clamp(finite(value, 0), 0, limit)
  const first = (value ?? '').trim().split(/[\s/]+/)[0] ?? ''
  const n = Number.parseFloat(first)
  if (!first || !Number.isFinite(n)) return 0
  return clamp(first.endsWith('%') ? (Math.min(width, height) * n) / 100 : n, 0, limit)
}

/** One element's rect as an area-local shader shape, or null when it has no body to refract. */
export function shapeOf(rect: RectLike, radius: string | number, origin: RectLike = { left: 0, top: 0, width: 0, height: 0 }): GlassShape | null {
  if (!(rect.width >= 2) || !(rect.height >= 2)) return null
  return {
    x: rect.left - origin.left,
    y: rect.top - origin.top,
    w: rect.width,
    h: rect.height,
    r: resolveRadius(radius, rect.width, rect.height)
  }
}

/** The shapes the shader will draw: slivers dropped, capped at `max`. */
export function limitShapes(shapes: Array<GlassShape | null>, max = MAX_GLASS_SHAPES): GlassShape[] {
  const out: GlassShape[] = []
  for (const shape of shapes) {
    if (!shape || out.length >= clamp(max, 1, MAX_GLASS_SHAPES)) continue
    out.push(shape)
  }
  return out
}

/** #rgb, #rrggbb, rgb()/rgba() to 0..1 RGB. Null when it cannot be read (the theme vars are hex, but plugins may not be). */
export function parseColor(value: string | null | undefined): [number, number, number] | null {
  const text = (value ?? '').trim().toLowerCase()
  const rgb = text.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/)
  if (rgb) return [Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255]
  const hex = text.match(/^#([0-9a-f]{3,8})$/)
  if (!hex) return null
  const digits = hex[1]
  const wide = digits.length >= 6
  const parts = wide ? [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 6)] : [digits[0] + digits[0], digits[1] + digits[1], digits[2] + digits[2]]
  const out = parts.map((p) => Number.parseInt(p, 16) / 255)
  return out.every((n) => Number.isFinite(n)) ? [out[0], out[1], out[2]] : null
}

export function glassClass(webgl2: boolean): 'glass-live' | 'glass-fallback' {
  return webgl2 ? 'glass-live' : 'glass-fallback'
}

export function hasWebGL2(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): boolean {
  try {
    const probe = doc?.createElement('canvas')
    const gl = probe?.getContext('webgl2') as WebGL2RenderingContext | null | undefined
    if (!gl) return false
    // The probe must not hold one of the browser's few live contexts.
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}

const GLASS_CLASSES = ['glass-live', 'glass-fallback'] as const

function clearGlass(area: HTMLElement, selector: string): void {
  for (const el of Array.from(area.querySelectorAll(selector))) el.classList.remove(...GLASS_CLASSES)
}

function makeFallback(area: HTMLElement, read: () => ResolvedOptions): LiquidGlassHandle {
  const sync = () => {
    const selector = read().selector
    clearGlass(area, selector)
    for (const el of Array.from(area.querySelectorAll(selector))) el.classList.add('glass-fallback')
  }
  sync()
  // Panels and modals mount after the area does; a CSS fallback is cheap to re-mark.
  const mo = new MutationObserver(() => sync())
  mo.observe(area, { childList: true, subtree: true })
  return {
    set: () => sync(),
    refresh: () => sync(),
    destroy: () => {
      mo.disconnect()
      clearGlass(area, read().selector)
      area.classList.remove('glass-area', 'glass-webgl')
    }
  }
}

export const VERTEX_SOURCE = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`

export const FRAGMENT_SOURCE = `#version 300 es
precision highp float;
precision highp sampler2D;

uniform vec2 uRes;        // canvas size, CSS px
uniform vec2 uDev;        // canvas size, device px
uniform float uTime;
uniform vec3 uBgA;
uniform vec3 uBgB;
uniform vec3 uAccent;
uniform sampler2D uImage;
uniform float uHasImage;
uniform vec2 uImgScale;   // cover-fit uv scale
uniform int uCount;
uniform vec4 uShapes[${MAX_GLASS_SHAPES}];
uniform float uRadii[${MAX_GLASS_SHAPES}];
uniform vec3 uLight;
uniform float uRim;
uniform float uBend;
uniform float uDisp;
uniform float uZoom;
uniform float uHighlight;
uniform float uBright;    // luminance above which the backdrop is compressed
uniform float uMotion;    // 0 = still background
uniform float uOverlay;   // 1 = an overlay area: no backdrop of its own, only the glass

out vec4 fragColor;

float sdRound(vec2 p, vec2 halfSize, float radius) {
  float r = min(radius, min(halfSize.x, halfSize.y));
  vec2 q = abs(p) - halfSize + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float blob(vec2 uv, vec2 c, float radius) {
  vec2 d = uv - c;
  return exp(-dot(d, d) / (radius * radius));
}

vec3 backdrop(vec2 p) {
  if (uHasImage > 0.5) {
    vec2 uv = 0.5 + (p / uRes - 0.5) * uImgScale;
    return texture(uImage, clamp(uv, 0.0, 1.0)).rgb;
  }
  vec2 uv = p / uRes;
  float t = uTime * uMotion;
  // The app's own sky. --bg-deep is near-white and a near-white backdrop refracts into flat grey, so
  // this leans on the saturated --bg, brightening towards --bg-deep at the top.
  // Every term is a plain mix and the whole field is held at 0.86 of full scale, so nothing has to be
  // clamped. A clamp flattens a whole region to one colour and the edge of that flat plateau reads as a
  // seam running across the glass, which is exactly what a refracting surface must not show.
  const float HEADROOM = 0.86;
  vec3 sky = uBgB;
  vec3 air = mix(sky, uBgA, 0.55);
  vec3 deep = sky * vec3(0.46, 0.60, 0.84);
  float v = smoothstep(0.0, 1.0, uv.y);
  float d = smoothstep(0.0, 1.0, uv.x * 0.35 + v * 0.65);   // one soft diagonal, so it never bands vertically
  vec3 col = mix(air, sky, smoothstep(0.0, 0.62, v));
  col = mix(col, deep, smoothstep(0.38, 1.0, v) * 0.85 + d * 0.15);
  // Drifting light, weak enough to stay under the headroom on its own.
  col += uAccent * 0.085 * blob(uv, vec2(0.78 + 0.09 * sin(t * 0.23), 0.14 + 0.07 * cos(t * 0.19)), 0.40);
  col += vec3(0.62, 0.80, 1.00) * 0.10 * blob(uv, vec2(0.16 + 0.08 * cos(t * 0.15), 0.70 + 0.05 * sin(t * 0.27)), 0.46);
  col += vec3(1.00, 0.99, 0.97) * 0.07 * blob(uv, vec2(0.55 + 0.11 * sin(t * 0.11 + 1.7), 1.06), 0.34);
  return col * HEADROOM;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uDev.y - gl_FragCoord.y) * (uRes / uDev);
  vec3 bg = backdrop(p);

  // the shape whose boundary is nearest wins the pixel (union coverage of overlapping panels is 1)
  float best = 1e9;                                         // signed SDF distance, negative inside
  bool hit = false;
  float shadow = 0.0;
  vec2 bc = vec2(0.0);
  vec2 bh = vec2(1.0);
  float br = 0.0;
  for (int i = 0; i < ${MAX_GLASS_SHAPES}; i++) {
    if (i >= uCount) break;
    vec4 s = uShapes[i];
    vec2 c = s.xy + s.zw * 0.5;
    float d = sdRound(p - c, s.zw * 0.5, uRadii[i]);
    if (d < 0.5) {
      if (d < best) { best = d; bc = c; bh = s.zw * 0.5; br = uRadii[i]; }
      hit = true;
    } else if (d < 60.0) {
      // A blurred, downward-offset strip, eased in over 3px: without the ramp the shadow steps
      // straight to full strength at the edge and reads as a dark outline round every panel.
      vec2 sc = c + vec2(0.0, 9.0);
      float ds = sdRound(p - sc, bh + vec2(2.0), uRadii[i] + 2.0);
      if (ds > 0.0) shadow += exp(-ds / 17.0) * smoothstep(0.0, 3.0, d) * 0.30;
    }
  }
  bg *= 1.0 - clamp(shadow, 0.0, 0.55);
  // An overlay area floats above live app content and cannot sample it, so the veil is a translucent
  // dim rather than a backdrop: the app behind has to stay legible at ~55%, and a pale high-alpha
  // wash was hiding it completely. The glass inside the dialog still paints the shared glow.
  if (!hit) {
    if (uOverlay > 0.5) { fragColor = vec4(bg * 0.16, 0.45); return; }
    fragColor = vec4(bg, 1.0); return;
  }

  float aa = clamp(-best + 0.5, 0.0, 1.0);                  // 1px antialiased edge
  float t = clamp(-best / uRim, 0.0, 1.0);
  float m = 1.0 - sqrt(max(0.0, 1.0 - pow(1.0 - t, 2.0)));

  // The bevel normal comes from a copy of the shape rounded to at least a few px. On a square corner
  // the raw SDF gradient flips across the 45 degree diagonal, so the bend direction would jump and
  // flatten the corner into a triangular wedge. A rounded field rotates smoothly instead.
  float rb = max(br, min(9.0, min(bh.x, bh.y) * 0.35));
  float e = 1.0;
  float dx = sdRound(p + vec2(e, 0.0) - bc, bh, rb) - sdRound(p - vec2(e, 0.0) - bc, bh, rb);
  float dy = sdRound(p + vec2(0.0, e) - bc, bh, rb) - sdRound(p - vec2(0.0, e) - bc, bh, rb);
  vec2 n = normalize(vec2(dx, dy) + vec2(1e-5));

  vec2 centre = bc + (p - bc) / uZoom;
  // The bend must never reach past the shape's own corner: at a rounded corner m is ~1 and the
  // diagonal normal pushes the sample ~53px out, which smears the corner into a white swoosh.
  // Bending up to the distance the shape actually provides keeps the rim inside its own glass.
  float reach = max(1.0, -best);
  vec2 bendOffset = -n * m * min(uRim * uBend, reach);
  vec3 glass;
  glass.r = backdrop(centre + bendOffset * (1.0 - uDisp)).r;
  glass.g = backdrop(centre + bendOffset).g;
  glass.b = backdrop(centre + bendOffset * (1.0 + uDisp)).b;

  // Specular lives only on the bevel. In the interior the normal is +Z, so an unmasked
  // pow(dot(n,light),5) returns a nearly constant ~0.7^5 over the whole panel and washes it white.
  // It is also tightened to m^2 with a high exponent: spread across the whole 38px rim the highlight
  // reads as a white cloud on the corner arcs, not the thin glint a real bevel throws.
  vec2 light2 = normalize(uLight.xy + vec2(1e-5));
  float rimMask = m * m;
  float spec = pow(max(dot(n, light2), 0.0), 14.0) * rimMask;
  float counter = pow(max(dot(-n, light2), 0.0), 9.0) * rimMask * (1.0 - t);
  glass += uHighlight * spec * 0.42;
  glass += vec3(0.88, 0.94, 1.0) * counter * 0.14 * uHighlight;

  // Tame brights so text keeps its contrast, with a shoulder instead of a subtraction: dividing the
  // whole colour by a scalar keeps its hue (a blue sky stays blue), while subtracting the excess from
  // every channel drains the difference between them and turns the glass grey.
  // Only the rim gets this. Applied to the whole shape it dims every panel by a flat ~22%, which reads
  // as tinted plastic; the interior is clear glass and should show the backdrop almost untouched.
  float lum = dot(glass, vec3(0.2126, 0.7152, 0.0722));
  vec3 tamed = glass / (1.0 + max(lum - uBright, 0.0) * 1.0);
  glass = mix(glass, tamed, m);

  fragColor = vec4(mix(bg, glass, aa), 1.0);
}`

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null
}

function cssColor(styles: CSSStyleDeclaration, name: string, fallback: [number, number, number]): [number, number, number] {
  return parseColor(styles.getPropertyValue(name)) ?? fallback
}

export function createLiquidGlass(area: HTMLElement, options: LiquidGlassOptions = {}): LiquidGlassHandle {
  const doc = area.ownerDocument
  const win = doc.defaultView ?? undefined
  let opts = resolveOptions(options)
  area.classList.add('glass-area')
  // The canvas is absolute inside the area, so a static area must become a containing block.
  // An area that already positions itself (fixed scrim, absolute drawer) keeps its own rules.
  const position = win?.getComputedStyle(area).position
  if (position === 'static') area.style.position = 'relative'

  if (!hasWebGL2(doc)) return makeFallback(area, () => opts)
  // Tells CSS a live canvas is drawing the backdrop (the scrim gives up its veil to it).
  area.classList.add('glass-webgl')

  const canvas = doc.createElement('canvas')
  canvas.className = 'glass-canvas'
  canvas.setAttribute('aria-hidden', 'true')
  area.insertBefore(canvas, area.firstChild)

  const context = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power'
  })

  const cleanupCanvas = () => {
    context?.getExtension('WEBGL_lose_context')?.loseContext()
    canvas.remove()
  }

  if (!context) {
    cleanupCanvas()
    return makeFallback(area, () => opts)
  }
  const gl = context

  const program = gl.createProgram()
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX_SOURCE)
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SOURCE)
  if (!program || !vertex || !fragment) {
    cleanupCanvas()
    return makeFallback(area, () => opts)
  }
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.bindAttribLocation(program, 0, 'aPos')
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    cleanupCanvas()
    return makeFallback(area, () => opts)
  }

  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

  const u = (name: string) => gl.getUniformLocation(program, name)
  // Kept in one list so the shader declarations and the JS bindings cannot drift apart silently.
  const uniforms = Object.fromEntries(GLASS_UNIFORMS.map((name) => [name, u(`u${name[0].toUpperCase()}${name.slice(1)}`)])) as Record<GlassUniform, WebGLUniformLocation | null>

  // The glow is built from the theme, so a theme or accent switch recolours it (the panel CSS does the rest).
  const readTheme = () => {
    const styles = win?.getComputedStyle(doc.documentElement)
    if (!styles) return
    bgA = cssColor(styles, '--bg-deep', [0.85, 0.92, 1])
    bgB = cssColor(styles, '--bg', [0.7, 0.85, 1])
    accent = cssColor(styles, '--accent', [0.94, 0.48, 0.21])
  }
  let bgA: [number, number, number] = [0.85, 0.92, 1]
  let bgB: [number, number, number] = [0.7, 0.85, 1]
  let accent: [number, number, number] = [0.94, 0.48, 0.21]
  readTheme()
  const themeObserver = new MutationObserver(() => { readTheme(); dirty = true; kick() })
  themeObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] })

  const textures: WebGLTexture[] = []
  let imageAspect = 1
  let imageReady = false
  if (opts.image) {
    const texture = gl.createTexture()
    const img = new Image()
    img.onload = () => {
      if (destroyed || !texture) return
      imageAspect = img.naturalWidth / Math.max(1, img.naturalHeight)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
      imageReady = true
      dirty = true
      kick()
    }
    img.src = opts.image
    if (texture) textures.push(texture)
  }

  type Slot = { el: HTMLElement; radius: string }
  let slots: Slot[] = []
  let shapeData = new Float32Array(MAX_GLASS_SHAPES * 4)
  let radiusData = new Float32Array(MAX_GLASS_SHAPES)
  let cssW = 1
  let cssH = 1
  let raf = 0
  let dirty = true
  let onScreen = true
  let destroyed = false
  let lightAt = 0
  const light = { x: -0.45, y: -0.75, z: 0.7 }

  const media = win?.matchMedia?.('(prefers-reduced-motion: reduce)')
  let reduced = Boolean(media?.matches)

  function refresh(): void {
    if (destroyed) return
    const nodes = Array.from(area.querySelectorAll<HTMLElement>(opts.selector))
    for (const el of nodes) el.classList.remove(...GLASS_CLASSES)
    const picked: Slot[] = []
    for (const el of nodes) {
      if (picked.length >= opts.maxShapes) break
      // A dialog brings its own area; the shell must not try to refract it from the wrong backdrop.
      const nested = el.parentElement?.closest('.glass-area')
      if (nested && nested !== area) continue
      const rect = el.getBoundingClientRect()
      if (!(rect.width >= 2) || !(rect.height >= 2)) continue
      const computed = win?.getComputedStyle(el)
      if (!computed || computed.display === 'none' || computed.visibility === 'hidden' || computed.visibility === 'collapse') continue
      picked.push({ el, radius: computed.borderTopLeftRadius })
      el.classList.add('glass-live')
    }
    // Beyond the cap the surfaces keep their own background: a transparent hole would be worse.
    slots = picked
    dirty = true
    kick()
  }

  function resize(): void {
    const dpr = Math.min(win?.devicePixelRatio || 1, 1.5)
    cssW = Math.max(1, area.clientWidth)
    cssH = Math.max(1, area.clientHeight)
    // Very large windows would pay for the shader per device pixel; the backdrop is a soft glow, so scaling down is invisible.
    const scale = Math.min(dpr, Math.max(0.6, Math.sqrt(2_600_000 / (cssW * cssH))))
    const width = Math.max(1, Math.round(cssW * scale))
    const height = Math.max(1, Math.round(cssH * scale))
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    gl.viewport(0, 0, canvas.width, canvas.height)
    dirty = true
  }

  const started = win?.performance.now() ?? 0

  function render(now: number): void {
    resize()
    const origin = area.getBoundingClientRect()
    let count = 0
    for (const slot of slots) {
      if (count >= opts.maxShapes) break
      const shape = shapeOf(slot.el.getBoundingClientRect(), slot.radius, origin)
      if (!shape) continue
      shapeData[count * 4] = shape.x
      shapeData[count * 4 + 1] = shape.y
      shapeData[count * 4 + 2] = shape.w
      shapeData[count * 4 + 3] = shape.h
      radiusData[count] = shape.r
      count++
    }
    // A shape can go away between refreshes; keep the buffer honest.
    for (let i = count; i < MAX_GLASS_SHAPES; i++) { shapeData[i * 4 + 2] = 0; shapeData[i * 4 + 3] = 0 }

    const resAspect = cssW / cssH
    const cover: [number, number] = resAspect > imageAspect ? [1, imageAspect / resAspect] : [resAspect / imageAspect, 1]

    gl.useProgram(program)
    gl.uniform2f(uniforms.res, cssW, cssH)
    gl.uniform2f(uniforms.dev, canvas.width, canvas.height)
    gl.uniform1f(uniforms.time, (now - started) / 1000)
    gl.uniform3f(uniforms.bgA, bgA[0], bgA[1], bgA[2])
    gl.uniform3f(uniforms.bgB, bgB[0], bgB[1], bgB[2])
    gl.uniform3f(uniforms.accent, accent[0], accent[1], accent[2])
    gl.uniform1f(uniforms.hasImage, imageReady ? 1 : 0)
    gl.uniform2f(uniforms.imgScale, cover[0], cover[1])
    gl.uniform1i(uniforms.count, count)
    gl.uniform4fv(uniforms.shapes, shapeData)
    gl.uniform1fv(uniforms.radii, radiusData)
    gl.uniform3f(uniforms.light, light.x, light.y, light.z)
    gl.uniform1f(uniforms.rim, opts.rimWidth)
    gl.uniform1f(uniforms.bend, opts.bend)
    gl.uniform1f(uniforms.disp, opts.dispersion)
    gl.uniform1f(uniforms.zoom, opts.zoom)
    gl.uniform1f(uniforms.highlight, opts.highlight)
    gl.uniform1f(uniforms.bright, opts.brightness)
    gl.uniform1f(uniforms.motion, reduced ? 0 : 1)
    gl.uniform1f(uniforms.overlay, opts.overlay ? 1 : 0)
    if (imageReady && textures[0]) {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, textures[0])
      gl.uniform1i(uniforms.image, 0)
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    dirty = false
  }

  function kick(): void {
    if (raf || destroyed || !onScreen || doc.hidden) return
    raf = win?.requestAnimationFrame(frame) ?? 0
  }

  function frame(now: number): void {
    raf = 0
    if (destroyed) return
    // A still image backdrop only needs a frame while something moved (resize, scroll, pointer light).
    const animating = !opts.image && !reduced
    const warm = dirty || now - lightAt < 900
    if (animating || warm) render(now)
    if (animating || warm) kick()
  }

  const onPointer = (event: PointerEvent) => {
    if (!area.isConnected) return
    const rect = area.getBoundingClientRect()
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return
    light.x = ((event.clientX - rect.left) / Math.max(1, rect.width)) * 1.2 - 0.6
    light.y = ((event.clientY - rect.top) / Math.max(1, rect.height)) * 1.2 - 0.6
    light.z = 0.7
    const len = Math.hypot(light.x, light.y, light.z) || 1
    light.x /= len; light.y /= len; light.z /= len
    lightAt = win?.performance.now() ?? 0
    kick()
  }

  const onLayout = () => { dirty = true; kick() }
  const onVisibility = () => { if (!doc.hidden) kick() }
  const onMotion = () => { reduced = Boolean(media?.matches); dirty = true; kick() }

  const intersection = new IntersectionObserver((entries) => {
    onScreen = entries.some((e) => e.isIntersecting)
    if (onScreen) kick()
  })
  intersection.observe(area)
  const resizeObserver = new ResizeObserver(onLayout)
  resizeObserver.observe(area)
  // Layout changes (panel resizes, tab switches, dialogs) move the glass, so re-pick shapes too.
  // Streaming chat and terminal output mutate constantly; a trailing timer keeps that to one re-pick per burst.
  let refreshTimer = 0
  const scheduleRefresh = () => {
    if (refreshTimer) return
    refreshTimer = win?.setTimeout(() => { refreshTimer = 0; refresh() }, 120) ?? 0
  }
  const mutation = new MutationObserver(scheduleRefresh)
  mutation.observe(area, { childList: true, subtree: true })
  win?.addEventListener('pointermove', onPointer, { passive: true })
  win?.addEventListener('resize', onLayout)
  win?.addEventListener('scroll', onLayout, { capture: true, passive: true })
  doc.addEventListener('visibilitychange', onVisibility)
  media?.addEventListener('change', onMotion)

  refresh()

  return {
    set(next: LiquidGlassOptions) {
      opts = resolveOptions({ ...opts, ...next })
      refresh()
    },
    refresh,
    destroy() {
      if (destroyed) return
      destroyed = true
      if (raf) win?.cancelAnimationFrame(raf)
      intersection.disconnect()
      resizeObserver.disconnect()
      mutation.disconnect()
      themeObserver.disconnect()
      if (refreshTimer) win?.clearTimeout(refreshTimer)
      win?.removeEventListener('pointermove', onPointer)
      win?.removeEventListener('resize', onLayout)
      win?.removeEventListener('scroll', onLayout, true)
      doc.removeEventListener('visibilitychange', onVisibility)
      media?.removeEventListener('change', onMotion)
      for (const slot of slots) slot.el.classList.remove(...GLASS_CLASSES)
      slots = []
      gl.deleteProgram(program)
      for (const texture of textures) gl.deleteTexture(texture)
      gl.deleteBuffer(buffer)
      cleanupCanvas()
      area.classList.remove('glass-area', 'glass-webgl')
    }
  }
}

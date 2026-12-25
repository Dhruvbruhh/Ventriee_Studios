import { describe, expect, it } from 'vitest'
import {
  DEFAULT_GLASS_OPTIONS,
  FRAGMENT_SOURCE,
  GLASS_UNIFORMS,
  MAX_GLASS_SHAPES,
  VERTEX_SOURCE,
  glassClass,
  hasWebGL2,
  limitShapes,
  parseColor,
  resolveOptions,
  resolveRadius,
  shapeOf
} from '../src/renderer/src/lib/liquidGlass'

describe('liquid glass options', () => {
  it('defaults to the spec numbers', () => {
    expect(DEFAULT_GLASS_OPTIONS.rimWidth).toBe(38)
    expect(DEFAULT_GLASS_OPTIONS.bend).toBe(1.4)
    expect(DEFAULT_GLASS_OPTIONS.dispersion).toBe(0.22)
    expect(DEFAULT_GLASS_OPTIONS.zoom).toBe(1.06)
    expect(DEFAULT_GLASS_OPTIONS.highlight).toBe(0.9)
    expect(DEFAULT_GLASS_OPTIONS.maxShapes).toBe(12)
    expect(DEFAULT_GLASS_OPTIONS.selector).toBe('[data-glass]')
    expect(resolveOptions()).toEqual(DEFAULT_GLASS_OPTIONS)
  })

  it('keeps sensible values and repairs nonsense', () => {
    expect(resolveOptions({ rimWidth: 12, bend: 0 }).rimWidth).toBe(12)
    expect(resolveOptions({ rimWidth: 0 }).rimWidth).toBe(1)
    expect(resolveOptions({ bend: -3 }).bend).toBe(0)
    expect(resolveOptions({ dispersion: 5 }).dispersion).toBe(0.9)
    expect(resolveOptions({ zoom: 0 }).zoom).toBe(0.2)
    expect(resolveOptions({ highlight: -1 }).highlight).toBe(0)
    expect(resolveOptions({ rimWidth: Number.NaN }).rimWidth).toBe(38)
    expect(resolveOptions({ maxShapes: 99 }).maxShapes).toBe(MAX_GLASS_SHAPES)
    expect(resolveOptions({ maxShapes: 0 }).maxShapes).toBe(1)
    expect(resolveOptions({ maxShapes: 4.6 }).maxShapes).toBe(5)
    expect(resolveOptions({ selector: '  ' }).selector).toBe('[data-glass]')
  })

  it('separates a shell area from an overlay area', () => {
    expect(resolveOptions().overlay).toBe(false)
    expect(resolveOptions({ overlay: true }).overlay).toBe(true)
    expect(resolveOptions({ image: '/wallpaper.jpg' }).image).toBe('/wallpaper.jpg')
    expect(resolveOptions({ image: undefined }).image).toBeNull()
  })
})

describe('liquid glass radius', () => {
  it('resolves percentages against the shorter side', () => {
    expect(resolveRadius('50%', 200, 80)).toBe(40)
    expect(resolveRadius('100%', 200, 80)).toBe(40)
    expect(resolveRadius('25%', 40, 80)).toBe(10)
    expect(resolveRadius('0%', 40, 80)).toBe(0)
  })

  it('keeps pixels and clamps them to half the shorter side', () => {
    expect(resolveRadius('12px', 200, 80)).toBe(12)
    expect(resolveRadius('999px', 200, 80)).toBe(40)
    expect(resolveRadius('10px 20px', 200, 80)).toBe(10)
    expect(resolveRadius('12', 200, 80)).toBe(12)
    expect(resolveRadius('10px / 30px', 200, 80)).toBe(10)
  })

  it('treats missing or unreadable radii as square corners', () => {
    for (const value of ['', '   ', 'auto', 'calc(4px + 2px)', null, undefined]) {
      expect(resolveRadius(value, 100, 100)).toBe(0)
    }
    expect(resolveRadius(Number.NaN, 100, 100)).toBe(0)
    expect(resolveRadius(-8, 100, 100)).toBe(0)
  })
})

describe('liquid glass shapes', () => {
  const origin = { left: 10, top: 20, width: 400, height: 300 }

  it('makes a shape local to the area', () => {
    const shape = shapeOf({ left: 60, top: 70, width: 100, height: 50 }, '8px', origin)
    expect(shape).toEqual({ x: 50, y: 50, w: 100, h: 50, r: 8 })
  })

  it('drops anything with no body left to refract', () => {
    expect(shapeOf({ left: 0, top: 0, width: 0, height: 40 }, '8px')).toBeNull()
    expect(shapeOf({ left: 0, top: 0, width: 40, height: 1.5 }, '8px')).toBeNull()
    expect(shapeOf({ left: 0, top: 0, width: 40, height: 40 }, '8px')).not.toBeNull()
  })

  it('caps the shape list, keeping the first ones asked for', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ x: i, y: 0, w: 10, h: 10, r: 2 }))
    expect(limitShapes(many)).toHaveLength(12)
    expect(limitShapes(many, 3).map((s) => s.x)).toEqual([0, 1, 2])
    expect(limitShapes([null, many[0], null, many[1]])).toHaveLength(2)
    expect(limitShapes(many, 0)).toHaveLength(1)
  })
})

describe('liquid glass theme colours', () => {
  it('reads hex and rgb tokens', () => {
    expect(parseColor('#fff')).toEqual([1, 1, 1])
    expect(parseColor('#F07A35')).toEqual([240 / 255, 122 / 255, 53 / 255])
    expect(parseColor('  #6a4bd6  ')).toEqual([106 / 255, 75 / 255, 214 / 255])
    expect(parseColor('rgb(255, 128, 0)')).toEqual([1, 128 / 255, 0])
    expect(parseColor('rgba(0 0 0 / 0.4)')).toEqual([0, 0, 0])
  })

  it('returns null for anything it cannot read', () => {
    for (const value of ['', 'red', 'color-mix(in srgb, #fff 50%, transparent)', null, undefined]) {
      expect(parseColor(value)).toBeNull()
    }
  })
})

describe('liquid glass fallback', () => {
  it('marks the plain CSS glass when WebGL2 is missing', () => {
    expect(glassClass(true)).toBe('glass-live')
    expect(glassClass(false)).toBe('glass-fallback')
  })

  it('reports no WebGL2 when the probe fails or throws', () => {
    expect(hasWebGL2(undefined)).toBe(false)
    const doc = { createElement: () => { throw new Error('no canvas') } } as unknown as Document
    expect(hasWebGL2(doc)).toBe(false)
    // A canvas that hands back no webgl2 context
    const bare = { createElement: () => ({ getContext: () => null }) } as unknown as Document
    expect(hasWebGL2(bare)).toBe(false)
  })
})

describe('liquid glass shader', () => {
  // A GLSL compile failure is invisible in the app: the area just falls back to CSS. These checks
  // catch the errors that would cause it (a missing brace, a uniform the JS never binds).
  it('declares every uniform the JS binds exactly once', () => {
    for (const name of GLASS_UNIFORMS) {
      const uniform = `u${name[0].toUpperCase()}${name.slice(1)}`
      const declared = FRAGMENT_SOURCE.match(new RegExp(`uniform\\s+\\w+\\s+${uniform}\\b`, 'g')) ?? []
      expect(declared, uniform).toHaveLength(1)
      expect(FRAGMENT_SOURCE).toContain(uniform) // and it is actually used
    }
  })

  it('has no uniform the JS forgets to bind', () => {
    const declared = [...FRAGMENT_SOURCE.matchAll(/uniform\s+\w+\s+(u\w+)/g)].map((m) => m[1])
    const bound = GLASS_UNIFORMS.map((name) => `u${name[0].toUpperCase()}${name.slice(1)}`)
    expect(declared.sort()).toEqual(bound.sort())
  })

  it('is a complete ES 3.00 program: version first, balanced braces, one main', () => {
    expect(FRAGMENT_SOURCE.startsWith('#version 300 es\n')).toBe(true)
    expect(VERTEX_SOURCE.startsWith('#version 300 es\n')).toBe(true)
    const opens = (FRAGMENT_SOURCE.match(/\{/g) ?? []).length
    const closes = (FRAGMENT_SOURCE.match(/\}/g) ?? []).length
    expect(opens).toBe(closes)
    expect(FRAGMENT_SOURCE.match(/void main\(\)/g)).toHaveLength(1)
    expect(FRAGMENT_SOURCE.match(/out vec4 fragColor;/g)).toHaveLength(1)
  })

  it('indexes its shape arrays only up to the cap', () => {
    // The array sizes come from MAX_GLASS_SHAPES; the loop bound must be the same number.
    expect(FRAGMENT_SOURCE).toContain(`vec4 uShapes[${MAX_GLASS_SHAPES}]`)
    expect(FRAGMENT_SOURCE).toContain(`float uRadii[${MAX_GLASS_SHAPES}]`)
    expect(FRAGMENT_SOURCE).toContain(`i < ${MAX_GLASS_SHAPES}`)
    expect((FRAGMENT_SOURCE.match(/uShapes\[i\]/g) ?? []).length).toBeGreaterThan(0)
  })
})

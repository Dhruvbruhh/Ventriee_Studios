import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DESIGN_SYSTEM_PATH } from '../../shared/designResearch'
import { parseColor } from '../../shared/a11y'
import type { ScannedFile } from '../../shared/security'

/**
 * The design system was asked for and never checked: a site could ignore it, or have none.
 * Reading the files is enough to tell, so no model is paid to look.
 */
const PLACES = [DESIGN_SYSTEM_PATH, 'docs/ventriee/design-system.md']

export function readDesignSystem(root: string): string | null {
  const at = PLACES.map((p) => join(root, p)).find((p) => existsSync(p))
  return at ? readFileSync(at, 'utf8') : null
}

/** What a design system must settle before anyone can build from it. */
export function designSystemGaps(doc: string | null): string[] {
  if (!doc) return [`${DESIGN_SYSTEM_PATH} was not written`]
  const needs: Array<[string, boolean]> = [
    ['colour values (at least 3)', new Set(doc.match(/#[0-9a-f]{3,8}\b|\b(?:oklch|hsla?|rgba?)\([^)]+\)/gi) ?? []).size >= 3],
    ['the font families', /\b(font|typeface|typography)/i.test(doc)],
    ['a spacing scale', /\bspacing\b/i.test(doc)],
    ['button states (hover, focus, disabled)', /\bfocus\b/i.test(doc) && /\bhover\b/i.test(doc)],
    ['phone and desktop layout rules', /\b(mobile|phone|breakpoints?|responsive)\b/i.test(doc)],
    ['a reduced-motion rule', /reduced?[- ]motion/i.test(doc)]
  ]
  return needs.filter(([, there]) => !there).map(([name]) => `${DESIGN_SYSTEM_PATH} does not settle ${name}`)
}

const STYLED = /\.(css|scss|less|html?|jsx|tsx|vue|svelte|astro)$/i
const NOT_THE_SITE = /(^|\/)(docs|tests?|__tests__|e2e|stories)\/|\.(test|spec|stories)\./i
const GENERIC_FONTS = /^(inherit|initial|unset|serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[\w-]+|-apple-system|blinkmacsystemfont|segoe ui|helvetica( neue)?|arial|roboto|times( new roman)?|georgia|courier( new)?|menlo|monaco|consolas|sfmono-regular|emoji|math)$/i
/** Colours a few steps apart are one colour to the eye. */
const NEAR = 24
const MAX_STRAY = 6

export function designIssues(doc: string | null, all: ScannedFile[]): string[] {
  if (!doc) return []
  const files = all.filter((f) => STYLED.test(f.path) && !NOT_THE_SITE.test(f.path))
  const issues: string[] = []

  const defined = (doc.match(/#[0-9a-f]{3,8}\b/gi) ?? []).map(parseColor).filter((c) => c !== null)
  if (defined.length >= 3) {
    const stray = new Map<string, string>()
    for (const f of files) for (const m of f.text.matchAll(/(?<![&\w/])#[0-9a-f]{3,8}\b/gi)) {
      const hex = m[0].toLowerCase()
      const c = parseColor(hex)
      // Greys, black and white are shades of the page, and an icon may carry its own maker's colours.
      if (!c || Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) < 16) continue
      if (!defined.some((d) => Math.abs(d.r - c.r) + Math.abs(d.g - c.g) + Math.abs(d.b - c.b) <= NEAR)) stray.set(hex, stray.get(hex) ?? f.path)
    }
    if (stray.size > MAX_STRAY) issues.push(`${stray.size} colours are not in ${DESIGN_SYSTEM_PATH}, such as ${[...stray].slice(0, 5).map(([hex, file]) => `${hex} (${file})`).join(', ')}. Use its colours`)
  }

  const fonts = new Map<string, string>()
  for (const f of files) {
    for (const m of f.text.matchAll(/font-family\s*:\s*["']?([^;"',}\n]+)/gi)) fonts.set(m[1]!.trim(), f.path)
    for (const m of f.text.matchAll(/import\s*\{([^}]+)\}\s*from\s*["']next\/font\/google["']/g)) for (const name of m[1]!.split(',')) fonts.set(name.trim().split(/\s+as\s+/)[0]!.replace(/_/g, ' '), f.path)
  }
  const written = doc.toLowerCase()
  if (/\b(font|typeface|typography)/i.test(doc)) for (const [font, file] of fonts) {
    if (!font || /^var\(|[{$]/.test(font) || GENERIC_FONTS.test(font) || /fallback|icon/i.test(font)) continue
    if (!written.includes(font.toLowerCase())) issues.push(`the font ${font} (${file}) is not in ${DESIGN_SYSTEM_PATH}. Use its fonts`)
  }

  if (!/gradient/i.test(doc)) {
    const at = files.find((f) => /\bfrom-(purple|violet|indigo|fuchsia)-\d+\b[^"'`\n]*\bto-(blue|indigo|pink|cyan|fuchsia|purple)-\d+\b/.test(f.text))
    if (at) issues.push(`a purple gradient in ${at.path} that the design system never asked for. It is the look every AI-made site has: use the design system's colours`)
  }
  return issues
}

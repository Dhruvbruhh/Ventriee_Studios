import { designReferences } from '../../shared/designResearch'
import { isLocalHost } from '../preview/browserSteps'

/**
 * What the award-winning sites of this niche are made of: their fonts, colours, type size, corners and
 * motion, read from the public HTML and CSS. Nothing of theirs is run, and nothing they wrote
 * reaches the agent, so a page cannot give it instructions. Studied once a week per niche.
 */
const SITES = 3
const WEEK = 7 * 86_400_000
const MAX_BYTES = 700_000
const MAX_CSS = 3

export interface StudyCache { kvGet(key: string): string | null | undefined; kvSet(key: string, value: string): void }
export interface SiteFacts { url: string; fonts: string[]; colours: string[]; largest: string; radii: string[]; motion: string[]; sections: number; video: boolean }

/** A site named by a gallery is a stranger's address: only the public web, never this computer or its network. */
export function publicUrl(raw: string, base?: string): URL | null {
  try {
    const url = new URL(raw, base)
    if (!/^https?:$/.test(url.protocol) || url.port || url.username || isLocalHost(url.hostname)) return null
    return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) && !/\.(local|internal|lan|home|arpa)$/i.test(url.hostname) ? url : null
  } catch { return null }
}

async function read(fetcher: typeof fetch, from: URL): Promise<string> {
  let url: URL | null = from
  const signal = AbortSignal.timeout(12_000)
  // Redirects are followed by hand, so one cannot lead into the owner's own network.
  for (let hop = 0; url && hop < 4; hop++) {
    const res: Response = await fetcher(url.href, { redirect: 'manual', signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; design-reference-reader)', accept: 'text/html,text/css' } })
    if (res.status >= 300 && res.status < 400) { url = publicUrl(res.headers.get('location') ?? '', url.href); continue }
    if (!res.ok || !res.body) return ''
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let text = ''
    while (text.length < MAX_BYTES) {
      const { done, value } = await reader.read()
      if (done) return text
      text += decoder.decode(value, { stream: true })
    }
    await reader.cancel().catch(() => undefined)
    return text
  }
  return ''
}

/** The sites on an Awwwards list page, by their own address. */
export function gallerySites(html: string, max = 8): string[] {
  const found = [...html.matchAll(/href="(https?:\/\/[^"]+)"[^>]*?data-visit-count-identifier-value="/g)].map((m) => publicUrl(m[1]!)?.href).filter((u): u is string => Boolean(u))
  return [...new Set(found)].slice(0, max)
}

const top = (values: string[], n: number) => {
  const count = new Map<string, number>()
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, n).map(([v]) => v)
}
const MOTION: Array<[string, RegExp]> = [
  ['GSAP', /\bgsap\b|ScrollTrigger/], ['Lenis smooth scroll', /\blenis\b/i], ['Three.js', /three(\.module)?(\.min)?\.js|THREE\./],
  ['Swiper', /\bswiper\b/i], ['Framer Motion', /framer-motion|data-framer/], ['Barba page transitions', /\bbarba\b/i], ['CSS keyframes', /@keyframes/]
]
const PLAIN = /^(var|inherit|initial|unset|serif|sans-serif|monospace|system-ui|ui-.*|-apple-system|blinkmacsystemfont|segoe ui.*|helvetica.*|arial|roboto|times.*|apple color emoji|.*(icon|swiper|awesome|fallback|emoji).*)$/i

export function siteFacts(url: string, html: string, css: string): SiteFacts {
  const all = `${css}\n${html}`
  // Letters, digits, spaces and hyphens only: a font name is the one word here a stranger chose.
  const fonts = [...all.matchAll(/font-family\s*:\s*["']?([A-Za-z][A-Za-z0-9 -]{1,38})/g)].map((m) => m[1]!.trim()).filter((f) => !PLAIN.test(f))
  const colours = [...css.matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi)].map((m) => { const h = m[0].toLowerCase(); return h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h })
  const px = [...css.matchAll(/font-size\s*:\s*(?:clamp\([^;}]*,\s*)?([\d.]+)(rem|px|vw)/gi)].map((m) => ({ n: Number(m[1]) * (m[2] === 'rem' ? 16 : m[2] === 'vw' ? 14.4 : 1) })).filter((s) => s.n < 400).map((s) => s.n)
  return {
    url, fonts: top(fonts, 3), colours: top(colours, 6),
    largest: px.length ? `${Math.round(Math.max(...px))}px` : '',
    radii: top([...css.matchAll(/border-radius\s*:\s*([\d.]+(?:px|rem|%))/gi)].map((m) => m[1]!), 2),
    motion: MOTION.filter(([, re]) => re.test(all)).map(([name]) => name),
    sections: (html.match(/<section\b/gi) ?? []).length,
    video: /<video\b/i.test(html)
  }
}

async function study(fetcher: typeof fetch, address: string): Promise<SiteFacts | null> {
  const url = publicUrl(address)
  if (!url) return null
  const html = await read(fetcher, url)
  if (html.length < 500) return null
  const sheets = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).filter((t) => /stylesheet/i.test(t))
    .map((t) => publicUrl((/href\s*=\s*["']([^"']+)["']/i.exec(t)?.[1] ?? '').replace(/&amp;/g, '&'), url.href)).filter((u): u is URL => Boolean(u)).slice(0, MAX_CSS)
  const css = (await Promise.all(sheets.map((s) => read(fetcher, s).catch(() => '')))).join('\n') + [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n')
  const facts = siteFacts(url.origin, html, css)
  return facts.fonts.length || facts.colours.length ? facts : null
}

export function studyBlock(niche: string, sites: SiteFacts[]): string {
  if (!sites.length) return ''
  const line = (s: SiteFacts) => [
    s.fonts.length && `fonts ${s.fonts.join(', ')}`, s.colours.length && `colours ${s.colours.join(' ')}`, s.largest && `largest type ${s.largest}`,
    s.radii.length && `corners ${s.radii.join(', ')}`, s.sections && `${s.sections} sections`, s.motion.length && `motion: ${s.motion.join(', ')}`, s.video && 'uses video'
  ].filter(Boolean).join('; ')
  return `## What award-level ${niche === 'general' ? '' : `${niche} `}sites are built from (read by Ventriee from their public pages)
${sites.map((s) => `- ${s.url}: ${line(s)}`).join('\n')}
Use this to judge how bold the type, how small the palette and how much motion this field carries. Decide for this brand; never copy one of them.

`
}

/** '' when the sites cannot be reached: the designer then works from the brief, as before. */
export async function studyReferences(idea: string, cache: StudyCache, fetcher: typeof fetch = fetch, now = Date.now()): Promise<string> {
  const { niche, urls } = designReferences(idea)
  const key = `designStudy:${niche}`
  try {
    const kept = JSON.parse(cache.kvGet(key) ?? 'null') as { at: number; sites: SiteFacts[] } | null
    if (kept && now - kept.at < WEEK) return studyBlock(niche, kept.sites)
  } catch { /* unreadable: study again */ }
  const gallery = publicUrl(urls[0]!)
  const addresses = gallery ? gallerySites(await read(fetcher, gallery).catch(() => '')) : []
  const sites = (await Promise.all(addresses.map((a) => study(fetcher, a).catch(() => null)))).filter((s): s is SiteFacts => s !== null).slice(0, SITES)
  if (sites.length) cache.kvSet(key, JSON.stringify({ at: now, sites }))
  return studyBlock(niche, sites)
}

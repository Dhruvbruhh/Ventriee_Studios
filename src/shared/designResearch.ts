/**
 * Niche design research for UI work: map the idea to real Awwwards categories and
 * gallery searches, and tell the designer to turn what it finds into a written
 * design system the frontend must follow. Deterministic, no network, no tokens.
 */

// Category slugs checked against awwwards.com/websites/ on 2026-12-22.
const NICHES: Array<[string, RegExp]> = [
  ['sports', /\b(gyms?|fitness|yoga|pilates|sports?|athlet\w*|crossfit|martial arts|running|cycling)\b/i],
  ['hotel-restaurant', /\b(restaurants?|cafe|café|bar|bistro|hotels?|resorts?|hospitality|bakery)\b/i],
  ['food-drink', /\b(food|drinks?|coffee|wine|brewery|recipes?|grocery)\b/i],
  ['fashion', /\b(fashion|clothing|apparel|jewel\w*|beauty|cosmetics|salon)\b/i],
  ['real-estate', /\b(real estate|property|properties|realtor|rentals?|apartments?)\b/i],
  ['architecture', /\b(architect\w*|interior design|construction)\b/i],
  ['e-commerce', /\b(shop|store|e-?commerce|products? catalog\w*|checkout|cart)\b/i],
  ['portfolio', /\b(portfolio|personal site|resume|cv)\b/i],
  ['music-sound', /\b(music|band|musician|podcast|audio|dj)\b/i],
  ['film-tv', /\b(film|movie|cinema|tv|video production|studio reel)\b/i],
  ['culture-education', /\b(school|courses?|education|learning|university|tutor\w*|museum)\b/i],
  ['games-entertainment', /\b(games?|gaming|esports|entertainment)\b/i],
  ['events', /\b(events?|conference|festival|wedding|meetup|tickets?)\b/i],
  ['luxury', /\b(luxury|premium brand|watches|yachts?)\b/i],
  ['photography', /\b(photograph\w*|photo studio)\b/i],
  ['magazine-newspaper-blog', /\b(blog|magazine|news\w*|journal)\b/i],
  ['social-responsibility', /\b(non-?profit|charity|ngo|foundation|climate)\b/i],
  ['startups', /\b(startup|launch|waitlist)\b/i],
  ['technology', /\b(saas|software|ai|app|platform|developer tool|api)\b/i],
  ['business-corporate', /\b(agency|consult\w*|law firm|accounting|corporate|clinic|dental)\b/i]
]

export interface DesignReferences {
  niche: string
  urls: string[]
}

/** Reference galleries for the idea's niche, most specific first. */
export function designReferences(idea: string): DesignReferences {
  const hit = NICHES.find(([, re]) => re.test(idea))
  const word = hit ? (hit[1].exec(idea)?.[0] ?? hit[0]).toLowerCase() : ''
  const urls = [
    hit ? `https://www.awwwards.com/websites/${hit[0]}/` : 'https://www.awwwards.com/websites/sites_of_the_day/',
    word ? `https://godly.website/?search=${encodeURIComponent(word)}` : 'https://godly.website/',
    'https://www.awwwards.com/websites/sites_of_the_month/'
  ]
  // Galleries by format (all checked live 2026-12-22); a few, so the designer studies instead of skimming.
  if (/\b(mobile|ios|android|phone app)\b/i.test(idea)) urls.push('https://mobbin.com/', 'https://pageflows.com/', 'https://appllama.com/')
  else if (/\b(one-?page|landing|single[- ]page|launch|waitlist)\b/i.test(idea)) urls.push('https://onepagelove.com/', 'https://landing.love/', 'https://land-book.com/')
  else if (/\b(saas|dashboard|app|platform|software|tool)\b/i.test(idea)) urls.push('https://refero.design/', 'https://www.lapa.ninja/')
  if (/\b(dark|night|neon|cyber)\b/i.test(idea)) urls.push('https://www.darkmodedesign.com/')
  if (/\b(minimal|clean|simple)\b/i.test(idea)) urls.push('https://minimal.gallery/')
  return { niche: hit?.[0] ?? 'general', urls: urls.slice(0, 6) }
}

/** Award sites listed on a rendered Awwwards gallery page ("[![Name](thumb)](…/sites/slug)"), deduplicated, capped. */
export function galleryEntries(markdown: string, max = 12): Array<{ name: string; url: string }> {
  const out = new Map<string, string>()
  for (const m of markdown.matchAll(/\[!\[([^\]]{1,80})\]\([^)]*\)\]\((https:\/\/www\.awwwards\.com\/sites\/[a-z0-9-]+)\/?\)/gi)) {
    if (!out.has(m[2])) out.set(m[2], m[1].trim())
    if (out.size >= max) break
  }
  return [...out].map(([url, name]) => ({ name, url }))
}

export const DESIGN_SYSTEM_PATH = 'docs/ventriee/design-system.md'

/** Prompt block: designers research and write the system, frontend follows it. '' for other roles. */
export function designResearchBlock(role: string, idea: string): string {
  if (role === 'designer') {
    const ref = designReferences(idea)
    // shortcut: without Moli installed, workers without web access (API engines) only get the URLs, not the pages.
    return `## Design research (do this before any visual decision)
Niche: ${ref.niche}. Study award-level references for it:
${ref.urls.map((u) => `- ${u}`).join('\n')}
1. Open 3 to 5 sites from these pages that fit the brief's audience. If you cannot browse, say so and work from the brief.
2. For each, note one pattern worth borrowing (layout, type pairing, colour, motion, navigation) and why it fits this brief. Never copy a site's look, copy or assets.
3. Write ${DESIGN_SYSTEM_PATH}: references with the pattern taken from each; colour tokens with WCAG AA contrast pairs; type scale (display + text family, sizes, line heights); spacing scale; radius and shadow; motion durations and easing with a reduced-motion rule; the core components (buttons, inputs, cards, navigation) with states.
4. Make the direction distinctive for this brand, not a template.
`
  }
  if (role === 'frontend') return `## Design system\nIf ${DESIGN_SYSTEM_PATH} exists, read it first and use its tokens and components exactly. Report any gap instead of inventing new values.\n`
  return ''
}

import { RESOURCE_CATALOG } from './resources'

/** Roles that build what a visitor sees. Specialists keep their base role, so they qualify too. */
const UI_ROLES = new Set(['designer', 'frontend'])

/**
 * The design kit for UI workers: house rules against the generic AI look, plus the
 * vetted libraries and asset sources from the resource catalogue (one list, so the
 * Resources panel and the prompt never disagree). '' for every other role.
 */
export function designKitBlock(role: string): string {
  if (!UI_ROLES.has(role)) return ''
  const pick = (cats: string[]) =>
    RESOURCE_CATALOG.filter((e) => cats.includes(e.category) && e.agents.includes(role))
      .map((e) => `- ${e.name}: ${e.description}${e.install ? ` Install: \`${e.install}\`.` : ''} ${e.url}`)
      .join('\n')
  return `## Design kit
Rules:
- Prefer what the project already uses (check package.json). Otherwise pick from the lists below; do not add a second library for the same job.
- Build a brand-specific look: one typeface pair (display + text) from Fontsource, a 4/8 px spacing scale, a small colour system with accessible contrast (WCAG AA), one icon set used throughout.
- Avoid the generic AI look: no purple-to-blue or random gradients, no glass on everything, no cards nested in cards, no card grids for content that is not a list, no emoji as icons, not Inter as the display face by default, not the same fade-up on every section, no motion without a purpose. Respect prefers-reduced-motion.
- Ship the basics a real site has: a unique title and meta description per page, one h1, a favicon, Open Graph tags, a custom 404, loading, empty and error states, alt text on every image, compressed images.
- Real copy for the brief, never lorem ipsum. Every image gets meaningful alt text.
- Images: only from the sources below, under their licence. If you cannot fetch files, write a CSS/SVG composition instead of a broken link, and list each wanted image (subject, size, source) in ASSETS.md.
- Record every third-party asset (source URL, licence) in ASSETS.md.

Components and motion:
${pick(['Components', 'Animation', 'UI'])}

Assets:
${pick(['Assets'])}
`
}

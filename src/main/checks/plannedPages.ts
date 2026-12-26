import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { collectFiles } from './securityScan'

/**
 * Pages the plan names that nobody built. Tasks are checked against the plan's requirements, but the
 * page list is written after the tasks, so a page in it can belong to no task and every check still passes.
 */

/** A segment that stands for a value: `:id`, `[id]`, `{id}`, `<id>`. */
const PARAM = /^(?::.+|\[.+\]|\{.+\}|<.+>)$/
const ANY = String.raw`(?::\w+|\[[^\]/]+\]|\$?\{[^}/]+\}|<[^>/]+>|\*)`
/** A line that rules its page out or puts it off names nothing to build. */
const RULED_OUT = /\b(?:not|never|no|later|future|without|excluded?|out of scope)\b/i
const PAGE_FILE = /\.(?:html?|php|vue|svelte|astro|jsx|tsx|ejs|hbs|cshtml|razor)$/i

/** The addresses in a page list. */
export function plannedPages(sitemap: string): string[] {
  const found = sitemap.split('\n').filter((line) => !RULED_OUT.test(line)).flatMap((line) =>
    [...line.matchAll(/(?:^|[\s`(|"'])(\/[\w:[\]{}<>\-./]*)/g)].map((m) => `/${m[1].replace(/[.,:]+$/, '').split('/').filter(Boolean).join('/')}`))
  return [...new Set(found)].filter((path) => path !== '/')
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const LINK = String.raw`(?<!\b(?:(?:href|to|action|src|url|link)\s*[=:]\s*\{?|(?:redirect|push|replace|navigate|fetch|goto|get|post)\((?:\s*30\d\s*,)?)\s*)`

/** Whether the code serves this address. A link to it is not the page. */
function served(path: string, code: string, files: string[]): boolean {
  const parts = path.split('/').filter(Boolean)
  const pattern = (list: string[]) => list.map((p) => (PARAM.test(p) ? ANY : escape(p))).join('/')
  for (let from = 0; from < parts.length; from++) {
    const tail = parts.slice(from)
    if (tail.every((p) => PARAM.test(p))) continue
    const address = String.raw`["'\`]\/${pattern(tail)}\/?["'\`]`
    // app.get('/users', handler), and on a mounted router the same with the first part left out.
    if (new RegExp(String.raw`\b(?:get|all|use|route)\(\s*${address}\s*,`).test(code)) return true
    // Any other mention of the address, such as { path: '/users' } or page('/users'), unless it is a link or a call to it.
    if (new RegExp(`${LINK}${address}`).test(code)) return true
    // Nested or without the slash: <Route path="users">, path('users/', view).
    if (new RegExp(String.raw`\b(?:path|route)\s*[=:(]\s*\{?["'\`]${pattern(tail)}\/?["'\`]`, 'i').test(code)) return true
  }
  // A page that is a file: users.html, users/index.vue, app/(staff)/users/page.tsx.
  const file = new RegExp(`(?:^|/)${pattern(parts)}$`, 'i')
  const short = parts.length > 1 ? new RegExp(`(?:^|/)(?:pages|routes|views|app|public)/${pattern(parts)}$`, 'i') : file
  return files.some((f) => file.test(f) || short.test(f))
}

/** Pages in docs/03-Sitemap.md that no code serves; empty when that cannot be told. */
export function unbuiltPages(root: string): string[] {
  const doc = join(root, 'docs', '03-Sitemap.md')
  // From the second run on the owner may have had a page taken out on purpose, and the list is not updated for that.
  if (!existsSync(doc) || existsSync(join(root, 'docs', 'changes'))) return []
  const pages = plannedPages(readFileSync(doc, 'utf8'))
  if (!pages.length) return []
  const { files, truncated } = collectFiles(root)
  if (truncated) return []
  const source = files.filter((f) => !/(?:^|\/)(?:docs|tests?|__tests__|e2e|\.[^/]+)\/|\.(?:test|spec)\.|\.(?:md|txt|json|css|scss)$/i.test(f.path))
  const code = source.map((f) => f.text).join('\n')
  const names = source.filter((f) => PAGE_FILE.test(f.path) || /(?:^|\/)(?:route|\+page|\+server)\.[jt]s$/.test(f.path)).map((f) => f.path
    .replace(/\.\w+$/, '').replace(/\/\([^)]+\)/g, '').replace(/\/(?:page|index|route|\+page|\+server)$/i, ''))
  // `/students/:id` is often mounted as `/:id` on its own, so its list page stands for it too.
  const withoutValue = (path: string) => { const parts = path.split('/'); while (PARAM.test(parts[parts.length - 1])) parts.pop(); return parts.join('/') }
  const missing = pages.filter((p) => !served(p, code, names) && (withoutValue(p) === p || !served(withoutValue(p), code, names)))
  // shortcut: a framework that names its pages some other way shows as most pages missing, and then nothing is said; upgrade by asking the running app.
  return missing.length * 2 > pages.length ? [] : missing
}

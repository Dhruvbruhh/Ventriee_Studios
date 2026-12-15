/**
 * Meaning-aware skill matching, deterministic and free. BM25 sees words, so "a login
 * form with email and password" looks like an email task. This layer reads the brief
 * as concepts first:
 *   - phrase rules rewrite what a phrase means ("email/password" is credentials, not mail),
 *   - a small concept table tags the brief and every skill (auth, testing, email...),
 *   - a skill whose dominant concept is narrow (email, payments, deploy...) and absent
 *     from the brief is dropped, and so is one named for a stack the brief does not use,
 *   - what is left is BM25 over the brief plus its concept words, boosted per shared concept.
 * It plugs into skillMatch as a SkillScorer, so per-task matching and the registry agree.
 */
import { bm25SkillScorer, type SkillCandidate, type SkillScorer } from '../skillMatch'

interface Concept {
  id: string
  /** What in a brief means this concept. */
  brief: RegExp
  /** What in a skill's name or description marks it as about this concept. */
  tag: RegExp
  /** Words added to the query when the brief has this concept. */
  adds: string
  /** A narrow skill (all about email, say) only fits a brief that has the concept. */
  narrow: boolean
}

const CONCEPTS: Concept[] = [
  { id: 'auth', narrow: true, adds: 'authentication login password security',
    brief: /\b(log ?ins?|sign ?(in|up)|authenticat\w*|passwords?|passwd|bcrypt|argon2|jwt|oauth\w*|credentials?|2fa|mfa|sessions?)\b/,
    tag: /\b(auth\w*|log ?ins?|passwords?|jwt|oauth\w*|sessions?|credentials?)\b/ },
  { id: 'security', narrow: false, adds: 'security vulnerability review',
    brief: /\b(secur\w*|vulnerab\w*|owasp|xss|csrf|injections?|threats?|pentest\w*|harden\w*|bcrypt|argon2)\b/,
    tag: /\b(secur\w*|vulnerab\w*|owasp|xss|csrf|injections?|threats?|pentest\w*|harden\w*)\b/ },
  { id: 'testing', narrow: false, adds: 'testing tdd test-driven coverage',
    brief: /\b(tests?|testing|tdd|test-driven|coverage|regressions?|e2e|unit)\b/,
    tag: /\b(tests?|testing|tdd|test-driven|coverage|e2e|playwright|jest|vitest)\b/ },
  { id: 'review', narrow: false, adds: 'review',
    brief: /\breview\w*\b/, tag: /\breview\w*\b/ },
  { id: 'email', narrow: true, adds: 'email',
    brief: /\b(send(ing|s)? (an? )?e-?mails?|e-?mails? (sending|delivery|templates?|campaigns?|notifications?)|newsletters?|smtp|mailbox|inbox|transactional|mailtrap|sendgrid)\b/,
    tag: /\b(e-?mails?|mail|mailbox|inbox|smtp|newsletters?|mailtrap)\b/ },
  { id: 'agent-config', narrow: true, adds: 'claude configuration',
    brief: /(claude code|\.claude\b|claude\.md|agent config\w*|mcp servers?|agentshield)/,
    tag: /(claude code|\.claude\b|claude\.md|settings\.json|agentshield|mcp servers?)/ },
  { id: 'deploy', narrow: true, adds: 'deploy',
    brief: /\b(deploy\w*|hosting|netlify|vercel|cloudflare|docker\w*|kubernetes|k8s|ci\/cd)\b/,
    tag: /\b(deploy\w*|netlify|vercel|cloudflare|docker\w*|kubernetes|k8s|helm)\b/ },
  { id: 'payments', narrow: true, adds: 'payments',
    brief: /\b(payments?|checkout|stripe|billing|subscriptions?|invoices?)\b/,
    tag: /\b(payments?|checkout|stripe|billing|subscriptions?|invoices?)\b/ },
  { id: 'marketing', narrow: true, adds: 'marketing',
    brief: /\b(marketing|seo|campaigns?|copywriting|social media|ads)\b/,
    tag: /\b(marketing|seo|campaigns?|copywrit\w*|social media|brand\w*)\b/ },
  { id: 'docs', narrow: false, adds: 'documentation',
    brief: /\b(docs|documentation|readme|changelog|guides?)\b/,
    tag: /\b(docs|documentation|readme|changelog)\b/ },
  { id: 'ui', narrow: true, adds: 'frontend ui',
    brief: /\b(ui|ux|frontend|front-end|pages?|layouts?|css|design\w*|components?|animations?|forms?)\b/,
    tag: /\b(ui|ux|frontend|front-end|css|design\w*|components?|animations?|tailwind|figma)\b/ },
  { id: 'database', narrow: true, adds: 'database',
    brief: /\b(databases?|db|sql|postgres\w*|mysql|sqlite|mongo\w*|schemas?|migrations?|orm|prisma)\b/,
    tag: /\b(databases?|sql|postgres\w*|mysql|sqlite|mongo\w*|migrations?|orm|prisma)\b/ },
  { id: 'mobile', narrow: true, adds: 'mobile',
    brief: /\b(mobile|ios|android|react native|swiftui)\b/, tag: /\b(mobile|ios|android|react native|swiftui)\b/ },
  { id: 'ai', narrow: true, adds: 'ai llm',
    brief: /\b(llms?|ai|gpt|prompts?|rag|embeddings?|agents?|chatbots?)\b/,
    // Not "agents": ECC and Agent Skills descriptions say it about everything.
    tag: /\b(llms?|ai|prompts?|rag|embeddings?)\b/ }
]

/**
 * Phrases whose words mislead: "email/password" and "login with email" are credentials,
 * not mail. Rewritten before anything is matched.
 */
const REWRITES: Array<[RegExp, string]> = [
  [/\be-?mail(?: address)?\s*(?:\/|and|&|\+|or)\s*passwords?\b/g, 'credentials password'],
  [/\b(?:user ?name|login)\s*(?:\/|and|&|\+|or)\s*passwords?\b/g, 'credentials password'],
  [/\b(log ?in|sign ?(?:in|up))\s+(?:with|via|using|by)\s+(?:an?\s+|their\s+|your\s+)?e-?mail(?: address)?\b/g, '$1 credentials'],
  [/\bnext\.js\b/g, 'nextjs'],
  [/\bc\+\+/g, 'cpp']
]

/**
 * Languages and frameworks that appear in skill names (fastapi-reviewer, react-test).
 * A skill named for a stack the brief never mentions is left out.
 */
const STACKS = new Set(['python', 'django', 'fastapi', 'flask', 'laravel', 'php', 'rails', 'ruby', 'java', 'spring', 'springboot', 'quarkus',
  'kotlin', 'go', 'golang', 'rust', 'cpp', 'csharp', 'dotnet', 'swift', 'swiftui', 'flutter', 'dart', 'react', 'vue', 'angular', 'svelte',
  'nextjs', 'nuxt', 'express', 'nestjs', 'android', 'ios', 'unity', 'elixir', 'scala', 'perl', 'fsharp', 'arkts', 'typescript', 'node', 'bun', 'deno', 'gradle', 'maven'])

/** The brief as it means, with misleading phrases rewritten. */
export function normalizeBrief(text: string): string {
  return REWRITES.reduce((t, [re, to]) => t.replace(re, to), text.toLowerCase())
}

export function briefConcepts(text: string): Set<string> {
  const t = normalizeBrief(text)
  return new Set(CONCEPTS.filter((c) => c.brief.test(t)).map((c) => c.id))
}

const count = (re: RegExp, text: string) => text.match(new RegExp(re.source, 'g'))?.length ?? 0

/** Every concept a skill touches, and the ones it is mostly about (in its name, twice in its text, or in its first five words). */
export function skillConcepts(skill: Pick<SkillCandidate, 'name' | 'description'>): { all: Set<string>; dominant: Set<string> } {
  const name = skill.name.toLowerCase().replace(/[-_]+/g, ' ')
  const desc = skill.description.toLowerCase()
  const lead = desc.split(/\s+/).slice(0, 5).join(' ')
  const all = new Set<string>()
  const dominant = new Set<string>()
  for (const c of CONCEPTS) {
    const inName = c.tag.test(name)
    const hits = count(c.tag, desc)
    if (inName || hits) all.add(c.id)
    if (inName || hits >= 2 || c.tag.test(lead)) dominant.add(c.id)
  }
  return { all, dominant }
}

export function offStack(name: string, briefText: string): boolean {
  const words = new Set(normalizeBrief(briefText).match(/[a-z0-9]+/g) ?? [])
  return name.toLowerCase().split(/[^a-z0-9]+/).some((w) => STACKS.has(w) && !words.has(w))
}

/**
 * How many of the brief's concepts a skill is mostly about; 0 when the brief names none.
 * A passing mention does not count: "session logs" is not a login topic.
 */
export function sharedConcepts(briefText: string, skill: Pick<SkillCandidate, 'name' | 'description'>): number {
  const brief = briefConcepts(briefText)
  return [...skillConcepts(skill).dominant].filter((c) => brief.has(c)).length
}

/** True when the skill is mostly about a narrow concept the brief does not have, or about another stack. */
export function offConcept(briefText: string, skill: Pick<SkillCandidate, 'name' | 'description'>): boolean {
  if (offStack(skill.name, briefText)) return true
  const brief = briefConcepts(briefText)
  return CONCEPTS.some((c) => c.narrow && !brief.has(c.id) && skillConcepts(skill).dominant.has(c.id))
}

/** Per shared concept, a skill's BM25 score grows by this share. */
const SHARED_BOOST = 0.6

export const conceptSkillScorer: SkillScorer = {
  id: 'concepts+bm25',
  score(task, skills) {
    const concepts = briefConcepts(task)
    const query = [normalizeBrief(task), ...CONCEPTS.filter((c) => concepts.has(c.id)).map((c) => c.adds)].join(' ')
    const base = bm25SkillScorer.score(query, skills)
    return skills.map((s, i) => {
      if (!(base[i] > 0) || offConcept(task, s)) return 0
      const shared = [...skillConcepts(s).all].filter((c) => concepts.has(c)).length
      // A brief with concepts and a skill that shares none is a word match only: keep it, ranked low.
      const factor = concepts.size && !shared ? 0.5 : 1 + SHARED_BOOST * shared
      return base[i] * factor
    })
  }
}

/**
 * Skills Ventriee knows by heart: picked from their makers' own repositories, each fixed to
 * one exact commit so what was checked is what gets installed. A build takes the ones its brief
 * calls for without asking; anything found elsewhere still waits for the owner.
 * To update: change a commit below, then run LIVE_SKILLS=1 npx vitest run tests/trusted-skills.test.ts
 */

/** Repository -> the commit that was checked, and its licence. */
const REPOS: Record<string, { commit: string; licence: string }> = {
  'anthropics/skills': { commit: '719bc4d770751e89b8937629f83a2f87bcdef070', licence: 'see LICENSE.txt in the skill' },
  'vercel-labs/agent-skills': { commit: '18e8440f8e9eebe072fe1617bf19af957e942a97', licence: 'none stated' },
  'supabase/agent-skills': { commit: 'c9be0e931b7930f7d02126d04774d904c381e7d7', licence: 'MIT' },
  'neondatabase/agent-skills': { commit: '5f2ade383126f871c904c69c166b07026709302a', licence: 'Apache-2.0' },
  'firebase/agent-skills': { commit: '0cda37b501bfe644b95e821bbf872de4f6efe820', licence: 'Apache-2.0' },
  'better-auth/skills': { commit: '20c9e88a5c007461a703f1c213572b073196113e', licence: 'none stated' },
  'stripe/ai': { commit: '335fe82ee80360ef58431ed621446dcc5ecad105', licence: 'MIT' },
  'resend/resend-skills': { commit: '293d255481a8fb8133f8c7b5365f67088d419097', licence: 'MIT' },
  'expo/skills': { commit: '759923e0f388dbdab41d014a47fbf87a74bf6621', licence: 'MIT' },
  'flutter/agent-plugins': { commit: '4525385100af3536abbe04230bcf2fea265ae56d', licence: 'BSD-3-Clause' },
  'greensock/gsap-skills': { commit: 'aed9cfd3277740755f6bfc1155c7aa645403b760', licence: 'MIT' },
  'cloudflare/skills': { commit: '632f781b4a1f889050af7dbf70e83375135ba1ad', licence: 'Apache-2.0' },
  'netlify/context-and-tools': { commit: 'ad0f24fd0e373f67a7db9d28b9dea81c6ca67aa6', licence: 'MIT' },
  'google-gemini/gemini-skills': { commit: 'f4f25e3c8b55af599231b0a00f97dfd56d031cb2', licence: 'Apache-2.0' },
  'huggingface/skills': { commit: 'a36995947892afcd42e27f168c9d9962f54ff273', licence: 'Apache-2.0' },
  'addyosmani/web-quality-skills': { commit: 'afa8da942115f2961fdbfa80807ea0b232ff6c00', licence: 'MIT' },
  'github/awesome-copilot': { commit: '72b50b3a8e3730d0d4f715cb8202740894414f74', licence: 'MIT' },
  'wshobson/agents': { commit: 'd9eccf7799950541315c3dfc164cdd31da736e5b', licence: 'MIT' },
  'leonxlnx/taste-skill': { commit: '033b4aa63209158a6a8dd90c8a20bc2e782efbca', licence: 'MIT' },
  'freshtechbro/claudedesignskills': { commit: '1da73febff0c3e1dfefc07f8a5ef8f7d1dfdb6cd', licence: 'MIT' },
  'patch-gg/pixelfx': { commit: '5294518ce7c72e48b6100a744596e0acf57f2826', licence: 'MIT' }
}

export interface TrustedSkill {
  /** owner/repo@skill, the same form skills.sh uses. */
  ref: string
  owner: string
  repo: string
  /** Folder name it is installed under. */
  skill: string
  /** Folder inside the repository. */
  path: string
  commit: string
  licence: string
  url: string
  /** One plain line for the owner. */
  about: string
  /** Words in a brief, stack or package list that call for it. */
  needs: RegExp
}

const t = (from: string, path: string, about: string, needs: RegExp, skill = path.split('/').pop()!): TrustedSkill => {
  const [owner, repo] = from.split('/')
  const { commit, licence } = REPOS[from]
  return { ref: `${from}@${skill}`, owner, repo, skill, path, commit, licence, url: `https://github.com/${from}/tree/${commit}/${path}`, about, needs }
}

const SITE = /\b(web ?sites?|web ?apps?|landing|home ?page|web ?pages?|portfolio|blog|online (store|shop)|e-?commerce|storefront|dashboard|saas|booking|marketplace|web)\b/i
const PUBLIC_SITE = /\b(web ?sites?|landing|home ?page|portfolio|blog|online (store|shop)|e-?commerce|storefront|seo|google search)\b/i

/** Order matters: when a brief calls for more than one build may take, the first ones win. */
export const TRUSTED_SKILLS: TrustedSkill[] = [
  t('anthropics/skills', 'skills/frontend-design', 'Makes pages look designed, not generic', SITE),
  t('github/awesome-copilot', 'skills/game-engine', 'Browser games with canvas, physics and collisions', /\b(browser|web|html5|canvas|2d|arcade|puzzle|platformer|snake|chess)\b.{0,40}\bgames?\b|\b(phaser|pixi)\b/i),
  t('wshobson/agents', 'plugins/game-development/skills/godot-gdscript-patterns', 'Godot games', /\b(godot|gdscript)\b/i),
  t('wshobson/agents', 'plugins/game-development/skills/unity-ecs-patterns', 'Unity games', /\bunity ?(3d|engine|game|ecs|dots)\b/i),
  t('patch-gg/pixelfx', 'skills/pixelfx', 'Pixel art effects and sprite animations', /\b(pixel[- ]?art|sprites?|8[- ]?bit|retro game)\b/i),
  t('freshtechbro/claudedesignskills', '.claude/skills/threejs-webgl', '3D scenes in the browser', /\b(three\.?js|webgl|3d (web ?sites?|pages?|scenes?|models?|hero|viewer|product|animations?))\b/i),
  t('freshtechbro/claudedesignskills', '.claude/skills/react-three-fiber', '3D scenes in React', /\b(react[- ]three[- ]fiber|r3f)\b|@react-three\//i),
  t('expo/skills', 'plugins/expo/skills/expo-native-ui', 'Phone app screens that feel native', /\b(expo|react[ -]native|(mobile|phone|ios|android) apps?|app for (ios|android|phones?))\b/i),
  t('expo/skills', 'plugins/expo/skills/expo-router', 'Moving between screens in a phone app', /\b(expo|react[ -]native|(mobile|phone|ios|android) apps?)\b/i),
  t('flutter/agent-plugins', 'skills/flutter-apply-architecture-best-practices', 'How to structure a Flutter app', /\bflutter\b/i),
  t('flutter/agent-plugins', 'skills/flutter-build-responsive-layout', 'Flutter screens that fit every size', /\bflutter\b/i),
  t('stripe/ai', 'skills/stripe-best-practices', 'Taking card payments with Stripe', /\bstripe\b/i),
  t('wshobson/agents', 'plugins/payment-processing/skills/paypal-integration', 'Taking payments with PayPal', /\bpaypal\b/i),
  t('wshobson/agents', 'plugins/payment-processing/skills/billing-automation', 'Subscriptions, invoices and renewals', /\b(subscriptions?|recurring (payments?|billing)|invoic(es?|ing)|billing)\b/i),
  t('supabase/agent-skills', 'skills/supabase-postgres-best-practices', 'Fast and safe Postgres tables', /\b(supabase|postgres(ql)?|drizzle|prisma)\b/i),
  t('neondatabase/agent-skills', 'skills/neon-postgres', 'Postgres on Neon', /\bneon (postgres|database|db)\b|@neondatabase\b/i),
  t('firebase/agent-skills', 'skills/firebase-firestore', 'Firestore data and its rules', /\b(firebase|firestore)\b/i),
  t('firebase/agent-skills', 'skills/firebase-auth-basics', 'Sign-in with Firebase', /\bfirebase\b/i),
  t('better-auth/skills', 'better-auth/best-practices', 'Sign-in with Better Auth', /\bbetter[- ]?auth\b/i, 'better-auth-best-practices'),
  t('wshobson/agents', 'plugins/developer-essentials/skills/auth-implementation-patterns', 'Accounts, sessions and who may do what', /\b(log ?ins?|sign[- ]?(in|up)|(user|customer|member|student|staff|admin)s? accounts?|(create|have|make) (an )?accounts?|authentication|members? area)\b/i),
  t('vercel-labs/agent-skills', 'skills/react-best-practices', 'Fast React and Next.js code', /\b(react(?![ -]native)|next\.?js)\b/i, 'vercel-react-best-practices'),
  t('wshobson/agents', 'plugins/frontend-mobile-development/skills/nextjs-app-router-patterns', 'Next.js pages and data loading', /\bnext\.?js\b/i),
  t('addyosmani/web-quality-skills', 'skills/seo', 'Being found on Google', PUBLIC_SITE),
  t('addyosmani/web-quality-skills', 'skills/accessibility', 'Pages everyone can use', SITE),
  t('wshobson/agents', 'plugins/ui-design/skills/responsive-design', 'Pages that fit phones and big screens', SITE),
  t('greensock/gsap-skills', 'skills/gsap-core', 'Smooth animation with GSAP', /\b(gsap|animat(ed|ions?)|parallax)\b/i),
  t('greensock/gsap-skills', 'skills/gsap-scrolltrigger', 'Things that move as you scroll', /\b(scroll[- ]?(trigger|animations?|effects?|driven|story(telling)?)|parallax|(as|when|while) (you|they|people|visitors|users) scroll)\b/i),
  t('greensock/gsap-skills', 'skills/gsap-react', 'GSAP animation inside React', /\bgsap\b(?=[^]*\breact|[^]*\bnext\.?js)|\b(react|next\.?js)\b[^]*\bgsap\b|@gsap\/react/i),
  t('wshobson/agents', 'plugins/business-analytics/skills/kpi-dashboard-design', 'Dashboards that show the right numbers', /\b(dashboards?|analytics|kpis?|reports? and charts?)\b/i),
  t('wshobson/agents', 'plugins/llm-application-dev/skills/rag-implementation', 'AI that answers from your own documents', /\b(rag|knowledge base|(chat|ask|answers?) .{0,30}\b(documents?|docs|pdfs?|files))\b/i),
  t('google-gemini/gemini-skills', 'skills/gemini-api-dev', 'AI features with Gemini', /\bgemini\b/i),
  t('huggingface/skills', 'skills/transformers-js', 'AI models that run in the browser', /\btransformers\.?js\b/i),
  t('anthropics/skills', 'skills/mcp-builder', 'Building MCP servers', /\b(mcp|model context protocol)\b/i),
  t('wshobson/agents', 'plugins/javascript-typescript/skills/nodejs-backend-patterns', 'Node.js servers with Express or Fastify', /\b(express\.?js|fastify|(express|node(\.?js)?) (server|backend|api))\b|^express$/im),
  t('wshobson/agents', 'plugins/backend-development/skills/api-design-principles', 'Clean, predictable APIs', /\b(rest|graphql|public|http) apis?\b|\bapi (server|backend)\b/i),
  t('resend/resend-skills', 'skills/email-best-practices', 'Emails that reach the inbox', /\b(resend|newsletters?|(send|email) (emails?|reminders?|receipts?|confirmations?)|email (notifications?|reminders?))\b/i),
  t('cloudflare/skills', 'skills/workers-best-practices', 'Code that runs on Cloudflare', /\b(cloudflare|wrangler)\b/i),
  t('netlify/context-and-tools', 'skills/netlify-forms', 'Contact forms on Netlify', /\bnetlify\b/i),
  t('github/awesome-copilot', 'skills/multi-stage-dockerfile', 'Small, safe Docker images', /\bdocker(file)?\b/i),
  t('wshobson/agents', 'plugins/hr-legal-compliance/skills/gdpr-data-handling', 'Handling personal data by the rules', /\b(gdpr|patients?|medical records?|health records?|personal data)\b/i),
  t('addyosmani/web-quality-skills', 'skills/performance', 'Pages that load fast', /\b(slow|speed up|load(s|ing)? fast(er)?|performance|core web vitals)\b/i),
  t('leonxlnx/taste-skill', 'skills/taste-copywriting', 'Clear, honest words on the page', PUBLIC_SITE),
  t('wshobson/agents', 'plugins/developer-essentials/skills/e2e-testing-patterns', 'Testing the whole app like a user', /\b(playwright|cypress|end[- ]to[- ]end tests?|e2e)\b/i)
]

/** Repositories searched by skill name when the list above does not cover a need. The owner decides on these. */
export const SKILL_SOURCES = [...Object.keys(REPOS), 'obra/superpowers', 'openai/skills', 'microsoft/skills', 'trailofbits/skills', 'getsentry/skills', 'remotion-dev/skills']

/** Most skills one build adds by itself; each is text an agent has to read. */
export const MAX_AUTO_SKILLS = 6

export const trustedSkill = (ref: string): TrustedSkill | undefined => TRUSTED_SKILLS.find((s) => s.ref === ref)

/**
 * A brief also lists what the build must not have ("no login, no analytics", "without an account").
 * Those words call for nothing, so each such part is cut: to the end of the sentence in a written
 * brief, only to the next comma in a short message ("not sure what i need, website for my cafe").
 */
export const wantedText = (text: string) =>
  text.replace(new RegExp(String.raw`\b(?:no|not|never|without|exclud(?:e[sd]?|ing)|cannot|(?:do|does|should|must|is|are|wo|ca)n['’]?t)\b(?:(?!\bbut\b|[.!?](?:\s|$)|[;\n${text.length < 600 ? ',' : ''}]).)*`, 'gi'), ' ')

/** The known skills a text (brief, stack, package names) calls for, best first. */
export function trustedFor(text: string, limit = MAX_AUTO_SKILLS): TrustedSkill[] {
  const wanted = wantedText(text)
  return TRUSTED_SKILLS.filter((s) => s.needs.test(wanted)).slice(0, limit)
}

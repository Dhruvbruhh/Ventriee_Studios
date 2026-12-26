/**
 * Project intelligence: turn a plain idea into a structured specification.
 * Deterministic on purpose: it costs no tokens, gives the same answer twice,
 * and the owner edits anything it got wrong before approving.
 */

export type Platform = 'web' | 'mobile' | 'desktop' | 'api' | 'cli' | 'game3d' | 'data'

export type Capability =
  | 'auth'
  | 'payments'
  | 'subscriptions'
  | 'payroll'
  | 'realtime'
  | 'chat'
  | 'ai'
  | 'files'
  | 'search'
  | 'notifications'
  | 'email'
  | 'multiTenant'
  | 'admin'
  | 'analytics'
  | 'scheduling'
  | 'maps'
  | 'offline'
  | 'community'
  | 'i18n'
  | 'scraping'
  | 'backgroundJobs'

export type Scale = 'prototype' | 'small' | 'growth' | 'large'

export interface ProjectSpec {
  idea: string
  category: string
  summary: string
  audience: string[]
  platforms: Platform[]
  capabilities: Capability[]
  features: string[]
  scale: Scale
  security: string[]
  performance: string[]
  integrations: string[]
  constraints: { budget: 'free' | 'low' | 'any'; localFirst: boolean; noVendorLockIn: boolean; staticSite: boolean }
  /** Only questions whose answer changes the stack. Each has a default. */
  questions: Array<{ id: string; question: string; default: string }>
}

const CAPABILITY_RULES: Array<[Capability, RegExp]> = [
  ['auth', /\b(log ?in|sign ?up|account|users?|members?|auth|roles?|permissions?|profiles?)\b/i],
  ['payments', /\b(payments?|pay|checkout|stripe|invoice|billing|ecommerce|e-commerce|shop|store|cart)\b/i],
  ['subscriptions', /\b(subscriptions?|membership plans?|recurring|saas|plans? and pricing|tiers?)\b/i],
  ['payroll', /\b(payroll|salar(y|ies)|wages|payslips?|commission)\b/i],
  ['realtime', /\b(real-?time|live|websockets?|multiplayer|collaborat\w*|presence)\b/i],
  ['chat', /\b(chat|messag\w*|inbox|dm)\b/i],
  ['ai', /\b(ai|llm|gpt|machine learning|ml|recommend\w*|coach|assistant|chatbot|rag|embedding|vision model)\b/i],
  ['files', /\b(uploads?|files?|images?|photos?|videos?|media|documents?|attachments?)\b/i],
  ['search', /\b(search|filter|catalog(ue)?|discover\w*)\b/i],
  ['notifications', /\b(notifications?|push|reminders?|alerts?)\b/i],
  ['email', /\b(emails?|newsletter|mailing)\b/i],
  ['multiTenant', /\b(saas|multi-?tenant|organi[sz]ations?|workspaces?|teams?|branches|franchise|gyms?|clinics?|schools?)\b/i],
  ['admin', /\b(admin|dashboard|back-?office|management|manager|crm|panel)\b/i],
  ['analytics', /\b(analytics|reports?|reporting|metrics|kpis?|insights|charts?)\b/i],
  ['scheduling', /\b(schedul\w*|bookings?|appointments?|calendar|classes|sessions|reservations?)\b/i],
  ['maps', /\b(maps?|locations?|gps|geo\w*|nearby|delivery tracking)\b/i],
  ['offline', /\b(offline|local-?first|no internet)\b/i],
  ['community', /\b(community|forum|social|feed|posts?|comments?|groups?)\b/i],
  ['i18n', /\b(multi-?lingual|languages?|translations?|i18n|locali[sz]\w*)\b/i],
  ['scraping', /\b(scrap\w*|crawl\w*)\b/i],
  ['backgroundJobs', /\b(cron|queues?|background jobs?|batch|scheduled tasks?|etl|pipelines?)\b/i]
]

const PLATFORM_RULES: Array<[Platform, RegExp]> = [
  ['mobile', /\b(mobile|ios|android|phone app|member app(lication)?|react native|flutter|expo|app store|play store)\b/i],
  ['desktop', /\b(desktop|windows app|mac ?os app|electron|tauri|tray app)\b/i],
  ['cli', /\b(cli|command[- ]line|terminal tool)\b/i],
  ['game3d', /\b(3d|three\.?js|webgl|game|unity|godot|shader|vr|ar)\b/i],
  ['data', /\b(data platform|etl|warehouse|data pipeline|dataset|notebook|bi dashboard)\b/i],
  ['api', /\b(api|backend|webhooks?|integrations?|microservices?|sdk)\b/i],
  ['web', /\b(web|website|site|dashboard|portal|saas|landing|browser|admin panel)\b/i]
]

const AUDIENCE_RULES: Array<[string, RegExp]> = [
  ['end customers / members', /\b(members?|customers?|clients?|users?|patients?|students?|shoppers?)\b/i],
  ['staff / operators', /\b(trainers?|staff|employees?|teachers?|doctors?|agents?|drivers?|operators?)\b/i],
  ['administrators / owners', /\b(admin|owners?|managers?|back-?office)\b/i],
  ['developers', /\b(developers?|sdk|api consumers?|cli)\b/i]
]

const INTEGRATIONS: Array<[string, RegExp]> = [
  ['Stripe', /\bstripe\b/i],
  ['PayPal', /\bpaypal\b/i],
  ['Razorpay', /\brazorpay\b/i],
  ['Google Calendar', /\bgoogle calendar\b/i],
  ['Slack', /\bslack\b/i],
  ['WhatsApp', /\bwhatsapp\b/i],
  ['Twilio / SMS', /\b(twilio|sms)\b/i],
  ['OpenAI', /\bopenai\b/i],
  ['Ollama', /\bollama\b/i],
  ['GitHub', /\bgithub\b/i],
  ['Shopify', /\bshopify\b/i],
  ['Wearables / health data', /\b(wearables?|fitbit|apple health|google fit|garmin)\b/i]
]

const CATEGORY_RULES: Array<[string, RegExp]> = [
  ['3D / interactive experience', /\b(3d|three\.?js|webgl|game|shader|vr)\b/i],
  ['AI application', /\b(ai app|llm app|chatbot|rag|agent platform|ai assistant)\b/i],
  ['SaaS', /\b(saas|subscription|multi-?tenant|management (system|software|platform))\b/i],
  ['mobile app', /\b(mobile app|ios app|android app)\b/i],
  ['desktop app', /\b(desktop app|windows app|mac app|tray app)\b/i],
  ['data platform', /\b(data platform|etl|warehouse|analytics platform|data pipeline)\b/i],
  ['automation', /\b(automat\w*|bot|scraper|cron|workflow)\b/i],
  ['API / backend service', /\b(api|backend|microservice|webhook service)\b/i],
  ['business tool', /\b(crm|erp|inventory|invoic\w*|booking system|internal tool|dashboard)\b/i],
  ['website', /\b(website|landing page|portfolio|blog|marketing site)\b/i]
]

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()

/** How much of a brief the requirements are read from. */
export const IDEA_CHARS = 12_000

const HEADING = /^(?:\d+\.\s+)?[A-Z][\w-]*(?: (?:&|[A-Z][\w-]*)){0,5}$/

/** The modules a structured brief names: "Bed Management: monitor wards", or that name on a line above its sentence, as a PDF gives it. */
function namedModules(text: string): string[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim())
  return lines.flatMap((line, i) => {
    const labelled = /^(?:[-*\u2022]\s*)?([A-Z][^:.]{2,60}):\s+\S/.exec(line)
    if (labelled) return [clean(labelled[1])]
    const next = lines[i + 1] ?? ''
    return HEADING.test(line) && /^[A-Z]/.test(next) && (next.match(/(?<= )[a-z]+/g) ?? []).length >= 2 ? [line.replace(/^\d+\.\s+/, '')] : []
  })
}

/** Split "a member app, trainer dashboard, payments and AI coach" into features. */
export function extractFeatures(idea: string): string[] {
  const named = namedModules(idea)
  if (named.length >= 3) return [...new Set(named)].slice(0, 30)
  const body = idea.replace(/^.*?\b(with|including|that has|featuring|having)\b/i, '')
  const parts = body
    .split(/,|;|\n|\band\b|\bplus\b|\+/i)
    .map((p) => clean(p).replace(/^(an?|the|some)\s+/i, '').replace(/[.!?]+$/, ''))
    .filter((p) => p.length >= 3 && p.split(' ').length <= 8)
  return [...new Set(parts)].slice(0, 20)
}

export function analyzeIdea(raw: string): ProjectSpec {
  const idea = clean(raw).slice(0, IDEA_CHARS)
  const has = (re: RegExp) => re.test(idea)
  // "Plain HTML, one page" means no server, whatever the business is (a gym site is not gym SaaS).
  const staticSite = has(/\b(plain html|vanilla (js|javascript)|static (site|page|website)|one-?page|single[- ]page (site|website)|no backend|html,? css)\b/i) &&
    !has(/\b(log ?in|sign ?up|accounts?|checkout|database|dashboard|backend|api)\b/i)
  const capabilities = CAPABILITY_RULES.filter(([, re]) => has(re)).map(([c]) => c).filter((c) => !staticSite || (c !== 'multiTenant' && c !== 'auth'))
  // "Messaging" next to WhatsApp or SMS means sending through them, not a chat to build.
  if (capabilities.includes('chat') && has(/\b(whatsapp|sms)\b/i) && !has(/\b(chat|inbox|dm|messenger|direct messages?)\b/i)) capabilities.splice(capabilities.indexOf('chat'), 1)
  if (capabilities.includes('subscriptions') && !capabilities.includes('payments')) capabilities.push('payments')
  if (capabilities.includes('payroll') && !capabilities.includes('admin')) capabilities.push('admin')
  if (!staticSite && (capabilities.includes('payments') || capabilities.includes('community') || capabilities.includes('multiTenant')) && !capabilities.includes('auth')) capabilities.push('auth')

  let platforms = PLATFORM_RULES.filter(([, re]) => has(re)).map(([p]) => p)
  // A product with a dashboard, payments or accounts needs a server even when "API" is never said.
  if (!staticSite && !platforms.includes('api') && (platforms.includes('data') || capabilities.includes('auth') || capabilities.includes('payments') || capabilities.includes('realtime'))) platforms.push('api')
  if (!platforms.some((p) => p !== 'api')) platforms = ['web', ...platforms]

  const category = CATEGORY_RULES.find(([, re]) => has(re))?.[0] ?? (platforms.includes('mobile') ? 'mobile app' : 'web application')
  const scale: Scale = has(/\b(enterprise(?! (ai|plan|tier|edition)\b)|millions?|large scale|high traffic|global)\b/i)
    ? 'large'
    : has(/\b(saas|startup|launch|customers|franchise|multi-?tenant)\b/i) || capabilities.includes('multiTenant')
      ? 'growth'
      : has(/\b(prototype|mvp|demo|poc|hackathon|personal|simple|quick)\b/i)
        ? 'prototype'
        : 'small'

  const security = ['Input validation at every API boundary', 'Secrets only in environment variables']
  if (capabilities.includes('auth')) security.push('Password hashing or OAuth/passkeys, secure session cookies, role-based access')
  if (capabilities.includes('payments')) security.push('Never store card data; use the provider\'s hosted checkout and verify webhook signatures')
  if (capabilities.includes('payroll')) security.push('Payroll and personal data encrypted at rest, audit log for changes')
  if (capabilities.includes('multiTenant')) security.push('Tenant isolation on every query (row-level scoping)')
  if (capabilities.includes('files')) security.push('Upload size and type limits, private storage with signed URLs')
  if (capabilities.includes('ai')) security.push('Prompt-injection aware tool use; no secrets in prompts; rate limits on AI endpoints')
  if (has(/\b(health|medical|patient|fitness data|biometric)\b/i)) security.push('Treat health data as sensitive (GDPR/HIPAA-style consent and deletion)')

  const performance: string[] = []
  if (capabilities.includes('realtime')) performance.push('Live updates under 1 s')
  if (scale === 'growth' || scale === 'large') performance.push('Pagination and indexes on list queries', 'Horizontal scaling of the API tier')
  if (platforms.includes('web')) performance.push('Core Web Vitals in the green on mobile')
  if (platforms.includes('game3d')) performance.push('60 fps on mid-range hardware')

  const budget: ProjectSpec['constraints']['budget'] = has(/\b(free|no cost|zero cost|open source only|cheap|low budget)\b/i) ? 'free' : has(/\b(budget|cost-?effective|affordable)\b/i) ? 'low' : 'any'
  const constraints = {
    budget,
    localFirst: has(/\b(local-?first|offline|self-?host\w*|on-?prem\w*|private(?![- ](rooms?|wards?|hospitals?|clinics?|schools?|events?|dining|lessons?|class(es)?|messages?|chats?)))\b/i),
    noVendorLockIn: has(/\b(no (vendor )?lock-?in|portable|self-?host\w*|open source)\b/i),
    staticSite
  }

  const integrations = INTEGRATIONS.filter(([, re]) => has(re)).map(([n]) => n)
  const india = has(/\b(india|inr|upi|rupees?|indian (privacy|laws?|tax(es)?|regulat\w*|customers?|market|healthcare))\b|\u20b9/i)
  if (india && capabilities.includes('payments') && !integrations.some((n) => ['Stripe', 'PayPal', 'Razorpay'].includes(n))) integrations.push('Razorpay')

  const questions: ProjectSpec['questions'] = []
  if (platforms.includes('mobile') && !has(/\b(ios|android|both)\b/i)) questions.push({ id: 'mobileTargets', question: 'Should the mobile app ship on iOS, Android, or both?', default: 'Both, from one codebase' })
  if (capabilities.includes('payments') && !integrations.some((n) => ['Stripe', 'PayPal', 'Razorpay'].includes(n))) questions.push({ id: 'paymentRegion', question: 'Which country or region will most payments come from?', default: 'International cards (Stripe)' })
  if (capabilities.includes('ai') && !has(/\b(local|ollama|openai|claude|gemini|cloud)\b/i)) questions.push({ id: 'aiHosting', question: 'Should AI features run on a local model or a hosted API?', default: 'Hosted API behind one adapter, local model for development' })
  if (scale !== 'prototype' && !has(/\b(host|deploy|cloud|vercel|aws|server)\b/i)) questions.push({ id: 'hosting', question: 'Where will it be hosted: a managed platform, your own server, or undecided?', default: 'Undecided: pick the cheapest managed option that fits' })

  return {
    idea,
    category,
    summary: idea.split(/(?<=[.!?])\s/)[0].slice(0, 240),
    audience: AUDIENCE_RULES.filter(([, re]) => has(re)).map(([a]) => a),
    platforms: [...new Set(platforms)],
    capabilities: [...new Set(capabilities)],
    features: extractFeatures(raw),
    scale,
    security,
    performance,
    integrations,
    constraints,
    questions: questions.slice(0, 4)
  }
}

/** Apply the owner's answers to the essential questions. */
export function applyAnswers(spec: ProjectSpec, answers: Record<string, string>): ProjectSpec {
  const next = { ...spec, constraints: { ...spec.constraints }, integrations: [...spec.integrations] }
  const a = (id: string) => (answers[id] ?? '').toLowerCase()
  if (/local|self|own server|on-?prem/.test(a('hosting')) || /local|ollama/.test(a('aiHosting'))) next.constraints.localFirst = true
  if (/razorpay|india/.test(a('paymentRegion')) && !next.integrations.includes('Razorpay')) next.integrations.push('Razorpay')
  return next
}

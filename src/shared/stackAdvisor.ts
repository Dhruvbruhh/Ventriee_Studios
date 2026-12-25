/**
 * Requirement-driven stack recommendation. Every option declares when it fits,
 * what it costs to run and how hard it is to leave; the advisor scores options
 * against the ProjectSpec and returns the pick plus ranked alternatives with the
 * reasons, so the owner approves a decision they can read, not a default.
 *
 * shortcut: catalogue is curated by hand and scored by rules; refresh entries
 * when a framework's status changes, or add a model review pass if picks drift.
 */
import { MAX_AUTO_SKILLS, trustedSkill } from './trustedSkills'
import type { ProjectSpec } from './projectSpec'
import type { VettedCandidate } from './types'

export type Layer =
  | 'frontend'
  | 'mobile'
  | 'desktop'
  | 'engine3d'
  | 'backend'
  | 'database'
  | 'auth'
  | 'payments'
  | 'realtime'
  | 'ai'
  | 'storage'
  | 'jobs'
  | 'data'
  | 'hosting'
  | 'monitoring'
  | 'testing'

export type Cost = 'free' | 'free-tier' | 'paid'
export type Level = 'low' | 'medium' | 'high'

export interface StackOption {
  id: string
  layer: Layer
  name: string
  language: string
  pros: string[]
  cons: string[]
  complexity: Level
  performance: Level
  scalability: Level
  cost: Cost
  costNote: string
  lockIn: Level
  hosting: string
  docs: string
  /** skills.sh search words for this choice. */
  skillQueries: string[]
  /** Score against the spec: higher fits better, null means not applicable. */
  fit: (s: ProjectSpec, ctx: Ctx) => number | null
  /** Why it fits this spec (shown to the owner). */
  why: (s: ProjectSpec) => string
}

interface Ctx {
  python: boolean
}

export interface LayerChoice {
  layer: Layer
  pick: StackOption
  alternatives: StackOption[]
  reason: string
}

export interface StackRecommendation {
  layers: LayerChoice[]
  language: string
  summary: string
  tradeOffs: string[]
  monthlyCost: string
}

const has = (s: ProjectSpec, c: ProjectSpec['capabilities'][number]) => s.capabilities.includes(c)
const on = (s: ProjectSpec, p: ProjectSpec['platforms'][number]) => s.platforms.includes(p)
const growth = (s: ProjectSpec) => s.scale === 'growth' || s.scale === 'large'
const free = (s: ProjectSpec) => s.constraints.budget === 'free'
const portable = (s: ProjectSpec) => s.constraints.noVendorLockIn || s.constraints.localFirst
/** Penalty for lock-in and cost when the owner asked to avoid them. */
const tax = (s: ProjectSpec, o: { lockIn: Level; cost: Cost }) =>
  (portable(s) ? { low: 0, medium: -2, high: -5 }[o.lockIn] : 0) + (free(s) && o.cost === 'paid' ? -4 : 0)

type Def = Omit<StackOption, 'fit' | 'why'> & { fit: StackOption['fit']; why: StackOption['why'] }
const opt = (d: Def): StackOption => d

export const CATALOGUE: StackOption[] = [
  // ---------------------------------------------------------------- frontend
  opt({
    id: 'nextjs', layer: 'frontend', name: 'Next.js (React, TypeScript)', language: 'TypeScript',
    pros: ['Server rendering and SEO out of the box', 'API routes for small backends', 'Largest React ecosystem'],
    cons: ['Server/client component model adds complexity', 'Best hosting experience is on Vercel'],
    complexity: 'medium', performance: 'high', scalability: 'high', cost: 'free', costNote: 'Framework free; hosting from free tier', lockIn: 'medium',
    hosting: 'Vercel, Netlify, any Node host, Docker', docs: 'https://nextjs.org/docs', skillQueries: ['nextjs', 'react'],
    fit: (s) => (on(s, 'web') ? 5 + (s.category === 'website' || s.category === 'SaaS' ? 2 : 0) + (growth(s) ? 1 : 0) : null),
    why: () => 'Public pages need SEO and fast first load; one framework covers pages and light server code.'
  }),
  opt({
    id: 'react-vite', layer: 'frontend', name: 'React + Vite (SPA, TypeScript)', language: 'TypeScript',
    pros: ['Simplest mental model: a static client app', 'Instant dev server', 'Deploys as static files anywhere'],
    cons: ['No server rendering, weaker SEO', 'Needs a separate API'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free', costNote: 'Static hosting is free almost everywhere', lockIn: 'low',
    hosting: 'Any static host or CDN', docs: 'https://vite.dev/guide/', skillQueries: ['react', 'vite'],
    fit: (s) => (on(s, 'web') ? 5 + (has(s, 'admin') && !/website/.test(s.category) ? 2 : 0) + (portable(s) ? 1 : 0) : null),
    why: () => 'Dashboards behind a login gain nothing from SEO; a static client plus an API is simpler to build and host.'
  }),
  opt({
    id: 'sveltekit', layer: 'frontend', name: 'SvelteKit', language: 'TypeScript',
    pros: ['Small bundles, fast pages', 'Less boilerplate than React', 'Adapters for many hosts'],
    cons: ['Smaller ecosystem and hiring pool', 'Fewer ready-made component kits'],
    complexity: 'low', performance: 'high', scalability: 'medium', cost: 'free', costNote: 'Free; hosting from free tier', lockIn: 'low',
    hosting: 'Node, Vercel, Netlify, Cloudflare', docs: 'https://svelte.dev/docs/kit', skillQueries: ['svelte'],
    fit: (s) => (on(s, 'web') ? 3 + (s.category === 'website' ? 2 : 0) : null),
    why: () => 'Content-heavy sites ship less JavaScript with Svelte.'
  }),
  opt({
    id: 'plain-html', layer: 'frontend', name: 'Plain HTML, CSS and JavaScript', language: 'HTML / CSS / JavaScript',
    pros: ['No build step, no dependencies', 'Opens from a file or any static host', 'Fastest possible load'],
    cons: ['No components; repeated markup across pages'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free', costNote: 'Free', lockIn: 'low',
    hosting: 'Any static host', docs: 'https://developer.mozilla.org/en-US/docs/Web', skillQueries: ['html css'],
    fit: (s) => (on(s, 'web') && s.constraints.staticSite ? 12 : null),
    why: () => 'The idea asks for a plain static page; a framework would only add build steps.'
  }),
  opt({
    id: 'astro', layer: 'frontend', name: 'Astro', language: 'TypeScript',
    pros: ['Zero JS by default, excellent SEO', 'Content collections for blogs/docs'],
    cons: ['Not meant for app-like dashboards'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free', costNote: 'Static hosting free', lockIn: 'low',
    hosting: 'Any static host', docs: 'https://docs.astro.build', skillQueries: ['astro'],
    fit: (s) => (on(s, 'web') && s.category === 'website' && !has(s, 'auth') ? 9 : on(s, 'web') ? 1 : null),
    why: () => 'A marketing or content site is mostly static pages; Astro makes them fastest with least code.'
  }),
  // ---------------------------------------------------------------- mobile
  opt({
    id: 'expo', layer: 'mobile', name: 'Expo (React Native)', language: 'TypeScript',
    pros: ['One codebase for iOS and Android', 'Shares TypeScript and logic with a React web app', 'Cloud builds and over-the-air updates'],
    cons: ['Heavy native modules need a custom dev client', 'Store builds use EAS (free tier, paid for volume)'],
    complexity: 'medium', performance: 'medium', scalability: 'high', cost: 'free-tier', costNote: 'Free locally; EAS Build free tier', lockIn: 'low',
    hosting: 'App Store, Play Store', docs: 'https://docs.expo.dev', skillQueries: ['expo', 'react native'],
    fit: (s, c) => (on(s, 'mobile') ? 8 + (c.python ? 0 : 1) : null),
    why: () => 'Members use phones; Expo ships both stores from one TypeScript codebase that can share types with the web app.'
  }),
  opt({
    id: 'flutter', layer: 'mobile', name: 'Flutter', language: 'Dart',
    pros: ['Pixel-consistent UI on both platforms', 'Strong performance and animations'],
    cons: ['Dart: no code sharing with a TypeScript backend/web', 'Larger app size'],
    complexity: 'medium', performance: 'high', scalability: 'high', cost: 'free', costNote: 'Free', lockIn: 'low',
    hosting: 'App Store, Play Store', docs: 'https://docs.flutter.dev', skillQueries: ['flutter'],
    fit: (s) => (on(s, 'mobile') ? 6 + (on(s, 'web') ? -1 : 1) : null),
    why: () => 'Best when the mobile app is the product and custom visuals matter more than sharing web code.'
  }),
  // ---------------------------------------------------------------- desktop
  opt({
    id: 'tauri', layer: 'desktop', name: 'Tauri 2', language: 'TypeScript + Rust',
    pros: ['Small installers, low memory', 'Web UI with a secure Rust core'],
    cons: ['Native work needs Rust', 'System WebView differs per OS'],
    complexity: 'medium', performance: 'high', scalability: 'medium', cost: 'free', costNote: 'Free', lockIn: 'low',
    hosting: 'Installers via GitHub Releases', docs: 'https://v2.tauri.app/start/', skillQueries: ['tauri'],
    fit: (s) => (on(s, 'desktop') ? 7 : null),
    why: () => 'Desktop apps feel native when installers stay small; Tauri reuses the web UI.'
  }),
  opt({
    id: 'electron', layer: 'desktop', name: 'Electron', language: 'TypeScript',
    pros: ['Same Chromium on every OS', 'Full Node.js access, huge ecosystem'],
    cons: ['Large installers and memory use'],
    complexity: 'low', performance: 'medium', scalability: 'medium', cost: 'free', costNote: 'Free', lockIn: 'low',
    hosting: 'Installers via GitHub Releases', docs: 'https://www.electronjs.org/docs/latest', skillQueries: ['electron'],
    fit: (s) => (on(s, 'desktop') ? 6 : null),
    why: () => 'Choose when Node libraries or identical rendering across OSes matter more than size.'
  }),
  // ---------------------------------------------------------------- 3D
  opt({
    id: 'threejs', layer: 'engine3d', name: 'Three.js (+ React Three Fiber when the UI is React)', language: 'TypeScript',
    pros: ['Runs in any browser, no install', 'Huge example library'],
    cons: ['Not a full game engine: physics and editors are add-ons'],
    complexity: 'medium', performance: 'medium', scalability: 'medium', cost: 'free', costNote: 'Free', lockIn: 'low',
    hosting: 'Static host', docs: 'https://threejs.org/docs/', skillQueries: ['threejs', 'webgl'],
    fit: (s) => (on(s, 'game3d') ? 8 : null),
    why: () => 'Interactive 3D on the web with no install for visitors.'
  }),
  opt({
    id: 'godot', layer: 'engine3d', name: 'Godot 4', language: 'GDScript / C#',
    pros: ['Full open-source engine with editor, physics, export to desktop/mobile/web'],
    cons: ['Web exports are heavier than Three.js', 'Separate tooling from the IDE'],
    complexity: 'medium', performance: 'high', scalability: 'medium', cost: 'free', costNote: 'Free, MIT', lockIn: 'low',
    hosting: 'Desktop/mobile stores, itch.io, web export', docs: 'https://docs.godotengine.org/en/stable/', skillQueries: ['godot'],
    fit: (s) => (on(s, 'game3d') && /\bgame\b/i.test(s.idea) ? 7 : null),
    why: () => 'A real game benefits from an engine with physics, scenes and multi-platform export.'
  }),
  // ---------------------------------------------------------------- backend
  opt({
    id: 'fastify', layer: 'backend', name: 'Node.js + Fastify (TypeScript)', language: 'TypeScript',
    pros: ['Same language as web and Expo clients', 'Fast, schema-validated routes', 'Runs on any host or container'],
    cons: ['You assemble auth, jobs and admin yourself'],
    complexity: 'medium', performance: 'high', scalability: 'high', cost: 'free', costNote: 'Free; a small VM or container', lockIn: 'low',
    hosting: 'Fly.io, Render, Railway, any VPS, Docker', docs: 'https://fastify.dev/docs/latest/', skillQueries: ['fastify', 'node backend'],
    fit: (s, c) => (on(s, 'api') ? 6 + (c.python ? -2 : 1) + (has(s, 'realtime') ? 1 : 0) : null),
    why: () => 'A typed API in the same language as the clients keeps contracts shared and the team small.'
  }),
  opt({
    id: 'nest', layer: 'backend', name: 'NestJS', language: 'TypeScript',
    pros: ['Opinionated modules for large teams', 'Built-in DI, guards, queues'],
    cons: ['Heavy boilerplate for small apps'],
    complexity: 'high', performance: 'medium', scalability: 'high', cost: 'free', costNote: 'Free', lockIn: 'low',
    hosting: 'Any Node host', docs: 'https://docs.nestjs.com', skillQueries: ['nestjs'],
    fit: (s, c) => (on(s, 'api') ? 3 + (s.scale === 'large' ? 4 : 0) + (c.python ? -2 : 0) : null),
    why: () => 'Large domains with many modules benefit from Nest\'s enforced structure.'
  }),
  opt({
    id: 'fastapi', layer: 'backend', name: 'Python + FastAPI', language: 'Python',
    pros: ['First-class AI/ML and data libraries', 'Typed, auto-documented APIs'],
    cons: ['Second language next to a TypeScript frontend'],
    complexity: 'medium', performance: 'high', scalability: 'high', cost: 'free', costNote: 'Free; small VM or container', lockIn: 'low',
    hosting: 'Fly.io, Render, Railway, any VPS, Docker', docs: 'https://fastapi.tiangolo.com', skillQueries: ['fastapi', 'python'],
    fit: (s, c) => (on(s, 'api') || on(s, 'data') ? 4 + (c.python ? 5 : 0) : null),
    why: () => 'AI and data work lives in Python; serving it from Python avoids a bridge service.'
  }),
  opt({
    id: 'supabase-backend', layer: 'backend', name: 'Supabase (Postgres + auto APIs + edge functions)', language: 'TypeScript / SQL',
    pros: ['Database, auth, storage and realtime in one service', 'Fastest path to a working backend'],
    cons: ['Business logic split between RLS policies and edge functions', 'Hosted platform lock-in (self-hosting is heavy)'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free-tier', costNote: 'Free tier; paid plan once in production', lockIn: 'high',
    hosting: 'Supabase cloud (or self-host)', docs: 'https://supabase.com/docs', skillQueries: ['supabase'],
    fit: (s) => (on(s, 'api') ? 4 + (s.scale === 'prototype' ? 3 : 0) : null),
    why: () => 'For a fast MVP a managed backend removes most server code.'
  }),
  // ---------------------------------------------------------------- database
  opt({
    id: 'postgres', layer: 'database', name: 'PostgreSQL (+ Drizzle ORM)', language: 'SQL',
    pros: ['Relational integrity for money, payroll, bookings', 'Row-level security for tenants', 'Runs everywhere, many managed hosts'],
    cons: ['Needs a server or a managed instance'],
    complexity: 'medium', performance: 'high', scalability: 'high', cost: 'free-tier', costNote: 'Free locally; managed free tiers (Neon, Supabase); paid at scale', lockIn: 'low',
    hosting: 'Neon, Supabase, RDS, Docker', docs: 'https://www.postgresql.org/docs/current/', skillQueries: ['postgres', 'drizzle'],
    fit: (s) => 5 + (growth(s) ? 3 : 0) + (has(s, 'payments') || has(s, 'payroll') || has(s, 'multiTenant') ? 2 : 0),
    why: () => 'Payments, payroll and multi-tenant data need transactions and strict relations.'
  }),
  opt({
    id: 'sqlite', layer: 'database', name: 'SQLite (+ Drizzle ORM)', language: 'SQL',
    pros: ['Zero setup, single file', 'Perfect for local-first and small apps'],
    cons: ['One writer at a time; limited for multi-instance servers'],
    complexity: 'low', performance: 'high', scalability: 'low', cost: 'free', costNote: 'Free', lockIn: 'low',
    hosting: 'Embedded; Turso for hosted', docs: 'https://www.sqlite.org/docs.html', skillQueries: ['sqlite'],
    fit: (s) => 3 + (s.scale === 'prototype' ? 4 : 0) + (s.constraints.localFirst || on(s, 'desktop') ? 4 : 0) - (growth(s) ? 4 : 0),
    why: () => 'Local or small apps need no database server at all.'
  }),
  opt({
    id: 'mongodb', layer: 'database', name: 'MongoDB', language: 'JSON',
    pros: ['Flexible documents for fast-changing shapes'],
    cons: ['Weaker relations and transactions for financial data'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free-tier', costNote: 'Atlas free tier', lockIn: 'medium',
    hosting: 'Atlas, self-host', docs: 'https://www.mongodb.com/docs/', skillQueries: ['mongodb'],
    fit: (s) => 2 + (has(s, 'payments') || has(s, 'payroll') ? -3 : 1),
    why: () => 'Content with unpredictable shape fits documents.'
  }),
  opt({
    id: 'duckdb', layer: 'data', name: 'DuckDB + Python (Polars)', language: 'Python',
    pros: ['Analytical SQL on files with no server', 'Very fast on a laptop'],
    cons: ['Not a multi-user transactional store'],
    complexity: 'low', performance: 'high', scalability: 'medium', cost: 'free', costNote: 'Free', lockIn: 'low',
    hosting: 'Embedded', docs: 'https://duckdb.org/docs/', skillQueries: ['duckdb', 'data engineering'],
    fit: (s) => (on(s, 'data') || has(s, 'analytics') ? 4 + (on(s, 'data') ? 4 : 0) : null),
    why: () => 'Reporting and pipelines run fastest as analytical SQL over columnar files.'
  }),
  // ---------------------------------------------------------------- auth
  opt({
    id: 'better-auth', layer: 'auth', name: 'Better Auth (self-hosted, TypeScript)', language: 'TypeScript',
    pros: ['Users stay in your database', 'Email, OAuth, passkeys, orgs/roles plugins'],
    cons: ['You run and secure it yourself'],
    complexity: 'medium', performance: 'high', scalability: 'high', cost: 'free', costNote: 'Free', lockIn: 'low',
    hosting: 'Inside your API', docs: 'https://www.better-auth.com/docs', skillQueries: ['better auth', 'authentication'],
    fit: (s, c) => (has(s, 'auth') ? 6 + (portable(s) || free(s) ? 2 : 0) + (has(s, 'multiTenant') ? 1 : 0) - (c.python ? 4 : 0) : null),
    why: () => 'Accounts, roles and organisations without per-user fees or handing user data to a vendor.'
  }),
  opt({
    id: 'clerk', layer: 'auth', name: 'Clerk', language: 'TypeScript',
    pros: ['Drop-in UI, MFA, organisations', 'Fastest to ship'],
    cons: ['Per-user pricing past the free tier', 'Users live in Clerk'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free-tier', costNote: 'Free tier, then per monthly active user', lockIn: 'high',
    hosting: 'Hosted', docs: 'https://clerk.com/docs', skillQueries: ['clerk'],
    fit: (s) => (has(s, 'auth') ? 5 + (s.scale === 'prototype' ? 2 : 0) : null),
    why: () => 'Shortest path to production-grade sign-in.'
  }),
  opt({
    id: 'supabase-auth', layer: 'auth', name: 'Supabase Auth', language: 'TypeScript / SQL',
    pros: ['Pairs with Postgres row-level security'],
    cons: ['Tied to Supabase'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free-tier', costNote: 'Included in Supabase plan', lockIn: 'high',
    hosting: 'Supabase', docs: 'https://supabase.com/docs/guides/auth', skillQueries: ['supabase auth'],
    fit: (s) => (has(s, 'auth') ? 4 : null),
    why: () => 'Natural choice only if the backend is Supabase.'
  }),
  // ---------------------------------------------------------------- payments
  opt({
    id: 'stripe', layer: 'payments', name: 'Stripe (Checkout, Billing, Connect)', language: 'any',
    pros: ['Subscriptions, invoices, payouts (Connect) in one API', 'Hosted checkout keeps card data off your servers'],
    cons: ['Per-transaction fees', 'You handle tax registration unless you add Stripe Tax'],
    complexity: 'medium', performance: 'high', scalability: 'high', cost: 'paid', costNote: 'Per-transaction fee, no monthly fee', lockIn: 'medium',
    hosting: 'Hosted', docs: 'https://docs.stripe.com', skillQueries: ['stripe', 'payments'],
    fit: (s) => (has(s, 'payments') ? 8 + (has(s, 'payroll') ? 1 : 0) - (s.integrations.includes('Razorpay') ? 4 : 0) : null),
    why: (s) => (has(s, 'subscriptions') ? 'Memberships are recurring billing; Stripe Billing handles plans, proration and dunning.' : 'Hosted checkout keeps you out of PCI scope.')
  }),
  opt({
    id: 'razorpay', layer: 'payments', name: 'Razorpay', language: 'any',
    pros: ['UPI, Indian cards and subscriptions', 'RazorpayX for payouts'],
    cons: ['Mainly India'],
    complexity: 'medium', performance: 'high', scalability: 'high', cost: 'paid', costNote: 'Per-transaction fee', lockIn: 'medium',
    hosting: 'Hosted', docs: 'https://razorpay.com/docs/', skillQueries: ['razorpay'],
    fit: (s) => (has(s, 'payments') ? 3 + (s.integrations.includes('Razorpay') ? 8 : 0) : null),
    why: () => 'Customers in India pay by UPI; Razorpay supports it natively.'
  }),
  opt({
    id: 'lemonsqueezy', layer: 'payments', name: 'Lemon Squeezy (merchant of record)', language: 'any',
    pros: ['Handles global sales tax/VAT as merchant of record'],
    cons: ['Higher fees', 'Digital goods only; no payouts to staff'],
    complexity: 'low', performance: 'high', scalability: 'medium', cost: 'paid', costNote: 'Higher per-sale fee incl. tax handling', lockIn: 'high',
    hosting: 'Hosted', docs: 'https://docs.lemonsqueezy.com', skillQueries: ['lemon squeezy'],
    fit: (s) => (has(s, 'payments') && !has(s, 'payroll') && /\b(digital|software|course|ebook)\b/i.test(s.idea) ? 7 : has(s, 'payments') ? 1 : null),
    why: () => 'Selling software worldwide without registering for VAT yourself.'
  }),
  // ---------------------------------------------------------------- realtime
  opt({
    id: 'socketio', layer: 'realtime', name: 'WebSockets in your API (Socket.IO / ws)', language: 'TypeScript',
    pros: ['No extra vendor', 'Full control of rooms and presence'],
    cons: ['Scaling past one instance needs Redis pub/sub'],
    complexity: 'medium', performance: 'high', scalability: 'medium', cost: 'free', costNote: 'Free', lockIn: 'low',
    hosting: 'Inside your API', docs: 'https://socket.io/docs/v4/', skillQueries: ['websocket', 'socket.io'],
    fit: (s) => (has(s, 'realtime') || has(s, 'chat') ? 6 + (portable(s) ? 2 : 0) : null),
    why: () => 'Chat and live updates without another paid service.'
  }),
  opt({
    id: 'pusher-ably', layer: 'realtime', name: 'Managed realtime (Ably / Pusher)', language: 'any',
    pros: ['Global fan-out without running sockets'],
    cons: ['Message-based pricing', 'Vendor lock-in'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free-tier', costNote: 'Free tier, then per message', lockIn: 'high',
    hosting: 'Hosted', docs: 'https://ably.com/docs', skillQueries: ['realtime'],
    fit: (s) => (has(s, 'realtime') || has(s, 'chat') ? 3 + (s.scale === 'large' ? 4 : 0) : null),
    why: () => 'Very large audiences without operating socket servers.'
  }),
  // ---------------------------------------------------------------- AI
  opt({
    id: 'ai-sdk', layer: 'ai', name: 'Vercel AI SDK behind one provider adapter (local Ollama in dev)', language: 'TypeScript',
    pros: ['Swap providers (OpenAI, Anthropic, Ollama) without rewrites', 'Streaming and tool calls built in'],
    cons: ['Hosted model calls cost per token in production'],
    complexity: 'medium', performance: 'high', scalability: 'high', cost: 'free-tier', costNote: 'Free with local models; per-token with hosted', lockIn: 'low',
    hosting: 'Inside your API', docs: 'https://ai-sdk.dev/docs', skillQueries: ['ai sdk', 'llm'],
    fit: (s, c) => (has(s, 'ai') ? 7 - (c.python ? 3 : 0) : null),
    why: () => 'An AI coach needs streaming chat and tools; one adapter keeps provider choice open and dev free on Ollama.'
  }),
  opt({
    id: 'python-ai', layer: 'ai', name: 'Python (LangGraph / plain SDKs) + Ollama', language: 'Python',
    pros: ['Best ML, RAG and eval tooling'],
    cons: ['Separate Python service'],
    complexity: 'medium', performance: 'high', scalability: 'high', cost: 'free-tier', costNote: 'Free locally; per-token hosted', lockIn: 'low',
    hosting: 'Container', docs: 'https://langchain-ai.github.io/langgraph/', skillQueries: ['langgraph', 'rag'],
    fit: (s, c) => (has(s, 'ai') ? 4 + (c.python ? 5 : 0) : null),
    why: () => 'Heavy RAG, evaluation or custom ML is most productive in Python.'
  }),
  // ---------------------------------------------------------------- storage
  opt({
    id: 's3', layer: 'storage', name: 'S3-compatible object storage (Cloudflare R2 / S3 / MinIO)', language: 'any',
    pros: ['Standard API, portable between vendors', 'Signed URLs for private files'],
    cons: ['Separate service to configure'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free-tier', costNote: 'Free tiers; pay per GB', lockIn: 'low',
    hosting: 'R2, S3, MinIO self-host', docs: 'https://developers.cloudflare.com/r2/', skillQueries: ['s3', 'file upload'],
    fit: (s) => (has(s, 'files') ? 7 : null),
    why: () => 'Photos and documents belong in object storage, not the database.'
  }),
  // ---------------------------------------------------------------- jobs
  opt({
    id: 'bullmq', layer: 'jobs', name: 'BullMQ + Redis', language: 'TypeScript',
    pros: ['Retries, schedules, cron for payroll runs and reminders'],
    cons: ['Needs Redis'],
    complexity: 'medium', performance: 'high', scalability: 'high', cost: 'free-tier', costNote: 'Redis free tiers or self-host', lockIn: 'low',
    hosting: 'Redis + worker process', docs: 'https://docs.bullmq.io', skillQueries: ['bullmq', 'background jobs'],
    fit: (s, c) => (has(s, 'backgroundJobs') || has(s, 'payroll') || has(s, 'notifications') || has(s, 'email') ? 5 - (c.python ? 3 : 0) : null),
    why: () => 'Payroll runs, reminders and emails must retry and run on schedule outside requests.'
  }),
  opt({
    id: 'pg-boss', layer: 'jobs', name: 'pg-boss (jobs in Postgres)', language: 'TypeScript',
    pros: ['No extra infrastructure when you already run Postgres'],
    cons: ['Lower throughput than Redis queues'],
    complexity: 'low', performance: 'medium', scalability: 'medium', cost: 'free', costNote: 'Free', lockIn: 'low',
    hosting: 'Inside your API', docs: 'https://github.com/timgit/pg-boss', skillQueries: ['job queue'],
    fit: (s, c) => (has(s, 'backgroundJobs') || has(s, 'payroll') || has(s, 'notifications') || has(s, 'email') ? 5 + (free(s) || s.scale !== 'large' ? 1 : 0) - (c.python ? 3 : 0) : null),
    why: () => 'Scheduled jobs without adding Redis.'
  }),
  // ---------------------------------------------------------------- hosting
  opt({
    id: 'fly', layer: 'hosting', name: 'Containers on Fly.io / Render / Railway', language: 'any',
    pros: ['Docker image runs the same locally and in production', 'Easy to move between providers'],
    cons: ['Small monthly cost once always-on'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free-tier', costNote: 'Free/low tiers; a few dollars per always-on service', lockIn: 'low',
    hosting: 'Container platform', docs: 'https://fly.io/docs/', skillQueries: ['docker', 'deployment'],
    fit: (s) => (on(s, 'api') ? 6 + (portable(s) ? 2 : 0) : 2),
    why: () => 'A Dockerised API is portable across hosts and your own server.'
  }),
  opt({
    id: 'vercel', layer: 'hosting', name: 'Vercel (web) + managed DB', language: 'any',
    pros: ['Zero-config deploys and previews for Next.js'],
    cons: ['Serverless limits for long jobs and sockets', 'Costs grow with traffic'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free-tier', costNote: 'Hobby free; Pro per seat', lockIn: 'medium',
    hosting: 'Vercel', docs: 'https://vercel.com/docs', skillQueries: ['vercel'],
    fit: (s) => (on(s, 'web') ? 4 + (has(s, 'realtime') || has(s, 'backgroundJobs') ? -2 : 1) : null),
    why: () => 'Best for a frontend-heavy app with light server work.'
  }),
  opt({
    id: 'static-host', layer: 'hosting', name: 'Static hosting (Cloudflare Pages / GitHub Pages)', language: 'any',
    pros: ['Free, global CDN'],
    cons: ['No server code'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free', costNote: 'Free', lockIn: 'low',
    hosting: 'CDN', docs: 'https://developers.cloudflare.com/pages/', skillQueries: ['static site'],
    fit: (s) => (!on(s, 'api') && on(s, 'web') ? 8 : null),
    why: () => 'Static sites need nothing more.'
  }),
  // ---------------------------------------------------------------- monitoring
  opt({
    id: 'sentry', layer: 'monitoring', name: 'Sentry (errors) + OpenTelemetry logs', language: 'any',
    pros: ['Crash reports from web, mobile and API in one place'],
    cons: ['Event-based pricing past free tier'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free-tier', costNote: 'Free developer tier', lockIn: 'medium',
    hosting: 'Hosted or self-host', docs: 'https://docs.sentry.io', skillQueries: ['sentry', 'observability'],
    fit: (s) => (s.scale !== 'prototype' ? 5 : 2),
    why: () => 'You need to see production errors from every client.'
  }),
  // ---------------------------------------------------------------- testing
  opt({
    id: 'vitest-playwright', layer: 'testing', name: 'Vitest (unit) + Playwright (end-to-end)', language: 'TypeScript',
    pros: ['Fast unit tests', 'Real browser flows on Chromium, Firefox, WebKit'],
    cons: ['E2E needs seeded test data'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free', costNote: 'Free', lockIn: 'low',
    hosting: 'CI', docs: 'https://playwright.dev/docs/intro', skillQueries: ['playwright', 'testing'],
    fit: (s, c) => (c.python && !on(s, 'web') ? 2 : 7),
    why: () => 'Every flow (sign-up, checkout, booking) is checked in a real browser before delivery.'
  }),
  opt({
    id: 'pytest', layer: 'testing', name: 'pytest', language: 'Python',
    pros: ['Standard Python testing'],
    cons: ['Python only'],
    complexity: 'low', performance: 'high', scalability: 'high', cost: 'free', costNote: 'Free', lockIn: 'low',
    hosting: 'CI', docs: 'https://docs.pytest.org', skillQueries: ['pytest'],
    fit: (_s, c) => (c.python ? 6 : null),
    why: () => 'The Python service needs its own tests.'
  })
]

/** Layers that apply to the spec, in presentation order. */
function layersFor(s: ProjectSpec): Layer[] {
  const out: Layer[] = []
  if (on(s, 'web')) out.push('frontend')
  if (on(s, 'mobile')) out.push('mobile')
  if (on(s, 'desktop')) out.push('desktop')
  if (on(s, 'game3d')) out.push('engine3d')
  if (on(s, 'api')) out.push('backend')
  if (on(s, 'api') || on(s, 'desktop') || has(s, 'auth') || on(s, 'data')) out.push('database')
  if (has(s, 'auth')) out.push('auth')
  if (has(s, 'payments')) out.push('payments')
  if (has(s, 'realtime') || has(s, 'chat')) out.push('realtime')
  if (has(s, 'ai')) out.push('ai')
  if (has(s, 'files')) out.push('storage')
  if (has(s, 'backgroundJobs') || has(s, 'payroll') || has(s, 'notifications') || has(s, 'email')) out.push('jobs')
  if (on(s, 'data') || has(s, 'analytics')) out.push('data')
  if (on(s, 'web') || on(s, 'api')) out.push('hosting')
  if (on(s, 'api') || on(s, 'mobile')) out.push('monitoring')
  out.push('testing')
  return out
}

/** Python is the better core language when the product is mostly AI or data work. */
function prefersPython(s: ProjectSpec): boolean {
  return (on(s, 'data') && !on(s, 'mobile')) || (/\b(python|ml model|machine learning|rag|pandas|jupyter)\b/i.test(s.idea) && !on(s, 'mobile'))
}

export function recommendStack(spec: ProjectSpec, overrides: Partial<Record<Layer, string>> = {}): StackRecommendation {
  const ctx: Ctx = { python: prefersPython(spec) }
  const layers: LayerChoice[] = []
  for (const layer of layersFor(spec)) {
    const scored = CATALOGUE.filter((o) => o.layer === layer)
      .map((o) => ({ o, score: o.fit(spec, ctx) }))
      .filter((x): x is { o: StackOption; score: number } => x.score !== null)
      .map((x) => ({ ...x, score: x.score + tax(spec, x.o) }))
      .sort((a, b) => b.score - a.score)
    if (!scored.length) continue
    const chosen = scored.find((x) => x.o.id === overrides[layer]) ?? scored[0]
    layers.push({
      layer,
      pick: chosen.o,
      alternatives: scored.filter((x) => x !== chosen).map((x) => x.o),
      reason: chosen.o.why(spec)
    })
  }
  const languages = [...new Set(layers.map((l) => l.pick.language).filter((l) => l !== 'any' && l !== 'SQL'))]
  const paid = layers.filter((l) => l.pick.cost === 'paid').map((l) => l.pick.name)
  const tiers = layers.filter((l) => l.pick.cost === 'free-tier').map((l) => l.pick.name)
  const lockIn = layers.filter((l) => l.pick.lockIn === 'high').map((l) => l.pick.name)
  const tradeOffs = [
    ...layers.filter((l) => l.alternatives[0]).map((l) => `${l.layer}: ${l.pick.name} over ${l.alternatives[0].name}. ${l.alternatives[0].name} wins if: ${l.alternatives[0].why(spec)}`),
    ...(lockIn.length ? [`High vendor lock-in: ${lockIn.join(', ')}`] : [])
  ]
  return {
    layers,
    language: languages.join(' + ') || 'TypeScript',
    summary: `${spec.category}: ${layers.map((l) => l.pick.name.split(' (')[0]).join(' · ')}`,
    tradeOffs,
    monthlyCost: [
      'Development: $0 (all tools run locally, local models via Ollama).',
      tiers.length ? `Production starts on free tiers: ${tiers.join(', ')}; expect paid plans once traffic grows.` : 'Production: hosting only.',
      paid.length ? `Per-transaction fees: ${paid.join(', ')}.` : ''
    ].filter(Boolean).join(' ')
  }
}

export type PlainOption = Omit<StackOption, 'fit' | 'why'>
export interface PlainRecommendation extends Omit<StackRecommendation, 'layers'> {
  layers: Array<{ layer: Layer; pick: PlainOption; alternatives: PlainOption[]; reason: string }>
}

/** Strip functions so the recommendation can cross IPC and be stored as JSON. */
export function plainRecommendation(rec: StackRecommendation): PlainRecommendation {
  const plain = ({ fit: _f, why: _w, ...rest }: StackOption): PlainOption => rest
  return { ...rec, layers: rec.layers.map((l) => ({ layer: l.layer, pick: plain(l.pick), alternatives: l.alternatives.map(plain), reason: l.reason })) }
}

/** What the product does, as skills.sh search terms: the tools alone never find a healthcare or WhatsApp skill. */
const NEED_QUERIES: Array<[string, RegExp]> = [
  ['healthcare', /\b(hospitals?|clinics?|patients?|medical|healthcare)\b/i],
  ['whatsapp', /\bwhatsapp\b/i],
  ['twilio', /\b(twilio|sms)\b/i],
  ['voice agent', /\b(calling agent|voice (agent|assistant|bot)|phone (agent|bot)|ai call(s|ing|er)?|ivr)\b/i]
]

/** Search terms for skills.sh: the product's own needs first, then the stack, hosting and monitoring last. */
export function skillQueries(rec: StackRecommendation, spec: ProjectSpec): string[] {
  const stack = (last: boolean) => rec.layers.filter((l) => (l.layer === 'hosting' || l.layer === 'monitoring') === last).flatMap((l) => l.pick.skillQueries.slice(0, 1))
  const q = NEED_QUERIES.filter(([, re]) => re.test(spec.idea)).map(([term]) => term)
  if (spec.capabilities.includes('auth')) q.push('api security')
  q.push(...stack(false))
  if (spec.platforms.includes('web')) q.push('frontend design')
  return [...new Set([...q, ...stack(true)])].slice(0, 16)
}

/** Most skills one install takes. */
export const MAX_SKILL_INSTALLS = 8

/** Platforms whose skills only help a project that runs on them. */
const PLATFORM_WORDS = new Set(['cloudflare', 'aws', 'lambda', 'azure', 'gcp', 'google', 'gateway', 'vercel', 'netlify', 'firebase', 'django', 'laravel', 'symfony', 'rails', 'spring', 'ios', 'android', 'swift', 'kubernetes', 'shopify', 'wordpress'])
const wordsOf = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/)

/**
 * The skills to tick for the owner: first the ones on the built-in checked list, then per search, the most installed one that passed vetting and is
 * named after the search and not tied to a platform the project (`context`: brief and stack) does not use. Nothing is installed until the owner presses Install.
 */
export function suggestedSkills(queries: string[], candidates: VettedCandidate[], context = ''): string[] {
  const uses = new Set(wordsOf(context))
  const known = candidates.filter((c) => c.ok && trustedSkill(c.ref)).slice(0, MAX_AUTO_SKILLS).map((c) => c.ref)
  const found = queries.flatMap((query) => {
    const words = query.split(' ')
    const fits = candidates.filter((c) => c.query === query && c.ok && wordsOf(c.skill).every((w) => !PLATFORM_WORDS.has(w) || uses.has(w)) && words.every((w) => wordsOf(c.skill).some((part) => part.replace(/s$/, '') === w.replace(/s$/, ''))))
    return fits.sort((a, b) => b.installs - a.installs).slice(0, 1).map((c) => c.ref)
  })
  return [...new Set([...known, ...found])].slice(0, MAX_SKILL_INSTALLS)
}

/** Markdown architecture document saved into the project on approval. */
export function architectureMarkdown(spec: ProjectSpec, rec: StackRecommendation): string {
  const row = (l: LayerChoice) => `| ${l.layer} | ${l.pick.name} | ${l.reason} | ${l.pick.complexity} | ${l.pick.costNote} | ${l.pick.lockIn} | ${l.alternatives.slice(0, 2).map((a) => a.name).join('; ') || '-'} |`
  return `# Architecture (approved)

## Idea
${spec.idea}

## Specification
- Category: ${spec.category}
- Platforms: ${spec.platforms.join(', ')}
- Capabilities: ${spec.capabilities.join(', ') || 'none detected'}
- Audience: ${spec.audience.join(', ') || 'not stated'}
- Scale: ${spec.scale}
- Features:
${spec.features.map((f) => `  - ${f}`).join('\n') || '  - (see idea)'}

## Stack
| Layer | Choice | Why | Complexity | Cost | Lock-in | Alternatives |
|---|---|---|---|---|---|---|
${rec.layers.map(row).join('\n')}

Language: ${rec.language}

## Trade-offs
${rec.tradeOffs.map((t) => `- ${t}`).join('\n')}

## Cost
${rec.monthlyCost}

## Security requirements
${spec.security.map((s) => `- ${s}`).join('\n')}

## Performance requirements
${spec.performance.map((s) => `- ${s}`).join('\n') || '- none stated'}
`
}

import { describe, expect, it } from 'vitest'
import { analyzeIdea, applyAnswers } from '../src/shared/projectSpec'
import { recommendStack, skillQueries, suggestedSkills, architectureMarkdown } from '../src/shared/stackAdvisor'

const GYM = 'I want to build a complete gym management SaaS with a member application, trainer dashboard, payments, payroll, community and AI fitness coach.'

const pick = (idea: string, layer: string) => recommendStack(analyzeIdea(idea)).layers.find((l) => l.layer === layer)?.pick.id

describe('project spec', () => {
  it('reads the gym SaaS idea', () => {
    const s = analyzeIdea(GYM)
    expect(s.category).toBe('SaaS')
    expect(s.platforms).toEqual(expect.arrayContaining(['web', 'mobile', 'api']))
    expect(s.capabilities).toEqual(expect.arrayContaining(['auth', 'payments', 'payroll', 'community', 'ai', 'multiTenant', 'admin']))
    expect(s.scale).toBe('growth')
    expect(s.features).toEqual(expect.arrayContaining(['member application', 'trainer dashboard', 'payroll']))
    expect(s.security.join(' ')).toMatch(/card data/)
    expect(s.questions.length).toBeGreaterThan(0)
    expect(s.questions.length).toBeLessThanOrEqual(4)
  })

  it('reads a structured brief: module names, private rooms and an Indian payment provider', () => {
    const brief = 'Hospital platform with AI.\nBed Management: Monitor ICU, general ward and private-room availability.\n\u2022 Billing & Accounts: Invoices and payment tracking.\nAI Calling Agent: Handles enquiries, reminders on WhatsApp and SMS.\nLogin for staff roles. Reviewed against applicable Indian privacy requirements.'
    const s = analyzeIdea(brief)
    expect(s.features).toEqual(['Bed Management', 'Billing & Accounts', 'AI Calling Agent'])
    expect(s.constraints.localFirst).toBe(false)
    expect(s.integrations).toContain('Razorpay')
    expect(s.questions.some((q) => q.id === 'paymentRegion')).toBe(false)
    const rec = recommendStack(s)
    expect(rec.layers.find((l) => l.layer === 'payments')?.pick.id).toBe('razorpay')
    expect(skillQueries(rec, s).slice(0, 5)).toEqual(['healthcare', 'whatsapp', 'twilio', 'voice agent', 'api security'])
    expect(analyzeIdea('Private notes app with login').constraints.localFirst).toBe(true)
    expect(analyzeIdea('Indian restaurant site with a shop').integrations).toEqual([])
  })

  it('reads module names that a PDF puts on their own line, and the end of a long brief', () => {
    const s = analyzeIdea(`VENTRIE\nSmart Hospital\nManagement System\nOne Hospital. Complete Control. Powered by AI.\n1. Core System Modules\nBed Management\nMonitor ICU, general ward and private-room\navailability.\nBilling & Accounts\nInvoices, payment tracking and financial summaries.\nAppointments\nOnline booking, doctor availability and scheduling.\n\u2022 AI Calling Agent: Handles routine enquiries.\n${'Details follow. '.repeat(400)}Reminders go out on WhatsApp.`)
    expect(s.features).toEqual(['Bed Management', 'Billing & Accounts', 'Appointments', 'AI Calling Agent'])
    expect(s.integrations).toContain('WhatsApp')
    const sales = analyzeIdea('Hospital system. Reminders by WhatsApp. Enterprise AI plan. Messaging may be billed separately.')
    expect(sales.capabilities).not.toContain('chat')
    expect(sales.scale).not.toBe('large')
    expect(analyzeIdea('Customer messaging app').capabilities).toContain('chat')
    expect(analyzeIdea('Team chat that also sends SMS').capabilities).toContain('chat')
    expect(analyzeIdea('Enterprise inventory system').scale).toBe('large')
  })

  it('suggests one vetted skill per search, named after it', () => {
    const c = (query: string, skill: string, installs: number, ok = true) => ({ ref: `o/r@${skill}`, owner: 'o', repo: 'r', skill, installs, url: '', query, ok, score: 0, notes: [] })
    expect(suggestedSkills(['better auth', 'react', 'fastify'], [
      c('better auth', 'domain-authority-simulator', 900000), c('better auth', 'better-auth-best-practices', 100),
      c('react', 'react-basics', 5), c('react', 'react-best-practices', 50), c('react', 'react-bad', 500, false)
    ])).toEqual(['o/r@better-auth-best-practices', 'o/r@react-best-practices'])
    const next = [c('nextjs', 'nextjs-on-cloudflare', 900), c('nextjs', 'nextjs-patterns', 300)]
    expect(suggestedSkills(['nextjs'], next, 'Shop on Fly.io')).toEqual(['o/r@nextjs-patterns'])
    expect(suggestedSkills(['nextjs'], next, 'Shop on Cloudflare')).toEqual(['o/r@nextjs-on-cloudflare'])
  })

  it('applies answers', () => {
    const s = applyAnswers(analyzeIdea(GYM), { paymentRegion: 'India', hosting: 'my own server' })
    expect(s.integrations).toContain('Razorpay')
    expect(s.constraints.localFirst).toBe(true)
  })
})

describe('stack advisor', () => {
  it('gym SaaS: mobile, payments, AI and jobs layers with alternatives', () => {
    const spec = analyzeIdea(GYM)
    const rec = recommendStack(spec)
    const ids = Object.fromEntries(rec.layers.map((l) => [l.layer, l.pick.id]))
    expect(ids.mobile).toBe('expo')
    expect(ids.payments).toBe('stripe')
    expect(ids.database).toBe('postgres')
    expect(ids.ai).toBe('ai-sdk')
    expect(ids.jobs).toBeTruthy()
    for (const l of rec.layers) expect(l.reason.length).toBeGreaterThan(10)
    expect(rec.layers.find((l) => l.layer === 'mobile')?.alternatives[0]?.id).toBe('flutter')
    expect(rec.tradeOffs.length).toBeGreaterThan(3)
    expect(skillQueries(rec, spec)).toEqual(expect.arrayContaining(['expo', 'stripe']))
    expect(architectureMarkdown(spec, rec)).toContain('| payments | Stripe')
  })

  it('does not default every project to Next.js', () => {
    expect(pick('A marketing website and blog for my bakery', 'frontend')).toBe('astro')
    expect(pick('A data platform with ETL pipelines and a python ml model', 'backend')).toBe('fastapi')
    expect(pick('A desktop app to rename photos offline', 'desktop')).toBe('tauri')
    expect(pick('A desktop app to rename photos offline', 'database')).toBe('sqlite')
    expect(pick('An interactive 3D product configurator in the browser with three.js', 'engine3d')).toBe('threejs')
    expect(pick('Shop with payments for customers in India via razorpay', 'payments')).toBe('razorpay')
  })

  it('penalises lock-in when the owner asks for portability', () => {
    const rec = recommendStack(analyzeIdea('A self-hosted open source team chat with user accounts, no vendor lock-in'))
    expect(rec.layers.find((l) => l.layer === 'auth')?.pick.lockIn).toBe('low')
    expect(rec.layers.find((l) => l.layer === 'realtime')?.pick.id).toBe('socketio')
  })

  it('honours an owner override and keeps the rest', () => {
    const rec = recommendStack(analyzeIdea(GYM), { mobile: 'flutter' })
    expect(rec.layers.find((l) => l.layer === 'mobile')?.pick.id).toBe('flutter')
    expect(rec.layers.find((l) => l.layer === 'mobile')?.alternatives.map((a) => a.id)).toContain('expo')
  })
})

describe('provider default model', () => {
  it('skips speech, TTS and guard models a provider lists first', async () => {
    const { bestDefaultModel } = await import('../src/shared/routing')
    // Shape of an OpenAI-compatible /models list with non-chat entries first (ids illustrative).
    expect(bestDefaultModel(['whisper-large-v3', 'playai-tts', 'llama-guard-4-12b', 'llama-3.1-8b-instant', 'llama-3.3-70b-versatile'])).toBe('llama-3.3-70b-versatile')
    expect(bestDefaultModel(['whisper-large-v3'])).toBeNull()
    expect(bestDefaultModel(['only-chat'])).toBe('only-chat')
  })
})

describe('static sites', () => {
  it('keeps a plain one-page gym site static', () => {
    const idea = 'A one-page website for a local gym: hero, weekly class schedule, membership pricing table and a contact form. Plain HTML, CSS and a little JavaScript.'
    const s = analyzeIdea(idea)
    expect(s.constraints.staticSite).toBe(true)
    expect(s.platforms).toEqual(['web'])
    expect(s.capabilities).not.toContain('auth')
    expect(pick(idea, 'frontend')).toBe('plain-html')
    expect(pick(idea, 'hosting')).toBe('static-host')
    expect(pick(idea, 'database')).toBeUndefined()
  })
  it('does not treat a site with logins as static', () => {
    expect(analyzeIdea('A one-page site with member login').constraints.staticSite).toBe(false)
  })
})

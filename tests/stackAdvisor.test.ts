import { describe, expect, it } from 'vitest'
import { analyzeIdea, applyAnswers } from '../src/shared/projectSpec'
import { recommendStack, skillQueries, architectureMarkdown } from '../src/shared/stackAdvisor'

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

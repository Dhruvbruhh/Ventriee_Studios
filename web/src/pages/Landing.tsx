import { useEffect, useRef, useState } from 'react'
import { IdeStage } from '../components/IdeStage'
import { Button } from '../components/ui'
import { DESKTOP_DOWNLOAD_URL } from '../lib/surface'
import { MorphicNavbar } from '../components/kokonut/morphic-navbar'
import GradientButton from '../components/kokonut/gradient-button'
import WidgetGrid, { type WidgetGridItem } from '../components/kokonut/bento-grid'
import AIAgentLanes, { type AgentLane } from '../components/kokonut/ai-agent-lanes'
import AICodeRun from '../components/kokonut/ai-code-run'
import TypewriterTitle from '../components/kokonut/type-writer'
import AttractButton from '../components/kokonut/attract-button'
import { MessageSquare, Users, HardDrive } from 'lucide-react'
import ActivityTerrain from '@/components/kokonutui/activity-terrain'
import activity from '@/data/github-activity.json'

interface Release {
  version: string
  exeUrl: string | null
  macArm64Url: string | null
  macX64Url: string | null
  appImageUrl: string | null
  debUrl: string | null
  published: string | null
}

/** GitHub releases API (runtime), with a clean fallback to the releases page. */
function useLatestRelease(): { release: Release | null; failed: boolean } {
  const [release, setRelease] = useState<Release | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    fetch('https://api.github.com/repos/Dhruvbruhh/Ventriee_Studios/releases/latest', {
      headers: { accept: 'application/vnd.github+json' },
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data) => {
        if (!alive) return
        const assets: Array<{ name: string; browser_download_url: string }> = data.assets ?? []
        const exe = assets.find((a) => /setup\.exe$/i.test(a.name)) ?? assets.find((a) => /\.exe$/i.test(a.name)) ?? null
        const macArm64 = assets.find((a) => /mac-arm64\.dmg$/i.test(a.name)) ?? null
        const macX64 = assets.find((a) => /mac-x64\.dmg$/i.test(a.name)) ?? null
        const appImage = assets.find((a) => /\.AppImage$/i.test(a.name)) ?? null
        const deb = assets.find((a) => /\.deb$/i.test(a.name)) ?? null
        setRelease({
          version: String(data.tag_name ?? ''),
          exeUrl: exe?.browser_download_url ?? null,
          macArm64Url: macArm64?.browser_download_url ?? null,
          macX64Url: macX64?.browser_download_url ?? null,
          appImageUrl: appImage?.browser_download_url ?? null,
          debUrl: deb?.browser_download_url ?? null,
          published: data.published_at ?? null,
        })
      })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [])
  return { release, failed }
}

const WS_LINK =
  typeof location !== 'undefined' && (location.hostname.startsWith('app.')
    || location.hostname === 'localhost' || location.hostname.endsWith('.pages.dev'))
    ? 'https://workspace.ventriee.in'
    : '/?surface=workspace'

const AGENT_LANES: AgentLane[] = [
  {
    id: 'planner',
    name: 'Planner',
    steps: [
      { tool: 'think', label: 'Scope the feature', start: 0, end: 1.5, result: 'Two parts: write the module, then review it.' },
      { tool: 'write', label: 'Hand off to Coder', start: 8, end: 9 },
    ],
  },
  {
    id: 'coder',
    name: 'Coder',
    summary: 'wrote the export module in one pass',
    steps: [
      { tool: 'read', label: 'Read the spec', start: 1.6, end: 3, result: 'Spec: export sales to a spreadsheet' },
      { tool: 'write', label: 'Write modules', start: 3.1, end: 6.6, result: 'export.py done' },
    ],
  },
  {
    id: 'reviewer',
    name: 'Reviewer',
    summary: 'flagged one edge case',
    steps: [
      { tool: 'read', label: 'Review the diff', start: 6.8, end: 8.2, result: 'No blockers, one edge case' },
      { tool: 'think', label: 'Summarise', start: 8.3, end: 10 },
    ],
  },
]

const AGENT_ANSWER =
  'The Coder wrote export.py from the planner’s spec, and the Reviewer checked it · one edge case to cover, then it ships.'

const BUILD_CODE = `import json

runs = json.load(open("ci-runs.json"))
by_day = {}
for r in runs:
    by_day.setdefault(r["day"], []).append(r["seconds"])
avg = {d: sum(s) / len(s) for d, s in by_day.items()}
lo, hi = min(avg.values()), max(avg.values())
print(f"avg {lo:.0f}s to {hi:.0f}s")`

const BUILD_BARS = [
  { label: 'Mon', value: 84 },
  { label: 'Tue', value: 86 },
  { label: 'Wed', value: 131 },
  { label: 'Thu', value: 128 },
  { label: 'Fri', value: 90 },
  { label: 'Sat', value: 88 },
]

/** "What it builds" widgets for the bento grid, keeping the original copy. */
const BUILD_WIDGETS: WidgetGridItem[] = [
  {
    id: 'plan',
    title: 'Plan in chat',
    icon: <MessageSquare className="size-3.5" />,
    defaultSpan: 2,
    render: () => (
      <div className="flex h-full flex-col justify-end gap-2">
        <MiniChat />
      </div>
    ),
  },
  {
    id: 'agents',
    title: 'A team of agents',
    icon: <Users className="size-3.5" />,
    defaultSpan: 2,
    render: () => (
      <div className="flex h-full flex-col justify-end gap-2">
        <MiniAgents />
      </div>
    ),
  },
  {
    id: 'local',
    title: 'Local-first',
    icon: <HardDrive className="size-3.5" />,
    defaultSpan: 2,
    render: () => (
      <div className="flex h-full flex-col justify-end gap-2">
        <MiniLocal />
        <p className="text-left text-sm text-zinc-400">Your code stays on your machine.</p>
      </div>
    ),
  },
]

export function AppLanding() {
  const { release, failed } = useLatestRelease()
  const exe = !failed && release?.exeUrl ? release.exeUrl : null
  const macArm64 = !failed && release?.macArm64Url ? release.macArm64Url : null
  const macX64 = !failed && release?.macX64Url ? release.macX64Url : null
  const appImage = !failed && release?.appImageUrl ? release.appImageUrl : null
  const deb = !failed && release?.debUrl ? release.debUrl : null
  const version = !failed && release?.version ? release.version : null
  const downloadLabel = exe ? `Download for Windows · ${version}` : 'Get the Windows installer'
  const onDownload = () => { window.location.href = exe ?? DESKTOP_DOWNLOAD_URL }
  const openWs = () => { window.location.href = WS_LINK }
  const assetUrl = (u: string | null) => u ?? DESKTOP_DOWNLOAD_URL

  useEffect(() => {
    document.title = 'Ventriee · say what you want, it builds it'
    setMeta('description', 'Say what you want in chat and Ventriee builds it: apps, games, scripts, websites, research and documents. Groq plans it, AI agents do the work, and free engines run on your own computer. Open source.')
    setMeta('og:title', 'Ventriee · say what you want, it builds it')
    setMeta('og:description', 'Apps, games, scripts, websites, research and documents. Groq plans it and AI agents build it on your own computer. Open source under MIT.')
    setMeta('og:type', 'website')
    setMeta('og:url', 'https://app.ventriee.in/')
    setMeta('twitter:card', 'summary')
    setMeta('twitter:title', 'Ventriee · say what you want, it builds it')
    setMeta('twitter:description', 'Apps, games, scripts, websites, research and documents, built by AI agents on your own computer.')
    setLink('canonical', 'https://app.ventriee.in/')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#09070f] text-white">
      <div className="absolute inset-x-0 top-0 -z-10 h-[60vh] bg-[radial-gradient(900px_520px_at_50%_-10%,rgba(139,92,246,0.22),transparent_62%)]" />

      <MorphicNavbar
        compact
        defaultPath="#top"
        items={{
          '#top': { name: 'Home' },
          '#builds': { name: 'Builds' },
          '#agents': { name: 'Agents' },
          '#faq': { name: 'FAQ' },
        }}
      />

      {/* Hero */}
      <header id="top" className="relative mx-auto max-w-6xl px-6 pt-32 pb-10 text-center">
        <div className="mb-5 flex items-center justify-center gap-2.5">
          <img src="/logo.png" alt="Ventriee" className="h-8 w-8 rounded-lg" />
          <span className="text-lg font-bold tracking-tight">Ventriee</span>
        </div>
        <h1 className="text-5xl font-bold leading-[1.02] tracking-tight sm:text-7xl">
          Say what you want.
          <br />
          <span className="bg-gradient-to-r from-[#a78bfa] to-[#8b5cf6] bg-clip-text text-transparent">
            It builds it.
          </span>
        </h1>
        <TypewriterTitle
          as="div"
          className="mt-5 justify-center font-sans text-white/60"
          textClassName="justify-items-center text-xl leading-snug @lg:text-2xl @2xl:text-2xl"
          sequences={[
            { text: 'An app, a game, a script, a website.', deleteAfter: true },
            { text: 'Groq plans it and creates the agents.', deleteAfter: true },
            { text: 'Free engines build it on your computer.', deleteAfter: false },
          ]}
        />
        <div className="mx-auto mt-8 max-w-4xl">
          <IdeStage />
        </div>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <GradientButton variant="purple" onClick={onDownload} className="rounded-full">
            {downloadLabel}
          </GradientButton>
          <Button variant="ghost" onClick={openWs}>Open workspace</Button>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-xs text-white/60">
          {failed ? (
            <span>Checking the latest release failed, see the releases page for current installers.</span>
          ) : (
            <>
              <a href={assetUrl(exe)} className="hover:text-white">Windows</a>
              <a href={assetUrl(macArm64)} className="hover:text-white">macOS (Apple silicon)</a>
              <a href={assetUrl(macX64)} className="hover:text-white">macOS (Intel)</a>
              <a href={assetUrl(appImage)} className="hover:text-white">Linux AppImage</a>
              <a href={assetUrl(deb)} className="hover:text-white">Linux deb</a>
            </>
          )}
        </div>
        <p className="mt-2 text-xs text-white/60">The macOS app is unsigned. If macOS blocks it, allow it in System Settings, Privacy &amp; Security.</p>
      </header>

      {/* Agents */}
      <section id="agents" className="mx-auto max-w-6xl scroll-mt-28 px-6 py-16">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Your agent team</h2>
        <p className="mt-2 max-w-xl text-white/60">
          Ask for anything in chat. Groq plans the work and creates the agents it needs.
          The built-in Frontend, Security and SEO agents are there from the start, and you can add
          your own.
        </p>
        <div className="mt-8">
          <AIAgentLanes task="Build a script that exports my sales to a spreadsheet." lanes={AGENT_LANES} answer={AGENT_ANSWER} />
        </div>
        <div className="mt-8 grid gap-5 sm:grid-cols-3">
          <ValueCard title="Frontend" body="Builds the pages and components, then checks the result in the live preview." />
          <ValueCard title="Security" body="Reviews the work for unsafe code and risky changes before it ships." />
          <ValueCard title="SEO" body="Checks titles, descriptions and page structure, and fixes what is missing." />
        </div>
      </section>

      {/* What it builds */}
      <section id="builds" className="mx-auto max-w-6xl scroll-mt-28 px-6 py-16">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">What it builds</h2>
        <p className="mt-2 max-w-xl text-white/60">Whatever you can describe. A few things to ask for:</p>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <ValueCard title="Apps" body="“Make a desktop app that tracks my expenses.”" />
          <ValueCard title="Games" body="“Build a space shooter I can play in the browser.”" />
          <ValueCard title="Scripts and bots" body="“Rename all my photos by the date they were taken.”" />
          <ValueCard title="Websites" body="“Build a booking site for a yoga studio.”" />
          <ValueCard title="Research and documents" body="“Compare three note apps and write it up in two pages.”" />
          <ValueCard title="AI tools" body="“Make a chatbot that answers from my PDF files.”" />
        </div>
        <div className="mt-8">
          <WidgetGrid items={BUILD_WIDGETS} defaultLayout={[{ id: 'plan', span: 2 }, { id: 'agents', span: 2 }, { id: 'local', span: 2 }]} />
        </div>
      </section>

      {/* Demo: ai-code-run */}
      <section id="demo" className="mx-auto max-w-6xl scroll-mt-28 px-6 py-16">
        <div className="grid items-start gap-10 lg:grid-cols-2">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Code, run, answered</h2>
            <p className="mt-2 max-w-md text-white/60">
              Agents write real scripts, run them against your data,
              and hand back the answer with the chart it drew.
            </p>
          </div>
          <AICodeRun
            prompt="Did last week's change make builds slower?"
            message="I'll read the CI timings and chart them by day."
            filename="build_times.py"
            code={BUILD_CODE}
            stdout="avg 84s to 131s"
            bars={BUILD_BARS}
            answer="Builds jumped to about 130s on Wednesday and Thursday, right after the new image step landed, and fell back to 90s once caching was on."
          />
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-6">
        <Reveal text="Ventriee is a desktop IDE with an AI team built in: a familiar VS Code-style editor with terminal, previews and source control; agents that plan, write and run code; and full control over every change, all local-first, with a small model that fits on modest hardware." />
      </section>

      {/* Why */}
      <section className="mx-auto max-w-6xl px-6 py-16">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Why Ventriee</h2>
        <div className="mt-8 grid gap-5 sm:grid-cols-3">
          <ValueCard title="Free engines do the building" body="The agents work through the free coding tools you already have, such as OpenCode, run on your own machine." />
          <ValueCard title="Your keys, your accounts" body="You bring a free Groq key and your own hosting. Nothing is billed or owned by Ventriee." />
          <ValueCard title="Open source under MIT" body="The app is open source under the MIT licence, so you can read it, change it and run it yourself." />
        </div>
      </section>

      {/* Built in the open: real GitHub activity (data from scripts/github-activity.mjs) */}
      <section id="activity" className="mx-auto max-w-6xl scroll-mt-28 px-6 py-16">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Built in the open</h2>
        <p className="mt-2 max-w-xl text-white/60">
          {activity.total.toLocaleString('en-US')} contributions in the last year by @{activity.login}. Drag to turn it.
        </p>
        <div className="mt-8">
          <ActivityTerrain
            title="Contributions"
            data={activity.data}
            endDate={activity.endDate}
            className="[--terrain-0:#1c1530] [--terrain-1:#3b2a6b] [--terrain-2:#5b3fb0] [--terrain-3:#8b5cf6] [--terrain-4:#c4b5fd] [--terrain-accent:#a78bfa] [--terrain-text:#8b84a3] dark:[--terrain-0:#1c1530] dark:[--terrain-1:#3b2a6b] dark:[--terrain-2:#5b3fb0] dark:[--terrain-3:#8b5cf6] dark:[--terrain-4:#c4b5fd] dark:[--terrain-accent:#a78bfa] dark:[--terrain-text:#8b84a3]"
          />
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-6xl px-6 pb-16">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">How it works</h2>
        <div className="mt-8 grid gap-6 sm:grid-cols-3">
          <TrackStep n="01" title="Say it" body="Say what you want in chat. Groq plans it and creates the agents it needs. If something is unclear, it asks." />
          <TrackStep n="02" title="Build" body="Free engines such as OpenCode build it on your machine, with the agents reporting as they go." />
          <TrackStep n="03" title="Use it" body="The files are on your computer. Websites and web apps can also go online in your own Vercel, Supabase or Convex account." />
        </div>
      </section>

      {/* Setup */}
      <section className="mx-auto max-w-6xl px-6 pb-16">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Set up once</h2>
        <p className="mt-2 max-w-xl text-white/60">
          Three things, all yours. Ventriee does not supply keys or host anything for you.
        </p>
        <div className="mt-8 grid gap-6 sm:grid-cols-3">
          <TrackStep n="01" title="Your Groq key" body="Save a free Groq key in Settings so the conductor can plan and set up agents." />
          <TrackStep n="02" title="A coding tool" body="Install a free coding tool such as OpenCode and connect it in Settings. Other CLI tools work too." />
          <TrackStep n="03" title="Your hosting" body="Connect your own Vercel, Supabase or Convex account so websites and web apps can go online. Skip it if you do not need that." />
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-3xl scroll-mt-28 px-6 py-16">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">FAQ</h2>
        <div className="mt-8 flex flex-col gap-3">
          <Faq q="Does it work if I have a low-end PC?" a="Yes. The built-in conductor model is small enough to run locally on modest hardware; heavier agents can use any model you connect, including remote APIs." />
          <Faq q="Can I use my own model or API?" a="Yes. You bring your own keys and accounts, including a free Groq key for planning, and you can connect other local or hosted models too." />
          <Faq q="Is there code stored in the cloud?" a="Your project files stay on your machine, apart from what your agents send to the AI services you connect. While you are signed in, project names, task titles, task status and which model is working sync to your workspace, never your code, files, prompts or keys. This is on by default, and you can turn it off in the app. Sign-in uses Supabase. When you put a project online, it deploys to the hosting account you connected." />
          <Faq q="Do I need an account to try it?" a="Downloading and installing is free. You'll sign in with a workspace account so the desktop and the web workspace stay in sync." />
          <Faq q="What do I need to set up?" a="Your own free Groq key, a coding tool such as OpenCode, and your own Vercel, Supabase or Convex account if you want to put projects online." />
          <Faq q="Is it open source?" a="Yes, Ventriee is open source under the MIT licence. You can read the code, change it and build it yourself." />
          <Faq q="How do updates work?" a="The desktop auto-updates in the background, so you always run the latest agents and fixes." />
        </div>
      </section>

      {/* Final CTA */}
      <section className="mx-auto max-w-4xl px-6 py-16 text-center">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-5xl">Your next build, ready when you are</h2>
        <p className="mt-3 text-white/60">Download the Windows installer, or open the workspace to start planning.</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <AttractButton onClick={onDownload}>{downloadLabel}</AttractButton>
          <Button variant="ghost" onClick={openWs}>Open workspace</Button>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/10 px-6 py-12">
        <div className="mx-auto flex max-w-6xl flex-col gap-6">
          <div className="flex items-center gap-2.5">
            <img src="/logo.png" alt="Ventriee" className="h-7 w-7 rounded-lg" />
            <span className="text-lg font-bold tracking-tight">Ventriee</span>
          </div>
          <nav className="flex flex-wrap gap-6 text-sm text-white/65" aria-label="Footer">
            <a href={WS_LINK} className="hover:text-white">Workspace</a>
            <a href={DESKTOP_DOWNLOAD_URL} className="hover:text-white">Releases</a>
            <a href={WS_LINK} className="hover:text-white">Sign in</a>
          </nav>
          <div className="flex flex-col gap-1 text-xs text-white/55">
            <span>Windows 10/11 (64-bit) · dual-core 2 GHz · 4 GB RAM min, 8 GB recommended · ~500 MB storage · macOS and Linux builds available</span>
            <span>© 2026 Ventriee Studios. Open source under MIT. Your code stays local; only project metadata syncs.</span>
          </div>
        </div>
      </footer>
    </div>
  )
}

function ValueCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-6">
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-white/60">{body}</p>
    </div>
  )
}

function TrackStep({ n, title, body }: { n: string; title: string; body: string }) {
  return (
    <div className="rounded-3xl border border-white/10 bg-white/[0.02] p-6 text-center">
      <div className="mx-auto grid size-12 place-items-center rounded-full border border-white/15 font-semibold text-[#a78bfa]">{n}</div>
      <h3 className="mt-4 text-lg font-semibold">{title}</h3>
      <p className="mt-2 text-sm text-white/60">{body}</p>
    </div>
  )
}

function Faq({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-4" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none items-center justify-between text-[15px] font-semibold" aria-expanded={open}>
        {q}
        <span className="text-white/60">{open ? '–' : '+'}</span>
      </summary>
      <p className="mt-2 text-sm leading-relaxed text-white/60">{a}</p>
    </details>
  )
}

function Reveal({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) { setSeen(true); io.disconnect() }
      }
    }, { threshold: 0.4 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <p ref={ref} className="text-center text-2xl font-medium leading-snug tracking-tight sm:text-3xl">
      {text.split(' ').map((w, i) => (
        <span key={i} className={`transition-opacity duration-700 ${seen ? 'opacity-100' : 'opacity-20'}`} style={{ transitionDelay: `${i * 65}ms` }}>{w}{' '}</span>
      ))}
    </p>
  )
}

function MiniChat() {
  return (
    <div className="flex flex-col gap-2 text-left text-xs" aria-hidden="true">
      <div className="self-end rounded-2xl rounded-br-md bg-[#8b5cf6]/20 px-3 py-2 text-white/80">Build an agency landing page</div>
      <div className="self-start rounded-2xl rounded-bl-md border border-white/10 bg-white/[0.05] px-3 py-2 text-white/60">Breaking it into reviewable steps…</div>
    </div>
  )
}

function MiniAgents() {
  return (
    <div className="flex flex-col items-center gap-2.5" aria-hidden="true">
      <div className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-xs text-white/60">conductor</div>
      <div className="flex gap-4 text-white/25">· · ·</div>
      <div className="flex gap-2">
        <span className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-xs text-white/60">write</span>
        <span className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-xs text-white/60">review</span>
        <span className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-xs text-white/60">run</span>
      </div>
    </div>
  )
}

function MiniLocal() {
  return (
    <div className="flex flex-col items-center gap-2.5" aria-hidden="true">
      <div className="relative h-[52px] w-16 rounded-[10px] border-2 border-white/15 bg-white/[0.03]">
        <div className="absolute inset-1.5 rounded-[6px] bg-white/[0.04] border border-white/10" />
        <div className="absolute left-2 right-2 -bottom-1.5 h-1 rounded-full bg-white/15" />
      </div>
      <div className="text-xs font-semibold text-[#a78bfa]">100% local</div>
    </div>
  )
}

function setLink(rel: string, href: string) {
  let el = document.head.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null
  if (!el) { el = document.createElement('link'); el.setAttribute('rel', rel); document.head.appendChild(el) }
  el.setAttribute('href', href)
}

function setMeta(property: string, content: string) {
  const named = property === 'description' || property.startsWith('twitter:')
  const selector = named ? `meta[name="${property}"]` : `meta[property="${property}"]`
  let el = document.head.querySelector(selector) as HTMLMetaElement | null
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(property === 'description' || property.startsWith('twitter:') ? 'name' : 'property', property)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

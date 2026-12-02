import { useEffect, useRef, useState } from 'react'
import { Button } from '../components/ui'
import { DESKTOP_DOWNLOAD_URL } from '../lib/surface'

interface Release {
  version: string
  exeUrl: string | null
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
        const exe = assets.find((a) => /\.exe$/i.test(a.name)) ?? null
        setRelease({
          version: String(data.tag_name ?? ''),
          exeUrl: exe?.browser_download_url ?? null,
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

export function AppLanding() {
  const { release, failed } = useLatestRelease()
  const exe = !failed && release?.exeUrl ? release.exeUrl : null
  const version = !failed && release?.version ? release.version : null
  const downloadLabel = exe ? `Download for Windows · ${version}` : 'Get the Windows installer'
  const onDownload = () => { window.location.href = exe ?? DESKTOP_DOWNLOAD_URL }
  const openWs = () => { window.location.href = WS_LINK }

  useEffect(() => {
    document.title = 'Ventriee — a local-first AI IDE that builds with you'
    setMeta('description', 'Ventriee is a local-first AI IDE: plan in chat, a team of AI agents builds it, and a tiny built-in conductor model runs on low-end PCs. Works with any model or API. Download for Windows.')
    setMeta('og:title', 'Ventriee — local-first AI IDE')
    setMeta('og:description', 'Plan in chat; a team of AI agents builds it. Runs on low-end PCs with any model. Download the Windows installer.')
    setMeta('og:type', 'website')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="landing">
      <PillNav onOpenWs={openWs} />

      <header className="hero" id="top">
        <IdeMock />
        <div className="hero-content">
          <div className="hero-row">
            <h1>A local-first AI IDE<br /><em>that builds with you</em></h1>
            <div className="hero-ctas">
              <Button variant="primary" onClick={onDownload}>{downloadLabel}</Button>
              <Button variant="ghost" onClick={openWs}>Open workspace</Button>
            </div>
          </div>
          <p className="lead">
            Plan in chat. A team of AI agents builds it while a tiny built-in conductor model
            keeps everything moving, even on a low-end PC, with any model or API.
          </p>
          <div className="faint hero-meta">
            {failed ? 'Checking the latest release failed, see the releases page for current installers.' : 'Windows installer · auto-updates · free to start'}
          </div>
        </div>
      </header>

      <section id="builds" className="land-section">
        <h2>What it builds</h2>
        <p className="muted section-led">One goal in chat, a whole engineering loop in motion.</p>
        <div className="build-grid">
          <BuildCard title="Plan in chat" body="Describe what you want. The conductor turns it into concrete, reviewable steps.">
            <MiniChat />
          </BuildCard>
          <BuildCard title="A team of agents" body="Agents write, review and refactor code, reporting progress as they go.">
            <MiniAgents />
          </BuildCard>
          <BuildCard title="Local-first" body="Your code stays on your machine. Only the metadata the workspace needs ever syncs.">
            <MiniLocal />
          </BuildCard>
        </div>
      </section>

      <section className="statement">
        <Reveal text="Ventriee is a desktop IDE with an AI team built in: a familiar VS Code-style editor with terminal, previews and source control; agents that plan, write and run code; and full control over every change, all local-first, with a small model that fits on modest hardware." />
      </section>

      <section id="why" className="land-section">
        <h2>Why Ventriee</h2>
        <div className="why-grid">
          <ValueCard title="Runs on low-end PCs" body="A tiny built-in conductor model coordinates agents locally, so the whole team moves even on modest hardware." />
          <ValueCard title="Any model or API" body="Bring your own key: Ollama, OpenAI-compatible endpoints and more. You're never locked to one provider." />
          <ValueCard title="Keeps itself current" body="Auto-updates land in the background, so you always run the latest agents and fixes." />
        </div>
      </section>

      <section id="how" className="land-section">
        <h2>How it works</h2>
        <div className="track">
          <TrackStep n="01" title="Plan" body="Describe the goal and constraints in chat. The conductor scopes the work." />
          <TrackStep n="02" title="Build" body="A team of agents writes code, runs it and reports results in real time." />
          <TrackStep n="03" title="Ship" body="You review, tweak or redirect. The IDE auto-updates, so the next build is sharper." />
        </div>
      </section>

      <section id="faq" className="land-section">
        <h2>FAQ</h2>
        <div className="stack">
          <Faq q="Does it work if I have a low-end PC?" a="Yes. The built-in conductor model is small enough to run locally on modest hardware; heavier agents can use any model you connect, including remote APIs." />
          <Faq q="Can I use my own model or API?" a="Absolutely. Bring your own key and connect any local or hosted model — Ollama, OpenAI-compatible endpoints, and more. You're never locked to one provider." />
          <Faq q="Is there code stored in the cloud?" a="Your code is local-first. Only the metadata the workspace needs (projects, tasks, device status) is synced — never file contents or prompts." />
          <Faq q="Do I need an account to try it?" a="Downloading and installing is free. You'll sign in with a workspace account so the desktop and the web workspace stay in sync." />
          <Faq q="How do updates work?" a="The desktop auto-updates in the background, so you always run the latest agents and fixes." />
        </div>
      </section>

      <section className="final-cta card">
        <h2>Your next build, ready when you are</h2>
        <p className="muted">Download the Windows installer, or open the workspace to start planning.</p>
        <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
          <Button variant="primary" onClick={onDownload}>{downloadLabel}</Button>
          <Button variant="ghost" onClick={openWs}>Open workspace</Button>
        </div>
      </section>

      <footer className="land-foot">
        <div className="foot-brand">Ventriee<span>.</span></div>
        <nav className="foot-links" aria-label="Footer">
          <a href={WS_LINK}>Workspace</a>
          <a href={DESKTOP_DOWNLOAD_URL}>Releases</a>
          <a href={WS_LINK}>Sign in</a>
        </nav>
        <div className="foot-meta faint">
          <span>Windows 10/11 (64-bit) · dual-core 2 GHz · 4 GB RAM min, 8 GB recommended · ~500 MB storage · macOS/Linux coming soon</span>
          <span>© 2026 Ventriee Studios. Your code stays local; only project metadata syncs.</span>
        </div>
      </footer>
    </div>
  )
}

function PillNav({ onOpenWs }: { onOpenWs: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <nav className="pill-nav">
      <a className="brand" href="#top">Ventriee<span>.</span></a>
      <div className={`pill-links ${open ? 'open' : ''}`} id="pill-links">
        <a href="#builds">What it builds</a>
        <a href="#why">Why</a>
        <a href="#how">How it works</a>
        <a href="#faq">FAQ</a>
        <Button onClick={onOpenWs}>Open workspace</Button>
      </div>
      <button className="menu-btn" aria-controls="pill-links" aria-expanded={open}
        aria-label={open ? 'Close menu' : 'Menu'} onClick={() => setOpen((o) => !o)}>
        {open ? '✕' : '☰'}
      </button>
    </nav>
  )
}

function BuildCard({ title, body, children }: { title: string; body: string; children: React.ReactNode }) {
  return (
    <article className="build-card card card-pad">
      <div className="build-visual">{children}</div>
      <h3>{title}</h3>
      <p className="muted">{body}</p>
    </article>
  )
}

function ValueCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="value-card card card-pad">
      <h3>{title}</h3>
      <p className="muted">{body}</p>
    </div>
  )
}

function TrackStep({ n, title, body }: { n: string; title: string; body: string }) {
  return (
    <div className="track-step">
      <div className="track-n">{n}</div>
      <h3>{title}</h3>
      <p className="muted">{body}</p>
    </div>
  )
}

function Faq({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="faq card card-pad" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary aria-expanded={open}>{q}</summary>
      <p className="muted" style={{ marginTop: 10, fontSize: 13.5 }}>{a}</p>
    </details>
  )
}

/** Big statement that brightens word by word as it scrolls into view. */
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
    <p ref={ref} className={`statement-text ${seen ? 'seen' : ''}`}>
      {text.split(' ').map((w, i) => (
        <span key={i} className="word" style={{ transitionDelay: `${i * 65}ms` }}>{w}{' '}</span>
      ))}
    </p>
  )
}

/* Small CSS-only mocks for the "What it builds" cards. */

function MiniChat() {
  return (
    <div className="mini-chat" aria-hidden="true">
      <div className="mini-bubble user">Build an agency landing page</div>
      <div className="mini-bubble agent">Breaking it into reviewable steps…</div>
    </div>
  )
}

function MiniAgents() {
  return (
    <div className="mini-agents" aria-hidden="true">
      <div className="agent-node core">conductor</div>
      <div className="agent-links"><span /><span /><span /></div>
      <div className="agent-row">
        <div className="agent-node">write</div>
        <div className="agent-node">review</div>
        <div className="agent-node">run</div>
      </div>
    </div>
  )
}

function MiniLocal() {
  return (
    <div className="mini-local" aria-hidden="true">
      <div className="local-icon"><span className="local-screen" /><span className="local-base" /></div>
      <div className="local-tag">100% local</div>
    </div>
  )
}

/** A pure-HTML/CSS mock of the IDE window (no fake screenshots). */
function IdeMock() {
  return (
    <div className="ide-mock" aria-hidden="true">
      <div className="mock-bar"><span className="dot" /><span className="dot" /><span className="dot" /><span className="mock-title">project — Ventriee IDE</span></div>
      <div className="mock-body">
        <div className="mock-sidebar">
          {['Explorer', 'Search', 'Git', 'Run', 'Agents'].map((s, i) => <div key={s} className={i === 4 ? 'mock-nav active' : 'mock-nav'}>{s}</div>)}
        </div>
        <div className="mock-main">
          <div className="mock-chat">
            <div className="mock-line user"><span className="mock-bubble">Build me a landing page for the agency.</span></div>
            <div className="mock-line agent"><span className="mock-bubble">Got it. I'll scaffold the page, add sections, and open a live preview.</span></div>
            <div className="mock-line agent-meta"><span className="mock-bubble faint">planning · agent: conductor · model: local</span></div>
          </div>
          <div className="mock-split">
            <div className="mock-editor">
              <div className="mock-code"><span className="c1">const</span> <span className="c2">hero</span> = <span className="c1">document</span>.querySelector(<span className="c3">'.hero'</span>)</div>
              <div className="mock-code"><span className="c1">hero</span>.innerHTML = <span className="c3">renderHero(agent.copy)</span></div>
            </div>
            <div className="mock-terminal">
              <div className="term-line"><span className="c1">$</span> npm run dev</div>
              <div className="term-line c2">  VITE v5.4.0 ready in 320ms</div>
              <div className="term-line"><span className="c3">➜ local:</span> http://localhost:5173</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function setMeta(property: string, content: string) {
  let el = document.head.querySelector(`meta[property="${property}"]`) as HTMLMetaElement | null
  if (!el) { el = document.createElement('meta'); el.setAttribute('property', property); document.head.appendChild(el) }
  el.setAttribute('content', content)
  // The standard name="description" meta is what most search engines read.
  if (property === 'description') {
    let named = document.head.querySelector('meta[name="description"]') as HTMLMetaElement | null
    if (!named) { named = document.createElement('meta'); named.setAttribute('name', 'description'); document.head.appendChild(named) }
    named.setAttribute('content', content)
  }
}

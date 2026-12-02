import { useEffect, useState } from 'react'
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
      <nav className="land-nav">
        <div className="brand">Ventriee<span>.</span></div>
        <div className="row">
          <a className="link" href={WS_LINK}>Open workspace →</a>
        </div>
      </nav>

      <header className="hero">
        <h1>A local-first AI IDE<br />that builds <em>with</em> you</h1>
        <p className="lead">
          Plan in chat. A team of AI agents builds it while a tiny built-in conductor model
          keeps everything moving — even on a low-end PC, with any model or API.
        </p>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          {exe
            ? <Button variant="primary" onClick={() => { window.location.href = exe }}>Download for Windows · {version}</Button>
            : <Button variant="primary" onClick={() => { window.location.href = DESKTOP_DOWNLOAD_URL }}>Get the Windows installer</Button>}
          <Button onClick={() => { window.location.href = WS_LINK }}>Go to the workspace</Button>
        </div>
        <div className="faint" style={{ marginTop: 10, fontSize: 13 }}>
          {failed ? 'Checking the latest release failed — see the releases page for current installers.' : 'Windows installer · auto-updates · free to start'}
        </div>
      </header>

      <section className="land-section">
        <h2>What is Ventriee?</h2>
        <p className="muted" style={{ maxWidth: 680 }}>
          Ventriee is a desktop IDE with an AI team built in. You describe the outcome in chat;
          agents plan, write and run code; and you keep full control over every change — all local-first,
          with a small model that fits on modest hardware.
        </p>
        <div className="feature-grid">
          <Feature icon="✍" title="Plan in chat" body="Describe what you want. The conductor turns it into concrete, reviewable steps." />
          <Feature icon="⚙" title="A team of agents" body="Agents write, review and refactor code, reporting progress as they go." />
          <Feature icon="▦" title="VS Code-style editor" body="A familiar editing experience with terminal, previews and source control." />
          <Feature icon="◈" title="Built-in conductor model" body="A tiny on-device model coordinates agents — so it runs on low-end PCs." />
          <Feature icon="⇄" title="Any model or API" body="Bring your own key: connect any local or hosted model and switch freely." />
          <Feature icon="↑" title="Auto-updates" body="The IDE keeps itself current, so you always have the latest agents." />
        </div>
      </section>

      <section className="land-section">
        <h2>How it works</h2>
        <div className="steps">
          <Step n="1" title="Plan in chat" body="Describe the goal and constraints. The conductor scopes the work." />
          <Step n="2" title="Agents build" body="A team of agents writes code, runs it and reports results in real time." />
          <Step n="3" title="You review" body="Approve, tweak or redirect. Every change stays in your hands." />
          <Step n="4" title="Ship & update" body="The IDE auto-updates, so the next build is even sharper." />
        </div>
      </section>

      <section className="land-section">
        <h2>The workspace, in a window</h2>
        <Mockup />
      </section>

      <section className="land-section">
        <h2>System requirements</h2>
        <div className="card" style={{ overflow: 'hidden', maxWidth: 640 }}>
          <table>
            <tbody>
              <tr><td className="muted" style={{ width: 220 }}>OS</td><td>Windows 10/11 (64-bit)</td></tr>
              <tr><td className="muted">CPU</td><td>Dual-core, 2 GHz (a conductor model runs on low-end PCs)</td></tr>
              <tr><td className="muted">Memory</td><td>4 GB RAM minimum, 8 GB recommended</td></tr>
              <tr><td className="muted">Storage</td><td>~500 MB, plus space for your projects</td></tr>
              <tr><td className="muted">Network</td><td>None required for local agents; internet to reach remote models</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="land-section">
        <h2>Install</h2>
        <div className="grid grid-2">
          <div className="card card-pad">
            <div className="stat-label">Windows</div>
            <div style={{ fontSize: 15, fontWeight: 600, margin: '8px 0 4px' }}>
              {version ? `Version ${version}` : 'Latest release'}
            </div>
            <p className="muted" style={{ fontSize: 13, marginBottom: 14 }}>
              Download the installer, run it, and sign in with the same account you use in the workspace.
            </p>
            {exe
              ? <Button variant="primary" onClick={() => { window.location.href = exe }}>Download setup.exe · {version}</Button>
              : <Button variant="primary" onClick={() => { window.location.href = DESKTOP_DOWNLOAD_URL }}>Open releases page</Button>}
          </div>
          <div className="card card-pad">
            <div className="stat-label">macOS / Linux</div>
            <div style={{ fontSize: 15, fontWeight: 600, margin: '8px 0 4px' }}>Coming soon</div>
            <p className="muted" style={{ fontSize: 13, marginBottom: 14 }}>
              We're building native installers for Apple silicon and Linux. Sign up in the workspace to hear when they land.
            </p>
            <Button onClick={() => { window.location.href = WS_LINK }}>Join the workspace</Button>
          </div>
        </div>
      </section>

      <section className="land-section">
        <h2>FAQ</h2>
        <div className="stack">
          <Faq q="Does it work if I have a low-end PC?" a="Yes. The built-in conductor model is small enough to run locally on modest hardware; heavier agents can use any model you connect, including remote APIs." />
          <Faq q="Can I use my own model or API?" a="Absolutely. Bring your own key and connect any local or hosted model — Ollama, OpenAI-compatible endpoints, and more. You're never locked to one provider." />
          <Faq q="Is there code stored in the cloud?" a="Your code is local-first. Only the metadata the workspace needs (projects, tasks, device status) is synced — never file contents or prompts." />
          <Faq q="Do I need an account to try it?" a="Downloading and installing is free. You'll sign in with a workspace account so the desktop and the web workspace stay in sync." />
          <Faq q="How do updates work?" a="The desktop auto-updates in the background, so you always run the latest agents and fixes." />
        </div>
      </section>

      <footer className="land-foot">
        <span>Ventriee<span style={{ color: 'var(--accent)' }}>.</span></span>
        <span className="faint" style={{ fontSize: 13 }}>
          <a href={WS_LINK}>Workspace</a> · <a href={DESKTOP_DOWNLOAD_URL}>Releases</a>
        </span>
      </footer>
    </div>
  )
}

function Feature({ icon, title, body }: { icon: string; title: string; body: string }) {
  return (
    <div className="card card-pad feature">
      <div className="feature-icon">{icon}</div>
      <div style={{ fontWeight: 700, fontSize: 15 }}>{title}</div>
      <div className="muted" style={{ fontSize: 13.5 }}>{body}</div>
    </div>
  )
}

function Step({ n, title, body }: { n: string; title: string; body: string }) {
  return (
    <div className="card card-pad">
      <div className="feature-icon">{n}</div>
      <div style={{ fontWeight: 700, fontSize: 15 }}>{title}</div>
      <div className="muted" style={{ fontSize: 13.5 }}>{body}</div>
    </div>
  )
}

function Faq({ q, a }: { q: string; a: string }) {
  return (
    <details className="card card-pad faq">
      <summary>{q}</summary>
      <p className="muted" style={{ marginTop: 10, fontSize: 13.5 }}>{a}</p>
    </details>
  )
}

/** A pure-HTML/CSS mock of the IDE window (no fake screenshots). */
function Mockup() {
  return (
    <div className="mockup">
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

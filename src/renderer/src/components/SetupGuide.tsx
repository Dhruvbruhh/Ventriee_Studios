import { useEffect, useState } from 'react'
import { homepage } from '../../../shared/auth-config'
import { HostingTab } from '../panels/SettingsPanel'
import { Modal } from '../shell'
import { guard, useStore } from '../store'
import { Toolchains } from './Toolchains'

const STEPS = ['Free AI key', 'Builder', 'Hosting']
const KEYS_URL = 'https://console.groq.com/keys'
const NODE_URL = 'https://nodejs.org/en/download'
const INSTALL = 'npm i -g opencode-ai'
type Check = { ok: boolean; rejected: boolean; detail: string }

const open = (url: string) => void guard(() => window.ventriee.openExternal(url))

/** First run, one step at a time. The Groq key comes first because Groq is the conductor: `onDone` is only reached with one saved. */
export function SetupGuide({ onDone, onLater, simple = false }: { onDone: () => void; onLater: () => void; simple?: boolean }) {
  // Simple mode asks for a hosting account only when there is something to put online.
  const steps = simple ? STEPS.slice(0, 2) : STEPS
  const [step, setStep] = useState(0)
  const [keyReady, setKeyReady] = useState(false)
  const last = step === steps.length - 1
  return (
    <Modal title="Get set up" subtitle={`Step ${step + 1} of ${steps.length}. You do this once.`} onClose={keyReady ? onDone : onLater} narrow>
      <ol className="setup-steps">
        {steps.map((name, i) => <li key={name} className={i === step ? 'on' : i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}>{i + 1}. {name}</li>)}
      </ol>
      {step === 0 ? <GroqStep simple={simple} ready={keyReady} onReady={setKeyReady} /> : step === 1 ? <BuilderStep simple={simple} /> : <HostingTab />}
      <div className="flex gap-8 space-above">
        {step > 0 ? <button className="btn" onClick={() => setStep(step - 1)}>Back</button> : null}
        <button className="btn primary" disabled={!keyReady} onClick={() => last ? onDone() : setStep(step + 1)}>{last ? 'Finish' : 'Next'}</button>
        {step === 0 && !keyReady ? <span className="hint">Add your Groq key to continue.</span> : null}
      </div>
    </Modal>
  )
}

function GroqStep({ simple, ready, onReady }: { simple: boolean; ready: boolean; onReady: (ready: boolean) => void }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [check, setCheck] = useState<Check | null>(null)

  const test = async () => {
    const r = await guard(() => window.ventriee.testEngine('api-groq', '', ''))
    const rejected = /^HTTP 40[13]\b/.test(r?.detail ?? '')
    setCheck(r && { ...r, rejected })
    // Offline or Groq is down: the saved key may be fine, so only a refusal blocks the next step.
    onReady(r !== null && !rejected)
  }
  // A key from an earlier version or the GROQ_API_KEY variable counts, if Groq accepts it.
  useEffect(() => {
    void (async () => {
      const saved = await guard(() => window.ventriee.credentials())
      if (!saved?.some((c) => c.engine === 'api-groq' && c.configured)) return
      setBusy(true)
      await test()
      setBusy(false)
    })()
  }, [])

  const save = async () => {
    setBusy(true)
    if (await guard(() => window.ventriee.saveCredential('api-groq', key.trim())) !== null) {
      setKey('')
      await test()
    }
    setBusy(false)
  }

  return <>
    <p className="dim text-sm lh-relaxed">
      Ventriee thinks with an AI called Groq. It is free to start, and you need your own key: a long password that lets Ventriee use it.
    </p>
    <ol className="setup-list">
      <li>Press this button. Groq opens in your browser. <button className="btn tiny" onClick={() => open(KEYS_URL)}>Open Groq</button></li>
      <li>Sign in there, for example with Google.</li>
      <li>Press <b>Create API Key</b> and type any name, like &ldquo;Ventriee&rdquo;.</li>
      <li>Press <b>Copy</b>. The key starts with <span className="mono">gsk_</span> and Groq shows it only once.</li>
      <li>Come back here and paste it:</li>
    </ol>
    <form className="flex gap-8" onSubmit={(e) => { e.preventDefault(); if (key.trim() && !busy) void save() }}>
      <input className="input mono grow" type="password" autoComplete="off" aria-label="Groq API key" placeholder="gsk_…" value={key} onChange={(e) => setKey(e.target.value)} />
      <button className="btn primary" disabled={busy || !key.trim()}>{busy ? 'Checking…' : 'Save and check'}</button>
    </form>
    <p className="hint" role="status">
      {check?.ok ? <span className="badge ok">Groq accepted your key</span>
        : check?.rejected ? <span className="error-text">Groq refused this key. Create a new one and paste it again.</span>
        : check ? `Key saved, but Groq could not be reached to check it (${check.detail}).`
        : simple ? 'The key stays on this computer. Your ideas are sent to Groq so it can plan them.'
        : 'Stored in your computer\'s keychain. Your briefs are sent to Groq for planning; you can turn this off in Settings → Run policy.'}
    </p>
    {ready && !check?.ok ? <p className="hint">You can continue.</p> : null}
  </>
}

function BuilderStep({ simple }: { simple: boolean }) {
  const tools = useStore((s) => s.snapshot)!.providers.filter((p) => p.kind === 'cli' && p.available)
  const [checking, setChecking] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [result, setResult] = useState<Awaited<ReturnType<typeof window.ventriee.toolsInstallBuilder>> | null>(null)
  const install = async () => {
    setInstalling(true)
    setResult(await guard(() => window.ventriee.toolsInstallBuilder()))
    setInstalling(false)
  }
  const recheck = async () => {
    setChecking(true)
    await guard(() => window.ventriee.testEngine('cli-opencode', '', ''))
    setChecking(false)
  }
  return <>
    <p className="dim text-sm lh-relaxed">This is the tool that writes the code. OpenCode has free AI models, so it is the easiest start.</p>
    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">On this computer</div>
        <div className="kv-row-sub">{tools.length ? tools.map((t) => <span key={t.engine} className="tool-chip on">✓ {t.label}</span>) : 'Nothing here yet. Without one, Ventriee can talk but cannot build.'}</div>
      </div>
      <button className="btn tiny" disabled={checking} onClick={() => void recheck()}>{checking ? 'Checking…' : 'Check again'}</button>
    </div>
    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">OpenCode (free)</div>
        <div className="kv-row-sub" role="status">
          {installing ? 'Installing. This can take a few minutes.'
            : tools.some((t) => t.engine === 'cli-opencode') ? 'Installed. You are ready.'
            : result?.needsNode ? <>First install Node.js: <button className="link" onClick={() => open(NODE_URL)}>open nodejs.org</button>, press the big download button, run the file and keep pressing Next. Then close Ventriee, open it again and come back here.</>
            : result?.ok ? 'Installed. Close Ventriee and open it again so it can find it.'
            : result ? <>That did not work. Check your internet and try again.<details><summary>Technical details</summary><span className="mono">{result.detail}</span></details></>
            : simple ? 'Press the button and Ventriee installs it on this computer.' : <>Or run <span className="mono">{INSTALL}</span> in a terminal, then press Check again.</>}
        </div>
      </div>
      {tools.some((t) => t.engine === 'cli-opencode') ? null : <button className="btn primary" disabled={installing} onClick={() => void install()}>{installing ? 'Installing…' : 'Install it for me'}</button>}
    </div>
    {simple ? null : <>
    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">Or use something else</div>
        <div className="kv-row-sub">Claude Code, Codex, Gemini and Ollama work too. API keys for other free models go in Settings → Engines.</div>
      </div>
      <button className="btn tiny" onClick={() => open(`${homepage}#engines`)}>Read the guide</button>
    </div>
    <div className="section-label space-above">Your coding tools</div>
    <Toolchains />
    </>}
  </>
}

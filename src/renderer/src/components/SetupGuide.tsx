import { useEffect, useState } from 'react'
import { homepage } from '../../../shared/auth-config'
import { HostingTab } from '../panels/SettingsPanel'
import { Modal } from '../shell'
import { guard, useStore } from '../store'
import { Toolchains } from './Toolchains'

const STEPS = ['Groq key', 'Builder', 'Hosting']
const KEYS_URL = 'https://console.groq.com/keys'
const INSTALL = 'npm i -g opencode-ai'
type Check = { ok: boolean; rejected: boolean; detail: string }

const open = (url: string) => void guard(() => window.ventriee.openExternal(url))

/** First run, one step at a time. The Groq key comes first because Groq is the conductor: `onDone` is only reached with one saved. */
export function SetupGuide({ onDone, onLater }: { onDone: () => void; onLater: () => void }) {
  const [step, setStep] = useState(0)
  const [keyReady, setKeyReady] = useState(false)
  const last = step === STEPS.length - 1
  return (
    <Modal title="Get set up" subtitle={`Step ${step + 1} of ${STEPS.length}`} onClose={keyReady ? onDone : onLater} narrow>
      <ol className="setup-steps">
        {STEPS.map((name, i) => <li key={name} className={i === step ? 'on' : i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}>{i + 1}. {name}</li>)}
      </ol>
      {step === 0 ? <GroqStep ready={keyReady} onReady={setKeyReady} /> : step === 1 ? <BuilderStep /> : <HostingTab />}
      <div className="flex gap-8 space-above">
        {step > 0 ? <button className="btn" onClick={() => setStep(step - 1)}>Back</button> : null}
        <button className="btn primary" disabled={!keyReady} onClick={() => last ? onDone() : setStep(step + 1)}>{last ? 'Finish' : 'Next'}</button>
        {step === 0 && !keyReady ? <span className="hint">Add your Groq key to continue.</span> : null}
      </div>
    </Modal>
  )
}

function GroqStep({ ready, onReady }: { ready: boolean; onReady: (ready: boolean) => void }) {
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
      Groq is your conductor. It reads the brief, creates the agents and hands out the tasks. Groq has a free plan, and the key is your own.
    </p>
    <ol className="setup-list">
      <li>Open the Groq console and sign in or create an account. <button className="btn tiny" onClick={() => open(KEYS_URL)}>Open Groq console</button></li>
      <li>Press <b>Create API Key</b>, give it any name, then copy it. Groq shows it only once.</li>
      <li>Paste it here:</li>
    </ol>
    <form className="flex gap-8" onSubmit={(e) => { e.preventDefault(); if (key.trim() && !busy) void save() }}>
      <input className="input mono grow" type="password" autoComplete="off" aria-label="Groq API key" placeholder="gsk_…" value={key} onChange={(e) => setKey(e.target.value)} />
      <button className="btn primary" disabled={busy || !key.trim()}>{busy ? 'Checking…' : 'Save and check'}</button>
    </form>
    <p className="hint" role="status">
      {check?.ok ? <span className="badge ok">Groq accepted your key</span>
        : check?.rejected ? <span className="error-text">Groq refused this key. Create a new one and paste it again.</span>
        : check ? `Key saved, but Groq could not be reached to check it (${check.detail}).`
        : 'Stored in your computer\'s keychain. Your briefs are sent to Groq for planning; you can turn this off in Settings → Run policy.'}
    </p>
    {ready && !check?.ok ? <p className="hint">You can continue.</p> : null}
  </>
}

function BuilderStep() {
  const tools = useStore((s) => s.snapshot)!.providers.filter((p) => p.kind === 'cli' && p.available)
  const [checking, setChecking] = useState(false)
  const recheck = async () => {
    setChecking(true)
    await guard(() => window.ventriee.testEngine('cli-opencode', '', ''))
    setChecking(false)
  }
  return <>
    <p className="dim text-sm lh-relaxed">These write the code. OpenCode has free models, so it is the easiest start.</p>
    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">On this computer</div>
        <div className="kv-row-sub">{tools.length ? tools.map((t) => <span key={t.engine} className="tool-chip on">✓ {t.label}</span>) : 'No coding tool found yet.'}</div>
      </div>
      <button className="btn tiny" disabled={checking} onClick={() => void recheck()}>{checking ? 'Checking…' : 'Check again'}</button>
    </div>
    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">Install OpenCode (free)</div>
        <div className="kv-row-sub">Run <span className="mono">{INSTALL}</span> in a terminal, then press Check again.</div>
      </div>
      <button className="btn tiny" onClick={() => void navigator.clipboard.writeText(INSTALL).catch(() => {})}>Copy command</button>
    </div>
    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">Or use something else</div>
        <div className="kv-row-sub">Claude Code, Codex, Gemini and Ollama work too. API keys for other free models go in Settings → Engines.</div>
      </div>
      <button className="btn tiny" onClick={() => open(`${homepage}#engines`)}>Read the guide</button>
    </div>
    <div className="section-label space-above">Your coding tools</div>
    <Toolchains />
  </>
}

import { onStaff } from '../../../shared/types'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { guard, useStore } from '../store'
import { Modal, Switch } from '../shell'
import { ENGINE_LABELS, type Agent, type AppSettings, type EngineKind, type Difficulty, type ModelProfile } from '../../../shared/types'
import { ACCENT_NAMES, ACCENT_PRESETS, normaliseScale, UI_SCALES } from '../../../shared/accent'
import { BACKGROUND_PRESETS, normaliseBackground } from '../../../shared/background'
import { effectiveProfile, MIN_OUTCOME_SAMPLES, routeModels, type RouteChoice } from '../../../shared/routing'
import type { RemoteStatus } from '../../../shared/ipc'
import { HOSTS, type HostAccount, type HostId } from '../../../shared/hosting'
// CLI adapters spawn a process per request; mirrors isCliEngine in main.
const isCliEngine = (engine: EngineKind) => engine.startsWith('cli-')
import { IconClose, IconCheck, IconCpu, IconDatabase, IconExternal, IconGithub, IconKey, IconPalette, IconPlug, IconPlus, IconRefresh, IconSliders, IconTrash, IconUsers } from '../icons'
import type { McpInspectResult } from '../../../shared/types'
import { AgentAvatar } from '../components/AgentAvatar'
import { reloadFaces } from '../office/faces'
import { ModelPicker, resolveModel } from '../components/ModelPicker'
import { TerminalView } from '../components/Terminal'
import { Toolchains } from '../components/Toolchains'
import { CloudSyncSection } from '../components/CloudSync'
import { installUpdate, useUpdateState } from '../components/UpdateNotice'
import { AccountButton } from '../auth'
import type { CredentialInfo } from '../../../shared/ipc'

type Tab = 'subscriptions' | 'engines' | 'workers' | 'run' | 'tools' | 'data' | 'connectors' | 'hosting' | 'appearance' | 'github' | 'account'

// Must match claudeAccountDir(2) in the main process. shortcut: assumes PowerShell on Windows; a cmd-only machine needs `set` syntax.
const CLAUDE_SECOND_LOGIN = navigator.userAgent.includes('Windows')
  ? '$env:CLAUDE_CONFIG_DIR="$HOME\\.claude-account-2"; claude'
  : 'CLAUDE_CONFIG_DIR="$HOME/.claude-account-2" claude'
/** Subscriptions reach the studio through each vendor's own CLI login; the studio never sees the password. */
const SUBSCRIPTIONS: Array<{ engine: EngineKind; name: string; plan: string; install: string; login: string; hint: string }> = [
  { engine: 'cli-claude', name: 'Claude', plan: 'Claude Pro / Max', install: 'npm install -g @anthropic-ai/claude-code', login: 'claude', hint: 'Claude Code opens (if it asks to trust the folder, choose Yes). Type /login, choose your Claude subscription and finish in the browser, then type /exit.' },
  { engine: 'cli-codex', name: 'ChatGPT', plan: 'ChatGPT Plus / Pro (Codex CLI)', install: 'npm install -g @openai/codex', login: 'codex login', hint: 'Choose "Sign in with ChatGPT" and finish in the browser.' },
  { engine: 'cli-gemini', name: 'Gemini', plan: 'Google account (Gemini CLI)', install: 'npm install -g @google/gemini-cli', login: 'gemini', hint: 'Choose "Login with Google" and finish in the browser, then type /quit.' },
  { engine: 'cli-opencode', name: 'OpenCode', plan: 'Any provider OpenCode supports', install: 'npm install -g opencode-ai', login: 'opencode auth login', hint: 'Pick a provider and follow its sign-in.' }
]

const ENGINE_ORDER = Object.keys(ENGINE_LABELS) as EngineKind[]

const TABS: Array<[Tab, string, ReactNode]> = [
  ['account', 'Account', <IconUsers key="i" />],
  ['subscriptions', 'Subscriptions', <IconKey key="i" />],
  ['engines', 'Engines', <IconCpu key="i" />],
  ['workers', 'Workers', <IconUsers key="i" />],
  ['run', 'Run policy', <IconSliders key="i" />],
  ['tools', 'MCP tools', <IconPlug key="i" />],
  ['data', 'Data', <IconDatabase key="i" />],
  ['connectors', 'Connectors', <IconPlug key="i" />],
  ['hosting', 'Hosting', <IconExternal key="i" />],
  ['github', 'GitHub', <IconGithub key="i" />],
  ['appearance', 'Appearance', <IconPalette key="i" />]
]

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('subscriptions')
  return (
    <Modal
      title="Settings"
      subtitle="Engines, workers and run policy. Keys are stored in the OS keychain."
      onClose={onClose}
      nav={
        <div className="modal-nav" role="tablist" aria-orientation="vertical" aria-label="Settings sections">
          {TABS.map(([id, label, icon]) => (
            <button key={id} className={`modal-nav-item${tab === id ? ' on' : ''}`} onClick={() => setTab(id)} role="tab" aria-selected={tab === id}>
              {icon}{label}
            </button>
          ))}
        </div>
      }
    >
      {tab === 'account' ? <AccountSection /> : null}
      {tab === 'subscriptions' ? <Subscriptions /> : null}
      {tab === 'engines' ? <Engines /> : null}
      {tab === 'workers' ? <Workers /> : null}
      {tab === 'run' ? <RunPolicy /> : null}
      {tab === 'tools' ? <McpTools /> : null}
      {tab === 'data' ? <DataTab /> : null}
      {tab === 'connectors' ? <ConnectorsTab /> : null}
      {tab === 'hosting' ? <HostingTab /> : null}
      {tab === 'github' ? <GithubTab /> : null}
      {tab === 'appearance' ? <AppearanceTab /> : null}
    </Modal>
  )
}

function PaneHead({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="pane-head"><h3>{title}</h3>{children ? <p>{children}</p> : null}</header>
}

function AccountSection() {
  const [email, setEmail] = useState('')
  useEffect(() => { void window.ventriee.authStatus().then((s) => setEmail(s?.email ?? '')).catch(() => {}) }, [])
  return <>
    <PaneHead title="Account">Your Ventriee sign-in. Project files stay on this device; Supabase manages sign-in.</PaneHead>
    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">{email || 'Signed in'}</div>
        <div className="kv-row-sub">This studio is connected to your Ventriee account. Sign out to leave the studio on this device.</div>
      </div>
      <AccountButton />
    </div>
  </>
}

function McpTools() {
  const servers = useStore((s) => s.snapshot)!.settings.mcpServers ?? []
  const [name, setName] = useState('')
  const [command, setCommand] = useState('')
  const [args, setArgs] = useState('')
  const save = (next: typeof servers, done?: string) => guard(() => window.ventriee.saveSettings({ mcpServers: next }), done)
  const nameOk = /^[A-Za-z0-9_-]{1,40}$/.test(name) && !servers.some((s) => s.name === name)
  const [checks, setChecks] = useState<Record<string, McpInspectResult | 'testing'>>({})
  const test = async (server: string) => {
    setChecks((c) => ({ ...c, [server]: 'testing' }))
    const result = await window.ventriee.mcpInspect(server).catch((e: Error) => ({ ok: false, serverName: server, serverVersion: '', tools: [], ms: 0, error: e.message }) as McpInspectResult)
    setChecks((c) => ({ ...c, [server]: result }))
  }
  return <>
    <PaneHead title="MCP tools">
      MCP servers give workers extra tools (a browser, a database, GitHub…). Enabled servers are passed to <b>Claude Code</b> workers on every run.
      Codex and Gemini CLI read MCP servers from their own config files (<code>~/.codex/config.toml</code>, <code>~/.gemini/settings.json</code>), so add them there for those engines.
      A server runs as a program on this computer with your permissions: add only ones you trust.
      {(useStore.getState().snapshot?.mcpPlaintext ?? false) ? <div className="form-error" role="alert">Secure storage is unavailable on this system, so MCP environment variables and headers are saved in plain text.</div> : null}
    </PaneHead>
    {!servers.length ? <p className="settings-empty">No MCP servers yet. Add one below.</p> : <div className="settings-list">{servers.map((s, i) => {
      const check = checks[s.name]
      return <div key={s.name}>
        <div className="provider-line">
          <span className="prov-name">{s.name}</span>
          <span className="prov-detail mono" title={s.url ?? `${s.command} ${s.args.join(' ')}`}>{s.url ? `${s.transport ?? 'http'} ${s.url}` : `${s.command} ${s.args.join(' ')}`}{s.env && Object.keys(s.env).length ? ` · env: ${Object.keys(s.env).join(', ')}` : ''}</span>
          <button className="btn tiny" onClick={() => void test(s.name)} disabled={check === 'testing'} title="Start the server, list its tools, then stop it">{check === 'testing' ? 'Testing…' : 'Test'}</button>
          <Switch on={s.enabled} onClick={() => void save(servers.map((x, j) => (j === i ? { ...x, enabled: !x.enabled } : x)))} label={`Enable ${s.name}`} />
          <button className="btn tiny" onClick={() => void save(servers.filter((_, j) => j !== i), `Removed ${s.name}`)} aria-label={`Remove ${s.name}`}><IconTrash /></button>
        </div>
        {check && check !== 'testing' ? <div className={`mcp-inspect${check.ok ? '' : ' bad'}`} role="status">
          {check.ok
            ? <><b>Connected</b> to {check.serverName}{check.serverVersion ? ` ${check.serverVersion}` : ''} in {check.ms} ms · {check.tools.length} tool{check.tools.length === 1 ? '' : 's'}
              {check.resources?.length ? ` · ${check.resources.length} resource${check.resources.length === 1 ? '' : 's'}` : ''}
              {check.prompts?.length ? ` · ${check.prompts.length} prompt${check.prompts.length === 1 ? '' : 's'}` : ''}
              {check.tools.length || check.resources?.length || check.prompts?.length ? <ul>
                {check.tools.map((t) => <li key={`t-${t.name}`}><code>{t.name}</code><span>{t.description.split('\n')[0]}</span></li>)}
                {check.resources?.map((r) => <li key={`r-${r.uri}`}><code>{r.name}</code><span>Resource · {r.uri}</span></li>)}
                {check.prompts?.map((p) => <li key={`p-${p.name}`}><code>{p.name}</code><span>Prompt · {p.description.split('\n')[0]}</span></li>)}
              </ul> : null}</>
            : <><b>Could not connect.</b> {check.error}</>}
        </div> : null}
      </div>
    })}</div>}
    <form className="mcp-add" onSubmit={(e) => { e.preventDefault(); if (!nameOk || !command.trim()) return
      void save([...servers, { name, command: command.trim(), args: args.trim() ? args.trim().split(/\s+/) : [], enabled: true }], `Added ${name}`).then(() => { setName(''); setCommand(''); setArgs('') }) }}>
      <input className="input" aria-label="Server name" placeholder="name, e.g. filesystem" value={name} onChange={(e) => setName(e.target.value)} />
      <input className="input mono" aria-label="Command" placeholder="command, e.g. npx" value={command} onChange={(e) => setCommand(e.target.value)} />
      <input className="input mono" aria-label="Arguments" placeholder="arguments, e.g. -y @modelcontextprotocol/server-filesystem ." value={args} onChange={(e) => setArgs(e.target.value)} />
      <button className="btn primary" disabled={!nameOk || !command.trim()}>Add server</button>
    </form>
    {name && !nameOk ? <p className="hint">Use letters, numbers, - or _ (up to 40), and a name not already used.</p> : null}
  </>
}

function Subscriptions() {
  const snapshot = useStore((s) => s.snapshot)!
  const project = snapshot.projects.find((p) => p.id === snapshot.activeProjectId) ?? null
  const [running, setRunning] = useState<{ engine: EngineKind; action: 'install' | 'login' | 'login2' } | null>(null)
  const [checking, setChecking] = useState<EngineKind | null>(null)
  const [checked, setChecked] = useState<Record<string, { ok: boolean; detail: string }>>({})
  const sub = running ? SUBSCRIPTIONS.find((s) => s.engine === running.engine)! : null
  return <>
    <PaneHead title="Subscriptions">
      Use a subscription you already pay for. Each one signs in through the vendor's own command-line tool, in a terminal below; Ventriee never sees your password.
      After signing in, <b>Check</b> sends one tiny request to prove it works, and <b>Use everywhere</b> makes it the default for the planner and new workers.
    </PaneHead>
    <div className="sub-grid">
    {SUBSCRIPTIONS.map((s) => {
      const provider = snapshot.providers.find((p) => p.engine === s.engine)
      const result = checked[s.engine]
      const isDefault = snapshot.settings.plannerEngine === s.engine && snapshot.settings.orchestratorEngine === s.engine
      return <article key={s.engine} className={`sub-card${isDefault ? ' is-default' : ''}${provider?.available ? '' : ' is-missing'}`}>
        <div className="sub-card-head">
          <span className="sub-mark" aria-hidden>{s.name.slice(0, 1)}</span>
          <span className="sub-name"><b>{s.name}</b><small>{s.plan}</small></span>
          {isDefault ? <span className="badge accent">Default</span> : <span className={`badge ${provider?.available ? 'ok' : 'warn'}`}>{provider?.available ? 'Installed' : 'Not installed'}</span>}
        </div>
        <p className={`sub-status${result ? (result.ok ? ' ok-text' : ' err-text') : ''}`} title={result?.detail}>
          {result ? <>{result.ok ? <IconCheck width={13} height={13} aria-hidden /> : <IconClose width={13} height={13} aria-hidden />} {result.ok ? 'Signed in and answering' : result.detail}</>
            : isDefault ? 'Default for the planner and new workers'
            : provider?.available ? 'Sign in, then check it answers' : `Installs with ${s.install.split(' ').slice(-1)[0]}`}
        </p>
        <div className="sub-actions">
          {!provider?.available ? <button className="btn tiny primary" disabled={!project} onClick={() => setRunning({ engine: s.engine, action: 'install' })}>Install</button> : null}
          <button className="btn tiny" disabled={!project || !provider?.available} onClick={() => setRunning({ engine: s.engine, action: 'login' })}>Sign in</button>
          {s.engine === 'cli-claude' ? <button className="btn tiny" disabled={!project || !provider?.available} title="A second Claude subscription. When one account hits its limit, work moves to the other." onClick={() => setRunning({ engine: s.engine, action: 'login2' })}>Sign in 2nd account</button> : null}
          <button className="btn tiny" disabled={!provider?.available || checking === s.engine} onClick={async () => {
            setChecking(s.engine)
            const r = await guard(() => window.ventriee.testEngine(s.engine, '', ''))
            setChecking(null)
            if (r) setChecked((c) => ({ ...c, [s.engine]: r }))
          }}>{checking === s.engine ? 'Checking…' : 'Check'}</button>
          <button className="btn tiny ghost" disabled={!provider?.available || isDefault} onClick={() => void guard(() => window.ventriee.saveSettings({ plannerEngine: s.engine, plannerModel: '', plannerEndpoint: '', orchestratorEngine: s.engine, orchestratorModel: '' }), `${s.name} is now the default`)}>Use everywhere</button>
        </div>
      </article>
    })}
    </div>
    {!project ? <p className="hint">Open a project first: the sign-in terminal starts in its folder.</p> : null}
    {running && sub && project ? <div className="subscription-terminal">
      <p className="hint"><b>{running.action === 'install' ? `Installing ${sub.name} (needs Node.js)` : `Signing in to ${sub.name}`}.</b> {running.action === 'install' ? 'When it finishes, close this and press Sign in.' : sub.hint}
        {' '}<button className="ghost-link" onClick={() => setRunning(null)}>Close terminal</button></p>
      <TerminalView key={`${running.engine}-${running.action}`} projectId={project.id} slot={`connect-${running.engine}-${running.action}`} label={running.action === 'install' ? `Install ${sub.name}` : `${sub.name} sign-in`} command={running.action === 'install' ? sub.install : running.action === 'login2' ? CLAUDE_SECOND_LOGIN : sub.login} closeOnUnmount />
    </div> : null}
  </>
}

export function HostingTab() {
  const snapshot = useStore((s) => s.snapshot)!
  const project = snapshot.projects.find((p) => p.id === snapshot.activeProjectId) ?? null
  const [hosts, setHosts] = useState<HostAccount[] | null>(null)
  const [checking, setChecking] = useState(false)
  const [login, setLogin] = useState<HostId | null>(null)

  const check = async () => {
    setChecking(true)
    const h = await guard(() => window.ventriee.hostStatus(true))
    if (h) setHosts(h)
    setChecking(false)
  }
  useEffect(() => { void check() }, [])

  const sub = login ? HOSTS.find((h) => h.id === login)! : null
  return <>
    <PaneHead title="Hosting">
      Your prototypes live in your own accounts. Each one signs in through the vendor's own tool in a terminal below; Ventriee never sees your password or token.
    </PaneHead>
    <div className="sub-grid">
    {HOSTS.map((h) => {
      const st = hosts?.find((x) => x.id === h.id)
      const state = !st ? { label: 'Checking…', cls: '' } : st.connected ? { label: 'Connected', cls: 'ok' } : { label: 'Not connected', cls: 'warn' }
      return <article key={h.id} className="sub-card">
        <div className="sub-card-head">
          <span className="sub-mark" aria-hidden>{h.name.slice(0, 1)}</span>
          <span className="sub-name"><b>{h.name}</b><small>{h.use}</small></span>
          <span className={`badge ${state.cls}`}>{state.label}</span>
        </div>
        <div className="sub-actions">
          <button className="btn tiny" disabled={!project || login !== null} onClick={() => setLogin(h.id)}>Sign in</button>
        </div>
      </article>
    })}
    </div>
    <div className="sub-actions">
      <button className="btn tiny" onClick={() => void check()} disabled={checking}>{checking ? 'Checking…' : 'Check again'}</button>
    </div>
    {!project ? <p className="hint">Open a project first: the sign-in terminal starts in its folder.</p> : null}
    {login && sub && project ? <div className="subscription-terminal">
      <p className="hint"><b>Signing in to {sub.name}.</b> {sub.hint}{' '}<button className="ghost-link" onClick={() => setLogin(null)}>Close terminal</button></p>
      <TerminalView key={`hosting-${login}`} projectId={project.id} slot={`hosting-${login}`} label={`${sub.name} sign-in`} command={sub.login} closeOnUnmount onExit={() => void check()} />
    </div> : null}
  </>
}

function Engines() {
  const snapshot = useStore((s) => s.snapshot)!
  const [creds, setCreds] = useState<CredentialInfo[]>([])
  const [draftKeys, setDraftKeys] = useState<Record<string, string>>({})
  const [testing, setTesting] = useState<string | null>(null)
  const [results, setResults] = useState<Record<string, { ok: boolean; detail: string }>>({})

  useEffect(() => {
    void window.ventriee.credentials().then(setCreds)
  }, [snapshot.providers])

  const configured = useMemo(
    () => new Map(creds.map((c) => [c.engine, c.configured])),
    [creds]
  )

  return (
    <>
      <PaneHead title="Engines">
        CLI adapters run real local processes. API adapters call the provider directly. Nothing here is
        faked: unavailable engines stay marked unavailable until they actually respond.
      </PaneHead>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">First-run setup guide</div>
          <div className="kv-row-sub">Reopen the step-by-step guide for the Groq key, the coding tool and hosting.</div>
        </div>
        <button className="btn tiny" onClick={() => {
          void guard(() => window.ventriee.saveSettings({ onboardingSeen: false }))
          window.dispatchEvent(new Event('ventriee:show-setup-guide'))
        }}>Open setup guide</button>
      </div>
      <div className="settings-list">
      {ENGINE_ORDER.map((engine) => {
        const provider = snapshot.providers.find((p) => p.engine === engine)
        const isCli = provider?.kind === 'cli'
        const status = results[engine]
        const keyed = !['api-ollama', 'api-lmstudio', 'api-vllm', 'api-custom'].includes(engine)
        return (
          <div key={engine} className="provider-line">
            <span className="prov-name">{ENGINE_LABELS[engine]}</span>
            <span className={`badge ${provider?.available ? 'ok' : 'err'}`}>
              {isCli ? (provider?.available ? 'on PATH' : 'missing') : configured.get(engine) || !keyed ? 'ready' : 'no key'}
            </span>
            <span className="prov-detail" title={status?.detail ?? provider?.detail}>
              {status ? <>{status.ok ? <IconCheck width={12} height={12} aria-hidden /> : <IconClose width={12} height={12} aria-hidden />} {status.detail}</> : provider?.detail}
            </span>
            {!isCli && keyed ? (
              <input
                className="input mono key-input"
                type="password"
                placeholder="API key"
                value={draftKeys[engine] ?? ''}
                onChange={(e) => setDraftKeys((d) => ({ ...d, [engine]: e.target.value }))}
              />
            ) : null}
            {!isCli && keyed && draftKeys[engine] ? (
              <button
                className="btn tiny primary"
                onClick={async () => {
                  await guard(() => window.ventriee.saveCredential(engine, draftKeys[engine] ?? ''), 'Key stored in OS keychain')
                  setDraftKeys((d) => ({ ...d, [engine]: '' }))
                }}
              >
                Save
              </button>
            ) : null}
            {!isCli && keyed && configured.get(engine) && !draftKeys[engine] ? (
              <button
                className="btn tiny"
                onClick={async () => {
                  await guard(() => window.ventriee.clearCredential(engine), 'Key removed')
                }}
              >
                Clear
              </button>
            ) : null}
            <button
              className="btn tiny"
              disabled={testing === engine}
              onClick={async () => {
                setTesting(engine)
                const result = await guard(() =>
                  window.ventriee.testEngine(engine, '', '')
                )
                setTesting(null)
                if (result) setResults((r) => ({ ...r, [engine]: result }))
              }}
            >
              {testing === engine ? 'Testing…' : 'Test'}
            </button>
          </div>
        )
      })}
      </div>
      <div className="flex gap-8 space-above">
        <button className="btn" onClick={async () => { const path = await guard(() => window.ventriee.providerExport()); if (path) useStore.getState().notify(`Saved ${path}`) }}>Export providers</button>
        <button className="btn" onClick={async () => { const r = await guard(() => window.ventriee.providerImport()); if (r) useStore.getState().notify(`Imported ${r.added.length} provider${r.added.length === 1 ? '' : 's'}: enter their API keys above`, 'info') }}>Import providers…</button>
      </div>
      <div className="hint space-above">
        Env vars are also honoured (OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY,
        DEEPSEEK_API_KEY, MISTRAL_API_KEY). A key set here overrides the environment.
      </div>
    </>
  )
}

/** A private Git repo of agents and skills (a plugin) that the app keeps installed; only people with access to the repo get it. */
function TeamPack() {
  const saved = useStore((s) => s.snapshot!.settings.companyPack)
  const [url, setUrl] = useState(saved)
  const [busy, setBusy] = useState(false)
  return <form className="team-pack" onSubmit={(e) => {
    e.preventDefault(); setBusy(true)
    void guard(() => window.ventriee.saveSettings({ companyPack: url.trim() }), url.trim() ? 'Team pack installed' : 'Team pack address cleared').finally(() => { setBusy(false); reloadFaces() })
  }}>
    <label className="field-label" htmlFor="team-pack">Team pack (private Git address)</label>
    <div className="flex gap-8">
      <input id="team-pack" className="input" placeholder="https://github.com/your-org/your-pack" value={url} onChange={(e) => setUrl(e.target.value)} disabled={busy} />
      <button className="btn primary" disabled={busy || url.trim() === saved}>{busy ? 'Installing…' : 'Save'}</button>
    </div>
    <p className="hint">Your team's agents and skills. It updates itself each time the app starts. You need read access to the repository.</p>
  </form>
}

function Workers() {
  const snapshot = useStore((s) => s.snapshot)!
  const [selected, setSelected] = useState<string | null>(snapshot.agents[0]?.id ?? null)
  const agent = snapshot.agents.find((a) => a.id === selected) ?? null
  const [creaing, setCreating] = useState(false)

  return (<>
    <PaneHead title="Workers">Who is on the team, which model each one runs, and how much it may do on its own.</PaneHead>
    <TeamPack />
    <div className="agents-editor">
      <div className="agents-list">
        {snapshot.agents.filter(onStaff).map((a) => (
          <button key={a.id} className={`agent-pick${a.id === selected ? ' on' : ''}`} onClick={() => setSelected(a.id)}>
            <AgentAvatar agent={a} />
            <span className="agent-pick-name">{a.name}</span>
            <span className="badge agent-pick-role">{a.role.slice(0, 4)}</span>
          </button>
        ))}
        <button
          className="agent-pick agent-pick-new"
          onClick={() => {
            setCreating(true)
            setSelected(null)
          }}
        >
          <IconPlus width={12} height={12} /> New worker
        </button>
      </div>
      <div className="agents-form">
        {creaing ? (
          <NewWorker
            engineDefault={snapshot.settings.orchestratorEngine}
            onDone={(id) => {
              setCreating(false)
              setSelected(id)
            }}
          />
        ) : agent ? (
          <AgentForm agent={agent} key={agent.id} />
        ) : (
          <p className="faint text-sm">Select a worker.</p>
        )}
      </div>
    </div>
  </>)
}

function AgentForm({ agent }: { agent: Agent }) {
  const snapshot = useStore((s) => s.snapshot)!
  const [draft, setDraft] = useState(agent)
  useEffect(() => setDraft(agent), [agent])

  const save = async () => {
    await guard(
      () =>
        window.ventriee.updateAgent(agent.id, {
          name: draft.name,
          title: draft.title,
          role: draft.role,
          engine: draft.engine,
          model: draft.model,
          endpoint: draft.endpoint,
          instructions: draft.instructions,
          autonomy: draft.autonomy,
          reasoning: draft.reasoning,
          skills: draft.skills,
          mcpServers: draft.mcpServers,
          budgetUsd: draft.budgetUsd,
          enabled: draft.enabled
        }),
      'Worker saved'
    )
  }

  return (
    <>
      <div className="row">
        <div className="field">
          <label className="field-label">Name</label>
          <input aria-label="Name" className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </div>
        <div className="field">
          <label className="field-label">Title</label>
          <input aria-label="Title" className="input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        </div>
      </div>
      <div className="row">
        <div className="field">
          <label className="field-label">Role</label>
          <select aria-label="Role" className="select" value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })}>
            {['orchestrator', 'researcher', 'architect', 'designer', 'frontend', 'integration', 'backend', 'database', 'security', 'reviewer', 'fixer', 'qa', 'seo', 'aeo', 'deployment', 'monitoring'].map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field-label">Engine</label>
          <select aria-label="Engine"
            className="select"
            value={draft.engine}
            onChange={(e) => setDraft({ ...draft, engine: e.target.value as EngineKind })}
          >
            {ENGINE_ORDER.map((e) => (
              <option key={e} value={e}>{ENGINE_LABELS[e]}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="row">
        <div className="field">
          <label className="field-label">Model</label>
          <div className="flex gap-8">
            <ModelPicker
              value={draft.model ? { engine: draft.engine, model: draft.model, endpoint: draft.endpoint, providerId: null } : null}
              onPick={(option) => {
                const pick = resolveModel(option, snapshot.providerConfigs)
                setDraft({ ...draft, engine: pick.engine, model: pick.model, endpoint: pick.endpoint })
              }}
              onAddProvider={() => useStore.getState().notify('Add a provider under Subscriptions, then reopen this worker.', 'info')}
            />
            {draft.model ? (
              <button className="ghost-link" onClick={() => setDraft({ ...draft, model: '' })}>clear</button>
            ) : null}
          </div>
          <div className="hint">Picked from providers that actually answered. Clear it to use the engine default.</div>
        </div>
        <div className="field">
          <label className="field-label">Autonomy</label>
          <select aria-label="Autonomy" className="select" value={draft.autonomy} onChange={(e) => setDraft({ ...draft, autonomy: e.target.value as Agent['autonomy'] })}>
            <option value="ask">Ask before acting</option>
            <option value="scoped">Scoped (recommended)</option>
            <option value="autonomous">Autonomous in workspace</option>
          </select>
        </div>
        <div className="field">
          <label className="field-label">Reasoning effort</label>
          <select aria-label="Reasoning effort"
            className="select"
            value={draft.reasoning}
            onChange={(e) => setDraft({ ...draft, reasoning: e.target.value as Agent['reasoning'] })}
          >
            <option value="auto">Model default</option>
            <option value="none">Off (answer straight away)</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
          <div className="hint">Only sent when you pick a level. A provider that does not know the setting may reject the run.</div>
        </div>
      </div>
      <div className="field">
        <label className="field-label">Endpoint / CLI arguments</label>
        <input aria-label="Endpoint / CLI arguments"
          className="input mono"
          value={draft.endpoint}
          placeholder="Leave empty for the provider default"
          onChange={(e) => setDraft({ ...draft, endpoint: e.target.value })}
        />
        <div className="hint">For a custom CLI, use {'{prompt}'} where the prompt belongs, e.g. <span className="mono">my-agent --yes {'{prompt}'}</span></div>
      </div>
      <div className="field">
        <label className="field-label">Role instructions</label>
        <textarea aria-label="Role instructions"
          className="textarea mono textarea-tall"
          value={draft.instructions}
          onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
        />
      </div>
      <div className="field">
        <label className="field-label">Skills</label>
        <div className="flex gap-8 flex-wrap">
          {snapshot.skills.filter((s) => s.enabled).map((skill) => {
            const on = draft.skills.includes(skill.id)
            return (
              <button
                key={skill.id}
                className={`btn tiny ${on ? 'primary' : ''}`}
                onClick={() =>
                  setDraft({
                    ...draft,
                    skills: on ? draft.skills.filter((id) => id !== skill.id) : [...draft.skills, skill.id]
                  })
                }
              >
                {skill.name}
              </button>
            )
          })}
        </div>
        <div className="hint">
          {draft.skills.length
            ? 'This worker is offered exactly these skills, and told to read each SKILL.md before relying on it.'
            : 'No skills picked, so this worker uses the defaults for its role.'}
        </div>
      </div>
      <div className="field">
        <label className="field-label">MCP servers</label>
        <div className="flex gap-8 flex-wrap">
          {(snapshot.settings.mcpServers ?? []).filter((s) => s.enabled).map((server) => {
            const on = (draft.mcpServers ?? []).includes(server.name)
            return (
              <button
                key={server.name}
                className={`btn tiny ${on ? 'primary' : ''}`}
                onClick={() =>
                  setDraft({
                    ...draft,
                    mcpServers: on
                      ? (draft.mcpServers ?? []).filter((n) => n !== server.name)
                      : [...(draft.mcpServers ?? []), server.name]
                  })
                }
              >
                {server.name}
              </button>
            )
          })}
          {!(snapshot.settings.mcpServers ?? []).filter((s) => s.enabled).length ? <span className="faint text-xs">No MCP servers enabled — add them under MCP tools.</span> : null}
        </div>
        <div className="hint">
          {(draft.mcpServers ?? []).length
            ? 'This worker only receives these MCP servers.'
            : 'No restriction — this worker receives all enabled MCP servers.'}
        </div>
      </div>
      <div className="row items-end">
        <div className="field field-narrow">
          <label className="field-label">Budget (USD)</label>
          <input aria-label="Budget (USD)"
            className="input"
            type="number"
            min={0}
            step={1}
            value={draft.budgetUsd}
            onChange={(e) => setDraft({ ...draft, budgetUsd: Number(e.target.value) })}
          />
        </div>
        <div className="field flex-none">
          <label className="field-label">Enabled</label>
          <Switch on={draft.enabled} onClick={() => setDraft({ ...draft, enabled: !draft.enabled })} label="Worker enabled" />
        </div>
        <div className="grow" />
      </div>
      <div className="flex gap-8 flex-wrap">
        <button className="btn primary" onClick={save}><IconCheck /> Save worker</button>
        <button className="btn" onClick={() => void guard(() => window.ventriee.duplicateAgent(agent.id), 'Worker duplicated')}>
          Duplicate
        </button>
        <button
          className="btn danger"
          onClick={async () => {
            if (!window.confirm(`Remove ${agent.name}? Their memory files are archived.`)) return
            await guard(() => window.ventriee.deleteAgent(agent.id), 'Worker removed')
          }}
        >
          <IconTrash /> Remove
        </button>
        <span className="faint text-xs ml-auto">
          {snapshot.settings.requireDeployApproval ? 'Deploys require your approval' : 'Deploys run without approval'}
        </span>
      </div>
    </>
  )
}

function NewWorker({ engineDefault, onDone }: { engineDefault: EngineKind; onDone: (id: string) => void }) {
  const snapshot = useStore((s) => s.snapshot)!
  const [form, setForm] = useState({
    name: '',
    title: '',
    role: 'frontend',
    engine: engineDefault,
    model: '',
    instructions: '',
    autonomy: 'scoped' as Agent['autonomy'],
    color: '#9aa4b2',
    budgetUsd: 5
  })

  return (
    <>
      <div className="row">
        <div className="field">
          <label className="field-label">Name</label>
          <input aria-label="Name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
        </div>
        <div className="field">
          <label className="field-label">Title</label>
          <input aria-label="Title" className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </div>
      </div>
      <div className="row">
        <div className="field">
          <label className="field-label">Role</label>
          <select aria-label="Role" className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            {['researcher', 'architect', 'designer', 'frontend', 'integration', 'backend', 'database', 'security', 'reviewer', 'fixer', 'qa', 'seo', 'aeo', 'deployment', 'monitoring', 'orchestrator'].map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field-label">Engine</label>
          <select aria-label="Engine" className="select" value={form.engine} onChange={(e) => setForm({ ...form, engine: e.target.value as EngineKind })}>
            {ENGINE_ORDER.map((e) => (
              <option key={e} value={e}>{ENGINE_LABELS[e]}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label className="field-label">Model</label>
        <input aria-label="Model" className="input mono" value={form.model} placeholder="engine default" onChange={(e) => setForm({ ...form, model: e.target.value })} />
      </div>
      <div className="field">
        <label className="field-label">Instructions</label>
        <textarea aria-label="Instructions" className="textarea mono" value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
      </div>
      <button
        className="btn primary"
        disabled={!form.name.trim() || !snapshot.activeProjectId}
        onClick={async () => {
          const created = await guard(
            () =>
              window.ventriee.createAgent({
                projectId: snapshot.activeProjectId!,
                name: form.name.trim(),
                title: form.title.trim() || form.role,
                role: form.role,
                engine: form.engine,
                model: form.model,
                endpoint: '',
                instructions: form.instructions || `You are a ${form.role} at Ventriee.`,
                autonomy: form.autonomy,
                reasoning: 'auto',
                color: form.color,
                budgetUsd: form.budgetUsd
              }),
            'Worker hired'
          )
          if (created) onDone(created.id)
        }}
      >
        <IconPlus /> Hire worker
      </button>
    </>
  )
}

/** Inbound remote control ("Jarvis"): register/heartbeat status, the on/off toggle, and recent commands. */
function RemoteControlSection() {
  const [status, setStatus] = useState<RemoteStatus | null>(null)
  const load = () => window.ventriee.remoteStatus().then(setStatus).catch(() => {})
  useEffect(() => { void load(); const t = setInterval(load, 5000); return () => clearInterval(t) }, [])
  const device = status?.device
  return <>
    <div className="section-label space-above">Remote control (Jarvis)</div>
    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">Let your phone or the web drive this device</div>
        <div className="kv-row-sub">
          {device
            ? <>Registered as <strong>{device.name}</strong> ({device.platform}). Commands arrive through your Ventriee account — no open ports. Off by default; only you (or people you grant) can send commands.</>
            : <>Sign in to register this device. Then turn this on to let an authorized phone or web client ask for project status, start or stop a run, or open a preview.</>}
        </div>
      </div>
      <Switch on={Boolean(status?.enabled)} disabled={!device}
        onClick={() => device && void guard(() => window.ventriee.remoteSetEnabled(!status?.enabled), status?.enabled ? 'Remote control off' : 'Remote control on').then(() => load())}
        label="Remote control" />
    </div>
    {device && status?.commands.length ? <div className="kv-row"><div className="kv-row-main">
      <div className="kv-row-sub">Recent commands</div>
      <ul className="plain-list" aria-label="Recent remote commands">
        {status.commands.slice(0, 8).map((c) => <li key={c.id} className="kv-row-sub">
          <code>{c.type}</code> — {c.status}{c.requires_confirmation ? ' (confirmed)' : ''}{c.error ? `: ${c.error}` : ''}
        </li>)}
      </ul>
    </div></div> : null}
  </>
}

/** Editor settings sync through the owner's account, and the opt-in local error log behind "Report a problem". */
function SyncAndReports() {
  const settings = useStore((s) => s.snapshot?.settings)
  const [missing, setMissing] = useState<string[]>([])
  const [log, setLog] = useState<string | null>(null)
  if (!settings) return null
  return <>
    <div className="section-label space-above">Settings sync</div>
    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">Editor theme, Vim mode, shortcuts and extensions</div>
        <div className="kv-row-sub">Stored on your Ventriee account so another computer can download them. API keys, endpoints and MCP settings are never synced.</div>
      </div>
      <button className="btn tiny" onClick={() => void guard(() => window.ventriee.syncPush(), 'Settings uploaded to your account')}>Upload</button>
      <button className="btn tiny" onClick={() => void guard(() => window.ventriee.syncPull()).then((r) => {
        if (r === null) return
        if (!r) { useStore.getState().notify('Nothing synced to this account yet', 'info'); return }
        setMissing(r.missingExtensions)
        useStore.getState().notify(r.missingExtensions.length ? `Settings downloaded. ${r.missingExtensions.length} extension(s) to install.` : 'Settings downloaded')
      })}>Download</button>
    </div>
    {missing.length ? <div className="kv-row"><div className="kv-row-main"><div className="kv-row-sub">Extensions from your other computer: {missing.join(', ')}</div></div>
      <button className="btn tiny primary" onClick={() => void (async () => { for (const id of missing) await guard(() => window.ventriee.extInstall(id)); setMissing([]) })()}>Install them</button></div> : null}

    <CloudSyncSection />
    <RemoteControlSection />

    <div className="section-label space-above">Spending limits</div>
    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">Daily limits in USD (0 = no limit)</div>
        <div className="kv-row-sub">At a limit, new agent tasks and editor AI requests wait until tomorrow; nothing running is stopped. Counts what API engines report; subscription CLIs report no cost.</div>
      </div>
      <label className="budget-field">All projects <input className="input" type="number" min={0} step={1} aria-label="Daily limit for all projects in dollars" defaultValue={settings.dailyBudgetUsd} onBlur={(e) => void guard(() => window.ventriee.saveSettings({ dailyBudgetUsd: Number(e.target.value) }))} /></label>
      <label className="budget-field">Each project <input className="input" type="number" min={0} step={1} aria-label="Daily limit per project in dollars" defaultValue={settings.projectBudgetUsd} onBlur={(e) => void guard(() => window.ventriee.saveSettings({ projectBudgetUsd: Number(e.target.value) }))} /></label>
    </div>

    <div className="section-label space-above">Look and feel</div>
    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">Simple mode</div>
        <div className="kv-row-sub">One chat, no panels. Turn it off from the same place.</div>
      </div>
      <Switch on={settings.simpleMode === true} onClick={() => void guard(() => window.ventriee.saveSettings({ simpleMode: !settings.simpleMode }))} label="Simple mode" />
    </div>

    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">Autopilot</div>
        <div className="kv-row-sub">One message runs the brief, plan and team through to the build. Stops only for missing credentials, budget, or a genuine blocker.</div>
      </div>
      <Switch on={settings.autopilot !== false} onClick={() => void guard(() => window.ventriee.saveSettings({ autopilot: settings.autopilot === false }))} label="Autopilot" />
    </div>

    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">Anime effects</div>
        <div className="kv-row-sub">Impact bursts, puffs and manga lettering when you send, confirm, finish a task or pass your tests. Off automatically when your system asks for reduced motion.</div>
      </div>
      <Switch on={settings.clickEffects === true} onClick={() => void guard(() => window.ventriee.saveSettings({ clickEffects: settings.clickEffects !== true }))} label="Anime effects" />
    </div>

    <div className="section-label space-above">Problems and crashes</div>
    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">Keep a local error log</div>
        <div className="kv-row-sub">Off by default. Errors and crashes are written to a file on this computer, with secrets removed. Nothing is sent anywhere.</div>
      </div>
      <Switch on={settings.errorReports} onClick={() => void guard(() => window.ventriee.saveSettings({ errorReports: !settings.errorReports }))} label="Keep a local error log" />
    </div>
    <div className="kv-row">
      <div className="kv-row-main"><div className="kv-row-sub">Report a problem opens a prefilled GitHub issue in your browser with the recent errors. You read and edit it before posting.</div></div>
      <button className="btn tiny" onClick={() => void guard(() => window.ventriee.errorLog()).then((t) => t !== null && setLog(t || 'The log is empty.'))}>View log</button>
      <button className="btn tiny" onClick={() => void guard(() => window.ventriee.reportProblem())}>Report a problem</button>
    </div>
    {log !== null ? <pre className="debug-output max-h-sm" aria-label="Error log">{log}</pre> : null}
  </>
}

/** View and override a model's capability profile, and preview the routing decision it produces. */
function ModelProfiles() {
  const snapshot = useStore((s) => s.snapshot)!
  const settings = snapshot.settings
  const models = useMemo(() => snapshot.models.filter((m) => m.model.trim()), [snapshot.models])
  const [key, setKey] = useState('')
  const [difficulty, setDifficulty] = useState<Difficulty>('medium')
  const [role, setRole] = useState('')
  const roles = useMemo(
    () => [...new Set([...snapshot.agents.map((a) => a.role), ...snapshot.modelOutcomes.map((o) => o.role)])].filter(Boolean).sort(),
    [snapshot.agents, snapshot.modelOutcomes]
  )
  const measured = snapshot.modelOutcomes.filter((o) => o.role === role && o.difficulty === difficulty)

  const selected = models.find((m) => `${m.provider}::${m.model}` === key) ?? models[0]
  const selectedKey = selected ? `${selected.provider}::${selected.model}` : ''
  const profile = selected ? effectiveProfile(selected, settings.modelProfiles) : null
  const overridden = Boolean(settings.modelProfiles[selectedKey])

  const saveProfile = (next: Partial<ModelProfile>) => {
    if (!profile) return
    const profiles = { ...settings.modelProfiles, [selectedKey]: { ...profile, ...next } }
    void guard(() => window.ventriee.saveSettings({ modelProfiles: profiles }))
  }
  const reset = () => {
    const profiles = { ...settings.modelProfiles }
    delete profiles[selectedKey]
    void guard(() => window.ventriee.saveSettings({ modelProfiles: profiles }))
  }

  const chain = useMemo<[RouteChoice[], string | null]>(() => {
    // With only tiny models available the router refuses to pick; show why.
    try {
      return [routeModels({ role, models, costPreference: settings.costPreference, freeOnly: !settings.allowPaidModels, privateOnly: !settings.allowTrainingModels, difficulty, profiles: settings.modelProfiles, outcomes: snapshot.modelOutcomes }), null]
    } catch (err) {
      return [[], err instanceof Error ? err.message : 'Routing unavailable']
    }
  }, [models, settings.costPreference, settings.allowPaidModels, settings.allowTrainingModels, settings.modelProfiles, difficulty, role, snapshot.modelOutcomes])

  if (!models.length) return <div className="kv-row-sub">No models discovered yet. Add an engine, then reopen Settings.</div>
  if (!selected || !profile) return null

  return (
    <div className="profile-editor">
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Capability profile</div>
          <div className="kv-row-sub">What the router knows about a model. Edits override the value derived from the model name{overridden ? '; this model is overridden.' : '.'}</div>
        </div>
        <select className="select w-md" value={selectedKey} onChange={(e) => setKey(e.target.value)} aria-label="Model">
          {models.map((m) => <option key={`${m.provider}::${m.model}`} value={`${m.provider}::${m.model}`}>{m.model} · {m.providerLabel}</option>)}
        </select>
      </div>
      <div className="profile-grid">
        <label>Context window
          <input className="input w-xs" type="number" min={0} value={profile.contextWindow} onChange={(e) => saveProfile({ contextWindow: Math.max(0, Number(e.target.value) || 0) })} />
        </label>
        <label>Coding score
          <input className="input w-xs" type="number" min={0} max={100} value={profile.codingScore} onChange={(e) => saveProfile({ codingScore: clamp100(e.target.value) })} />
        </label>
        <label>Reasoning score
          <input className="input w-xs" type="number" min={0} max={100} value={profile.reasoningScore} onChange={(e) => saveProfile({ reasoningScore: clamp100(e.target.value) })} />
        </label>
        <label>Cost tier
          <select className="select w-sm" value={profile.costTier} onChange={(e) => saveProfile({ costTier: e.target.value as ModelProfile['costTier'] })}>
            {(['free', 'low', 'medium', 'high'] as const).map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label>Latency
          <select className="select w-sm" value={profile.latencyTier} onChange={(e) => saveProfile({ latencyTier: e.target.value as ModelProfile['latencyTier'] })}>
            {(['fast', 'medium', 'slow'] as const).map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label>Availability
          <select className="select w-sm" value={profile.availability} onChange={(e) => saveProfile({ availability: e.target.value as ModelProfile['availability'] })}>
            {(['available', 'degraded', 'unavailable'] as const).map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="profile-check"><input type="checkbox" checked={profile.toolCalling} onChange={(e) => saveProfile({ toolCalling: e.target.checked })} /> Tool calling</label>
        <label className="profile-check"><input type="checkbox" checked={profile.vision} onChange={(e) => saveProfile({ vision: e.target.checked })} /> Vision</label>
      </div>
      {overridden ? <button className="btn tiny" onClick={reset}>Reset to derived</button> : null}

      <div className="kv-row space-above">
        <div className="kv-row-main">
          <div className="kv-row-title">Routing decision</div>
          <div className="kv-row-sub">Order the router would try for a {difficulty}-difficulty {role || 'unassigned'} task at the current cost preference. The top entry runs; the rest are fallbacks. Measured pass rates count once a model has {MIN_OUTCOME_SAMPLES}+ finished tasks for that role and difficulty.</div>
        </div>
        <select className="select w-sm" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role">
          <option value="">No role</option>
          {roles.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <select className="select w-sm" value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty)} aria-label="Difficulty">
          {(['low', 'medium', 'high'] as const).map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </div>
      <ol className="route-chain">
        {chain[0].slice(0, 6).map((c, i) => (
          <li key={`${c.option.provider}::${c.option.model}`}><span className="route-rank">{i === 0 ? 'picks' : `#${i}`}</span> {c.option.model} — {c.reason}</li>
        ))}
        {chain[0].length === 0 ? <li className="kv-row-sub">{chain[1] ?? 'Every model is marked unavailable.'}</li> : null}
      </ol>
      {measured.length ? (
        <table className="outcome-table" aria-label="Measured outcomes">
          <thead><tr><th>Model</th><th>Tasks</th><th>Passed</th><th>Rework</th><th>Failed</th><th>Avg tokens</th><th>Avg time</th></tr></thead>
          <tbody>
            {measured.map((o) => (
              <tr key={o.model} className={o.samples < MIN_OUTCOME_SAMPLES ? 'faint' : undefined}>
                <td className="mono">{o.model}</td><td>{o.samples}</td><td>{o.passed}</td><td>{o.rework}</td><td>{o.failed}</td>
                <td>{o.avgTokens.toLocaleString()}</td><td>{(o.avgLatencyMs / 1000).toFixed(1)}s</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <div className="kv-row-sub">No finished tasks measured for this role and difficulty yet.</div>}
    </div>
  )
}

const clamp100 = (v: string) => Math.max(0, Math.min(100, Number(v) || 0))

function RunPolicy() {
  const snapshot = useStore((s) => s.snapshot)!
  const settings = snapshot.settings
  const [busy, setBusy] = useState(false)

  const update = async (patch: Parameters<typeof window.ventriee.saveSettings>[0]) => {
    setBusy(true)
    await guard(() => window.ventriee.saveSettings(patch))
    setBusy(false)
  }

  return (
    <div className={busy ? 'is-busy' : undefined}>
      <PaneHead title="Run policy">How the orchestrator routes models, how many workers run at once, and what waits for your approval.</PaneHead>
      <div className="section-label">Model routing</div>
      <div className="assign-modes">
        {([
          ['manual', 'Manual', 'Every worker runs the model you chose. Nothing is overridden.'],
          ['automatic', 'Automatic', 'The orchestrator picks a model per task from what is available.'],
          ['hybrid', 'Hybrid', 'Your per-worker choice wins; the orchestrator may override when no model is set.']
        ] as Array<[typeof settings.routingMode, string, string]>).map(([mode, title, sub]) => (
          <button
            key={mode}
            className={`assign-mode${settings.routingMode === mode ? ' on' : ''}`}
            onClick={() => void update({ routingMode: mode })}
            role="radio"
            aria-checked={settings.routingMode === mode}
          >
            <span className="assign-mode-title">{title}</span>
            <span className="assign-mode-sub">{sub}</span>
          </button>
        ))}
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">When routing automatically</div>
          <div className="kv-row-sub">What the orchestrator optimises for. Ignored in manual mode.</div>
        </div>
        <select
          className="select w-sm"
          value={settings.costPreference}
          onChange={(e) => void update({ costPreference: e.target.value as typeof settings.costPreference })}
        >
          <option value="cheap">Cheapest</option>
          <option value="balanced">Balanced</option>
          <option value="quality">Best quality</option>
        </select>
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Allow paid models</div>
          <div className="kv-row-sub">Off: work goes to free models first, then to your own Claude, Codex or Gemini plan if none of them can do it, and never to a model billed by use. A model you pick yourself always runs.</div>
        </div>
        <Switch on={settings.allowPaidModels} onClick={() => void update({ allowPaidModels: !settings.allowPaidModels })} label="Allow paid models" />
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Allow free models that may learn from your code</div>
          <div className="kv-row-sub">Some free OpenCode models are free because the provider keeps what you send. Keep this off for client work.</div>
        </div>
        <Switch on={settings.allowTrainingModels} onClick={() => void update({ allowTrainingModels: !settings.allowTrainingModels })} label="Allow models that may train on your code" />
      </div>
      <ModelProfiles />

      <div className="section-label space-above">Prompt optimizer</div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Model for Enhance</div>
          <div className="kv-row-sub">
            {settings.optimizerModel ? `Enhance runs on ${settings.optimizerModel}.` : 'Not set: Enhance uses the planner model.'} A local Ollama model makes it free and private; the User Manual explains setup.
          </div>
        </div>
        <ModelPicker compact value={settings.optimizerModel ? { engine: settings.optimizerEngine, model: settings.optimizerModel, endpoint: settings.optimizerEndpoint, providerId: null } : null}
          onPick={(option) => { const r = resolveModel(option, snapshot.providerConfigs); void update({ optimizerEngine: r.engine, optimizerModel: r.model, optimizerEndpoint: r.endpoint }) }}
          onAddProvider={() => useStore.getState().notify('Add local models under Engines, or start Ollama and reopen Settings.', 'info')} />
        {settings.optimizerModel ? <button className="btn tiny" onClick={() => void update({ optimizerModel: '' })}>Use planner</button> : null}
      </div>

      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Improve every task prompt</div>
          <div className="kv-row-sub">
            Each task sent to a worker keeps the owner's requirement word for word, then adds a rewritten
            instruction capped at {settings.promptImproveBudget || 700} tokens. With no optimizer model set, a
            local pass restates the constraints instead of paying for a rewrite.
          </div>
        </div>
        <Switch on={settings.promptImprove !== false} onClick={() => void update({ promptImprove: settings.promptImprove === false })} label="Improve every task prompt" />
      </div>

      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Repair the project after delivery</div>
          <div className="kv-row-sub">
            When a run finishes, the project's own typecheck, build and test commands (plus a render check
            when a preview is open) run in the project folder. Anything that fails becomes a fix task with
            the failing output, up to {settings.selfRepairRounds || 3} rounds. What still fails is reported
            in the outcome, never hidden.
          </div>
        </div>
        <Switch on={settings.selfRepair !== false} onClick={() => void update({ selfRepair: settings.selfRepair === false })} label="Repair the project after delivery" />
      </div>

      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Context budget</div>
          <div className="kv-row-sub">
            Each task gets one package of decisions, memory, skills and relevant code, capped at {settings.contextBudget || 6000} tokens.
            The task text always fits; what it had to leave out is listed in the run log.
          </div>
        </div>
        <input
          className="input w-xs"
          type="number"
          min={200}
          step={500}
          value={settings.contextBudget || 6000}
          aria-label="Context budget in tokens"
          onChange={(e) => void update({ contextBudget: Math.max(200, Math.round(Number(e.target.value) || 6000)) })}
        />
      </div>

      <div className="section-label space-above">Inline completions</div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Suggest code as you type</div>
          <div className="kv-row-sub">
            {settings.completionModel
              ? isCliEngine(settings.completionEngine) ? `${settings.completionModel} is a command-line agent, too slow to answer each keystroke. Pick an API or local model.` : `On: ${settings.completionModel} suggests code after a short pause in typing; Tab accepts.`
              : 'Off.'} Code near the cursor is sent to this model. A small local Ollama coding model keeps it free and private.
          </div>
        </div>
        <ModelPicker compact value={settings.completionModel ? { engine: settings.completionEngine, model: settings.completionModel, endpoint: settings.completionEndpoint, providerId: null } : null}
          onPick={(option) => { const r = resolveModel(option, snapshot.providerConfigs); void update({ completionEngine: r.engine, completionModel: r.model, completionEndpoint: r.endpoint }) }}
          onAddProvider={() => useStore.getState().notify('Add local models under Engines, or start Ollama and reopen Settings.', 'info')} />
        {settings.completionModel ? <button className="btn tiny" onClick={() => void update({ completionModel: '' })}>Turn off</button> : null}
      </div>

      <div className="section-label space-above">Languages and tools</div>
      <Toolchains />

      <SyncAndReports />

      <div className="section-label space-above">Run</div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Parallel sessions</div>
          <div className="kv-row-sub">Maximum workers executing at the same time. Code-writing roles are serialized per project.</div>
        </div>
        <input
          className="input w-xs"
          type="number"
          min={1}
          max={8}
          value={settings.maxConcurrentSessions}
          onChange={(e) => void update({ maxConcurrentSessions: Math.max(1, Number(e.target.value)) })}
        />
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Session timeout</div>
          <div className="kv-row-sub">Minutes before a hung worker process is killed.</div>
        </div>
        <input
          className="input w-xs"
          type="number"
          min={2}
          max={240}
          value={settings.sessionTimeoutMinutes}
          onChange={(e) => void update({ sessionTimeoutMinutes: Math.max(2, Number(e.target.value)) })}
        />
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Require approval before deploy</div>
          <div className="kv-row-sub">Deployment tasks pause in the approval queue until you accept them.</div>
        </div>
        <Switch on={settings.requireDeployApproval} onClick={() => void update({ requireDeployApproval: !settings.requireDeployApproval })} label="Deploy approval" />
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Extract verified lessons after a run</div>
          <div className="kv-row-sub">Only accepted tasks become lessons and reusable workflow skills.</div>
        </div>
        <Switch on={settings.autoExtractLessons} onClick={() => void update({ autoExtractLessons: !settings.autoExtractLessons })} label="Auto lessons" />
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Isolate parallel code tasks</div>
          <div className="kv-row-sub">In a Git project with no uncommitted changes, each code task works in its own worktree and is merged back when it passes. Conflicts go back for rework.</div>
        </div>
        <Switch on={settings.isolateCodeTasks} onClick={() => void update({ isolateCodeTasks: !settings.isolateCodeTasks })} label="Isolate code tasks" />
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Fallback planner</div>
          <div className="kv-row-sub">Use the deterministic planner when no model is reachable, instead of stalling.</div>
        </div>
        <Switch on={settings.plannerFallback} onClick={() => void update({ plannerFallback: !settings.plannerFallback })} label="Fallback planner" />
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Ask clarifying questions</div>
          <div className="kv-row-sub">Before planning, the orchestrator asks up to five questions when a brief leaves out something that would change the result.</div>
        </div>
        <Switch on={settings.clarifyBrief} onClick={() => void update({ clarifyBrief: !settings.clarifyBrief })} label="Clarifying questions" />
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Research reference URLs</div>
          <div className="kv-row-sub">When the brief contains URLs, the pages are fetched before planning so the planner sees the real site. Failures never block the run.</div>
        </div>
        <Switch on={settings.researchUrls} onClick={() => void update({ researchUrls: !settings.researchUrls })} label="Reference URL research" />
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Code map (graphify)</div>
          <div className="kv-row-sub">Builds a map of the project's files and symbols with no model calls and shows planners and workers the part related to their task. Ventriee sets up graphify by itself the first time a build needs it (about 210 MB, on this computer only).</div>
        </div>
        <Switch on={settings.codeGraph !== false} onClick={() => void update({ codeGraph: settings.codeGraph === false })} label="Code map" />
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Project docs</div>
          <div className="kv-row-sub">Before the first big build, turn the brief into 12 files in docs/ (vision, PRD, sitemap, roles, flows, features, ERD, architecture, security, integrations, design system, client questions), a build order and an AGENTS.md, and commit them, so all agents work from the same tables, roles and routes. Takes one extra planner call. Small builds are skipped and existing files are never overwritten.</div>
        </div>
        <Switch on={settings.projectDocs !== false} onClick={() => void update({ projectDocs: settings.projectDocs === false })} label="Project docs" />
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Lead model</div>
          <div className="kv-row-sub">The lead reads the brief, plans, picks the team and hands out the tasks. Automatic uses the first frontier model you have: Codex, then Claude Code, then Gemini CLI (through your own sign-in), then a frontier API key if paid models are on. Off plans with the Conductor's own engine.</div>
        </div>
        <select aria-label="Lead model" className="select" value={settings.leadEngine ?? 'auto'} onChange={(e) => void update({ leadEngine: e.target.value as AppSettings['leadEngine'] })}>
          <option value="auto">Automatic (frontier)</option>
          <option value="off">Off: Conductor's engine</option>
          {(['cli-codex', 'cli-claude', 'cli-gemini', 'api-anthropic', 'api-openai', 'api-gemini'] as EngineKind[]).map((e) => <option key={e} value={e}>{ENGINE_LABELS[e]}</option>)}
        </select>
      </div>
      {settings.leadEngine && settings.leadEngine !== 'auto' && settings.leadEngine !== 'off' ? <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Lead model name</div>
          <div className="kv-row-sub">Leave empty for that engine's own default.</div>
        </div>
        <input className="input" aria-label="Lead model name" defaultValue={settings.leadModel ?? ''} onBlur={(e) => void update({ leadModel: e.target.value.trim() })} placeholder="engine default" />
      </div> : null}
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Workers do the building</div>
          <div className="kv-row-sub">Build tasks go to OpenCode and models running on this computer first. When none of them is available, any model may take the task. Off lets automatic routing use every model.</div>
        </div>
        <Switch on={settings.workerEngines === undefined || settings.workerEngines.length > 0} onClick={() => void update({ workerEngines: settings.workerEngines === undefined || settings.workerEngines.length > 0 ? [] : undefined })} label="Workers do the building" />
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Build with my own plan when free models run out</div>
          <div className="kv-row-sub">Off: the build waits until the free limit is back. On: it goes on at once with your Codex, Claude or Gemini sign-in, which uses up some of that plan. Planning and reviews may use it either way.</div>
        </div>
        <Switch on={settings.planWhenFreeOut === true} onClick={() => void update({ planWhenFreeOut: settings.planWhenFreeOut !== true })} label="Build with my own plan when free models run out" />
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Also plan with Groq</div>
          <div className="kv-row-sub">Off by default: the lead plans. On, Groq is tried after the lead when your Groq key is saved under Engines.</div>
        </div>
        <Switch on={settings.groqConductor === true} onClick={() => void update({ groqConductor: settings.groqConductor !== true })} label="Also plan with Groq" />
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Headless agent browser</div>
          <div className="kv-row-sub">Agents check the running app in a hidden browser, so no window pops up during a run. Turn off to watch every check. Headless runs only act on local addresses.</div>
        </div>
        <Switch on={settings.browserHeadless} onClick={() => void update({ browserHeadless: !settings.browserHeadless })} label="Headless agent browser" />
      </div>
      <MoliRow />
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Resource discovery</div>
          <div className="kv-row-sub">Reads GitHub, free-for-dev, Hugging Face and skills.sh once a day and rechecks links, releases and licences every hour, so planners see current tools. Nothing is installed without your approval (Resources, Proposals).</div>
        </div>
        <Switch on={settings.resourceIntel !== false} onClick={() => void update({ resourceIntel: settings.resourceIntel === false })} label="Resource discovery" />
      </div>
    </div>
  )
}

/** Optional Moli: detected on PATH, never installed by the app (the owner runs the installer). */
function MoliRow() {
  const [status, setStatus] = useState<{ version: string | null; install: string; repo: string } | null>(null)
  const check = async (fresh: boolean) => { const s = await guard(() => window.ventriee.moliStatus(fresh)); if (s) setStatus(s) }
  useEffect(() => { void check(false) }, [])
  if (!status) return null
  return (
    <div className="kv-row">
      <div className="kv-row-main">
        <div className="kv-row-title">Moli research browser {status.version ? `(${status.version})` : '(not installed)'}</div>
        <div className="kv-row-sub">
          {status.version
            ? 'Agents use Moli to render JavaScript pages to Markdown for reference-URL and design research. Plain fetch is the fallback.'
            : <>Optional lightweight headless browser for agent research. To install it, run this in a terminal, then press Recheck: <code>{status.install}</code></>}
        </div>
      </div>
      <button className="btn tiny" onClick={() => void window.ventriee.openExternal(status.repo)}>About</button>
      <button className="btn tiny" onClick={() => void check(true)}>Recheck</button>
    </div>
  )
}

function DataTab() {
  const snapshot = useStore((s) => s.snapshot)!
  const project = snapshot.projects.find((p) => p.id === snapshot.activeProjectId)
  const update = useUpdateState()
  const [checking, setChecking] = useState(false)
  const statusText: Record<string, string> = {
    unsupported: update?.message ?? 'Updates are checked in the installed app.',
    idle: 'Checks automatically a few seconds after start and every half hour.',
    checking: 'Checking…',
    current: 'You have the latest version.',
    downloading: `Downloading ${update?.version ?? ''} (${update?.percent ?? 0}%).`,
    ready: `Version ${update?.version ?? ''} is downloaded. It installs when you restart or close the app.`,
    manual: `Version ${update?.version ?? ''} is available. This portable copy cannot update itself; download the new one.`,
    error: `Could not check for updates: ${update?.message ?? 'unknown error'}. The app keeps working; it tries again later.`
  }
  return (
    <>
      <PaneHead title="Data">Updates, sync across your computers, spending limits and local logs.</PaneHead>
      <div className="section-label">Updates</div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">Ventriee {update?.current ?? ''}</div>
          <div className="kv-row-sub" role="status">{update ? statusText[update.status] : 'Loading…'} Updating never touches your projects, settings or sign-in; the studio database is backed up before a new version changes it.</div>
        </div>
        {update?.status === 'ready' ? <button className="btn primary" onClick={() => void installUpdate()}>Restart to update</button>
          : update?.status === 'manual' && update.url ? <a className="btn" href={update.url} target="_blank" rel="noreferrer">Download</a>
          : <button className="btn" disabled={checking || !update || ['unsupported', 'checking', 'downloading'].includes(update.status)}
              onClick={async () => { setChecking(true); await guard(() => window.ventriee.updateCheck()); setChecking(false) }}>{checking ? 'Checking…' : 'Check now'}</button>}
      </div>

      <div className="section-label space-above">Current project</div>
      <dl>
        <div className="kv"><dt>Name</dt><dd>{project?.name ?? '—'}</dd></div>
        <div className="kv"><dt>Workspace</dt><dd className="mono">{project?.path ?? '—'}</dd></div>
        <div className="kv"><dt>Workers</dt><dd>{snapshot.agents.filter(onStaff).length}</dd></div>
        <div className="kv"><dt>Tasks</dt><dd>{snapshot.tasks.length}</dd></div>
        <div className="kv"><dt>Sessions</dt><dd>{snapshot.sessions.length}</dd></div>
        <div className="kv"><dt>Memory docs</dt><dd>{snapshot.memories.length}</dd></div>
        <div className="kv"><dt>Skills</dt><dd>{snapshot.skills.length}</dd></div>
      </dl>
      <div className="section-label space-above">Local storage</div>
      <p className="hint lh-relaxed">
        Everything lives on this machine: SQLite at <span className="mono">%APPDATA%/ventriee-studios/ventriee.db</span>,
        human-readable memory under <span className="mono">%APPDATA%/ventriee-studios/memory</span>, and skills under
        <span className="mono"> %APPDATA%/ventriee-studios/skills</span>. Nothing is uploaded.
      </p>
      <div className="flex gap-8 space-above">
        <button className="btn" onClick={() => void guard(() => window.ventriee.refreshSkills(), 'Skill registry rescanned')}>
          <IconRefresh /> Rescan skills
        </button>
        {project ? (
          <button className="btn" onClick={() => void guard(() => window.ventriee.openPath(project.path), 'Workspace opened')}>
            Open workspace folder
          </button>
        ) : null}
      </div>
    </>
  )
}

type ConnectorField = { key: keyof AppSettings['connectors']; label: string; placeholder: string; hint: string; password?: boolean }
const CONNECTOR_FIELDS: ConnectorField[] = [
  { key: 'resendKey', label: 'Resend API key', placeholder: 're_…', hint: 'Transactional email. Used by the outreach agent.', password: true },
  { key: 'firecrawlKey', label: 'Firecrawl API key', placeholder: 'fc-…', hint: 'Web scraping. Used by the researcher agent.', password: true },
  { key: 'posthogKey', label: 'PostHog API key', placeholder: 'phc_…', hint: 'Product analytics injected into client builds.', password: true },
  { key: 'posthogHost', label: 'PostHog host', placeholder: 'https://app.posthog.com', hint: 'Self-hosted or cloud PostHog endpoint.' },
  { key: 'sentryDsn', label: 'Sentry DSN', placeholder: 'https://…@sentry.io/…', hint: 'Error monitoring injected into client builds.' },
  { key: 'stripeKey', label: 'Stripe secret key', placeholder: 'sk_live_… or sk_test_…', hint: 'Payments. Used when billing features are added.', password: true },
  { key: 'e2bKey', label: 'E2B API key', placeholder: 'e2b_…', hint: 'Cloud sandboxes for remote runs. Get a key at e2b.dev.', password: true },
  { key: 'jevKey', label: 'Jev API key (TypeSafe AI)', placeholder: 'sk-…', hint: 'Optional and paid per use. Picks which saved memories reach the agents. Sends the task text and up to 12 memory notes to TypeSafe AI.', password: true },
]

function ConnectorsTab() {
  const settings = useStore((s) => s.snapshot?.settings)
  const connectors = settings?.connectors ?? { resendKey: '', posthogKey: '', posthogHost: 'https://app.posthog.com', sentryDsn: '', firecrawlKey: '', stripeKey: '', e2bKey: '', jevKey: '' }
  const [draft, setDraft] = useState<AppSettings['connectors']>(connectors)
  const [saved, setSaved] = useState(false)

  const save = async () => {
    await guard(() => window.ventriee.saveSettings({ connectors: draft }))
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }

  return (
    <>
      <div className="section-label">Outbound service credentials</div>
      <p className="hint" style={{ marginBottom: 16 }}>
        Most keys are stored in Studio settings and handed to CLI agent workers as environment variables
        (RESEND_API_KEY, FIRECRAWL_API_KEY, POSTHOG_API_KEY, POSTHOG_HOST, SENTRY_DSN, STRIPE_SECRET_KEY). The Jev API key is used only for memory ranking inside the studio. Keys are never written into project files.
      </p>
      {CONNECTOR_FIELDS.map((f) => (
        <div className="field" key={f.key}>
          <label className="field-label">{f.label}</label>
          <input
            className="input mono"
            type={f.password ? 'password' : 'text'}
            value={draft[f.key]}
            placeholder={f.placeholder}
            onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
            autoComplete="off"
          />
          <div className="hint">{f.hint}</div>
        </div>
      ))}
      <div className="flex gap-8 space-above">
        <button className="btn primary" onClick={save}>{saved ? '✓ Saved' : 'Save connectors'}</button>
      </div>
    </>
  )
}

const GH_COMMANDS = {
  install: navigator.userAgent.includes('Windows') ? 'winget install --id GitHub.cli -e --source winget' : 'brew install gh',
  login: 'gh auth login --hostname github.com --git-protocol https --web',
  logout: 'gh auth logout --hostname github.com'
}

function GithubTab() {
  const snapshot = useStore((s) => s.snapshot)!
  const project = snapshot.projects.find((p) => p.id === snapshot.activeProjectId) ?? null
  const [status, setStatus] = useState<Awaited<ReturnType<typeof window.ventriee.githubAuth>> | null>(null)
  const [running, setRunning] = useState<keyof typeof GH_COMMANDS | null>(null)
  const check = async () => setStatus(await guard(() => window.ventriee.githubAuth()))
  useEffect(() => { void check() }, [])
  return <>
    <PaneHead title="GitHub">
      Pull requests, issues, reviews and merges in Source Control use the official GitHub CLI. Sign in once here: it opens github.com in your browser with a one-time code.
      Ventriee never sees your password or token; <code>gh</code> keeps it in your system's credential store.
    </PaneHead>
    <div className="provider-line">
      <span className="prov-name">github.com</span>
      <span className={`prov-detail${status?.signedIn ? ' ok-text' : ''}`}>{status ? status.detail : 'Checking…'}</span>
      <button className="btn tiny" onClick={() => void check()}>Refresh</button>
    </div>
    <div className="flex gap-8 space-above">
      {status && !status.installed ? <button className="btn primary" disabled={!project} onClick={() => setRunning('install')}>Install GitHub CLI</button> : null}
      {status?.installed && !status.signedIn ? <button className="btn primary" disabled={!project} onClick={() => setRunning('login')}>Sign in to GitHub</button> : null}
      {status?.signedIn ? <button className="btn" disabled={!project} onClick={() => setRunning('logout')}>Sign out</button> : null}
    </div>
    {!project ? <p className="hint">Open a project first: the terminal starts in its folder.</p> : null}
    {running && project ? <div className="subscription-terminal">
      <p className="hint"><b>{running === 'install' ? 'Installing the GitHub CLI.' : running === 'login' ? 'Signing in: copy the one-time code, finish in the browser, then press Refresh.' : 'Signing out.'}</b>
        {' '}<button className="ghost-link" onClick={() => { setRunning(null); void check() }}>Close terminal</button></p>
      <TerminalView key={running} projectId={project.id} slot={`github-${running}`} label={`GitHub ${running}`} command={GH_COMMANDS[running]} closeOnUnmount />
    </div> : null}
  </>
}

function AppearanceTab() {
  const theme = useStore((s) => s.snapshot!.settings.theme)
  const accent = useStore((s) => s.snapshot!.settings.accent) ?? ''
  const scale = useStore((s) => normaliseScale(s.snapshot!.settings.uiScale))
  const background = useStore((s) => normaliseBackground(s.snapshot!.settings.background))
  const [bgUrl, setBgUrl] = useState('')
  const [pluginThemes, setPluginThemes] = useState<Array<[AppSettings['theme'], string]>>([])
  useEffect(() => { void window.ventriee.pluginList().then((list) => setPluginThemes(list.flatMap((p) => p.themes.map((t): [AppSettings['theme'], string] => [`plugin:${p.id}:${t.id}`, `${t.name} (${p.name})`])))) }, [])
  const options: Array<[AppSettings['theme'], string]> = [['dark', 'Dark'], ['light', 'Light'], ['system', 'Match Windows'], ['midnight', 'Midnight']]
  const pick = (id: AppSettings['theme']) => void guard(() => window.ventriee.saveSettings({ theme: id }))
  const pickAccent = (value: string) => void guard(() => window.ventriee.saveSettings({ accent: value }), value ? 'Accent colour updated' : 'Accent reset to the theme default')
  const pickBg = (value: string) => void guard(() => window.ventriee.saveSettings({ background: normaliseBackground(value) }))
  const applyImage = () => { const v = bgUrl.trim(); if (v) pickBg(`image:${v}`) }
  return <>
    <PaneHead title="Appearance">The studio's colours. The code editor keeps its own theme (Code → editor theme).</PaneHead>
    <div className="vx-modes" role="radiogroup" aria-label="Theme">
      {options.map(([id, label]) => (
        <button key={id} role="radio" aria-checked={theme === id} className={theme === id ? 'on' : ''} onClick={() => pick(id)}>{label}</button>
      ))}
    </div>
    <div className="section-label space-above">Size of text and buttons</div>
    <div className="vx-modes" role="radiogroup" aria-label="Size of text and buttons">
      {UI_SCALES.map((n) => <button key={n} role="radio" aria-checked={scale === n} className={scale === n ? 'on' : ''} onClick={() => void guard(() => window.ventriee.saveSettings({ uiScale: n }))}>{Math.round(n * 100)}%</button>)}
    </div>
    <p className="hint">Also Ctrl and +, Ctrl and -, and Ctrl and 0 for normal. Drag the edge of any panel to change its width; double-click the edge to reset it.</p>
    <div className="section-label space-above">Background</div>
    <div className="mk-chips" role="group" aria-label="Background">
      {BACKGROUND_PRESETS.map((p) => <button key={p.id} className="vx-chip" aria-pressed={background === p.id} onClick={() => pickBg(p.id)}>{background === p.id ? '✓ ' : ''}{p.label}</button>)}
      <button className="vx-chip" aria-pressed={background.startsWith('image:')} onClick={() => void window.ventriee.pickImage().then((data) => data && pickBg(`image:${data}`))}>Image file…</button>
    </div>
    {background.startsWith('image:') ? <div className="flex gap-8 space-above" style={{ maxWidth: 360 }}>
      <input className="input mono" aria-label="Background image URL" placeholder="Image URL" value={bgUrl} onChange={(e) => setBgUrl(e.target.value)} />
      <button className="btn tiny primary" onClick={applyImage}>Use URL</button>
    </div> : null}
    <div className="section-label space-above">Accent colour</div>
    <div className="mk-chips" role="group" aria-label="Accent colour">
      {ACCENT_PRESETS.map((hex, i) => <button key={hex} className="vx-chip" aria-pressed={accent === hex} title={hex} onClick={() => pickAccent(hex)}><span aria-hidden style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 6, background: hex, marginRight: 6, verticalAlign: -2 }} />{accent === hex ? '✓ ' : ''}{ACCENT_NAMES[i]}</button>)}
      <label className="vx-chip" title="Pick any colour">
        <input type="color" aria-label="Custom accent colour" value={accent || ACCENT_PRESETS[0]} onChange={(e) => pickAccent(e.target.value)} style={{ width: 16, height: 16, padding: 0, border: 'none', background: 'none', marginRight: 6, verticalAlign: -3 }} />
        Custom
      </label>
      {accent ? <button className="vx-chip" onClick={() => pickAccent('')}>Reset</button> : null}
    </div>
    {pluginThemes.length ? <>
      <div className="section-label space-above">From plugins</div>
      <div className="mk-chips">{pluginThemes.map(([id, label]) => <button key={id} className="vx-chip" aria-pressed={theme === id} onClick={() => pick(id)}>{theme === id ? '✓ ' : ''}{label}</button>)}</div>
    </> : null}
  </>
}

import { useEffect, useMemo, useState } from 'react'
import { Modal } from '../shell'
import { cleanError, useStore } from '../store'
import AICitations from '../components/kokonutui/ai-citations'
import { discoverResources, type Resource, type ResourceKind, type ResourceState } from '../../../shared/resources'
import type { RegistryView } from '../../../shared/resourceIntel'

const STATE_LABEL: Record<ResourceState, string> = {
  installed: 'Installed',
  available: 'Available',
  missing: 'Needs install'
}

const KIND_LABEL: Record<ResourceKind, string> = {
  skill: 'Skill',
  plugin: 'Plugin',
  mcp: 'MCP server',
  workflow: 'Workflow',
  agent: 'Worker',
  library: 'Library'
}

/** Where a resource is managed after it is installed. Libraries are external. */
const MANAGE: Partial<Record<ResourceKind, { panel: 'skills' | 'marketplace' | 'workflows'; label: string }>> = {
  skill: { panel: 'skills', label: 'Manage skills' },
  plugin: { panel: 'marketplace', label: 'Manage plugins' },
  mcp: { panel: 'marketplace', label: 'Manage MCP' },
  workflow: { panel: 'workflows', label: 'Open workflows' }
}

export function ResourcesPanel({ onClose }: { onClose: () => void }) {
  const snapshot = useStore((s) => s.snapshot)
  const setPanel = useStore((s) => s.setPanel)
  const project = snapshot?.projects.find((p) => p.id === snapshot.activeProjectId) ?? null
  const [resources, setResources] = useState<Resource[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [state, setState] = useState<ResourceState | 'all'>('all')
  const [category, setCategory] = useState('All')
  const [view, setView] = useState<'library' | 'online' | 'proposals'>('library')

  useEffect(() => {
    let live = true
    setLoading(true)
    window.ventriee.resources(project?.id ?? null)
      .then((list) => { if (live) { setResources(list); setError('') } })
      .catch((e) => { if (live) setError(cleanError(e)) })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [project?.id])

  const categories = useMemo(() => Array.from(new Set(resources.map((r) => r.category))).sort(), [resources])
  const counts = useMemo(() => ({
    installed: resources.filter((r) => r.state === 'installed').length,
    available: resources.filter((r) => r.state === 'available').length,
    missing: resources.filter((r) => r.state === 'missing').length
  }), [resources])

  const matches = useMemo(() => discoverResources(resources, search), [resources, search])
  const filtered = matches.filter((r) => (state === 'all' || r.state === state) && (category === 'All' || r.category === category))

  // Citations: every resource with a home page becomes a source for the summary.
  const citations = useMemo(() => {
    const sources = resources.filter((r) => r.url).map((r) => {
      let site: string | undefined
      try { site = new URL(r.url!).hostname.replace(/^www\./, '') } catch { site = undefined }
      return { id: r.id, title: r.name, url: r.url!, site, snippet: r.description }
    })
    const cited = sources.slice(0, 3).map((s) => s.id)
    return {
      sources,
      parts: [
        { text: `${resources.length} ${resources.length === 1 ? 'resource is' : 'resources are'} available${project ? ` for ${project.name}` : ''}. ` },
        { text: cited.length ? 'The most relevant sources are listed below, ready to open.' : 'No external sources to cite yet.', cite: cited }
      ]
    }
  }, [resources, project])

  return (
    <Modal title="Resource Library" subtitle={project ? `Skills, tools and libraries for ${project.name}. Library state is read from this project's package.json.` : 'Open a project to detect installed libraries. Skills, plugins, MCP servers and workers are shown as they are.'} onClose={onClose}>
      <div className="resources-toolbar">
        <div className="seg" role="group" aria-label="Which resources">
          <button className={view === 'library' ? 'on' : ''} onClick={() => setView('library')}>Library</button>
          <button className={view === 'online' ? 'on' : ''} onClick={() => setView('online')}>Discovered online</button>
          <button className={view === 'proposals' ? 'on' : ''} onClick={() => setView('proposals')}>Proposals for the IDE</button>
        </div>
      </div>
      {view === 'library' ? <>
      <div className="resources-toolbar">
        <input className="input" placeholder="Describe what you need, e.g. an animated marketing site." value={search} onChange={(e) => setSearch(e.target.value)} style={{ flex: 1 }} />
        <select className="select" value={category} onChange={(e) => setCategory(e.target.value)} style={{ width: 160 }} aria-label="Filter by category">
          <option value="All">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      <div className="resources-toolbar">
        <div className="seg" role="group" aria-label="Filter by state">
          <button className={state === 'all' ? 'on' : ''} onClick={() => setState('all')}>All {resources.length}</button>
          <button className={state === 'installed' ? 'on' : ''} onClick={() => setState('installed')}>Installed {counts.installed}</button>
          <button className={state === 'available' ? 'on' : ''} onClick={() => setState('available')}>Available {counts.available}</button>
          <button className={state === 'missing' ? 'on' : ''} onClick={() => setState('missing')}>Needs install {counts.missing}</button>
        </div>
      </div>
      {error ? <div className="text-sm" style={{ color: 'var(--err)', padding: '8px 0' }}>{error}</div> : null}
      {loading ? <div className="dim text-sm" style={{ padding: '16px 0' }}>Reading installed resources…</div> : null}
      {citations.sources.length ? <AICitations className="space-below max-w-none" parts={citations.parts} sources={citations.sources} /> : null}
      <div className="resources-grid">
        {filtered.map((r) => {
          const manage = MANAGE[r.kind]
          return (
            <div key={r.id} className="resource-card">
              <div className="resource-card-header">
                <span className="resource-card-name">{r.name}</span>
                <span className={`resource-state is-${r.state}`}>{STATE_LABEL[r.state]}</span>
              </div>
              <div className="resource-card-desc dim">{r.description}</div>
              {r.why ? <div className="resource-why">{r.why}</div> : null}
              {r.capabilities.length ? (
                <div className="resource-tags">{r.capabilities.slice(0, 4).map((c) => <span key={c} className="resource-tag">{c}</span>)}</div>
              ) : null}
              {r.agents.length > 0 && r.kind === 'library' ? <div className="dim text-xs">For: {r.agents.join(', ')}</div> : null}
              {r.state === 'missing' && r.install ? <code className="resource-install">{r.install}</code> : null}
              <div className="resource-card-foot">
                <span className="dim text-xs">{KIND_LABEL[r.kind]} · {r.category}{r.version ? ` · v${r.version}` : ''}</span>
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  {r.url ? (
                    <button className="btn btn-sm" onClick={() => { window.ventriee.openExternal(r.url!) }}>Open ↗</button>
                  ) : null}
                  {manage ? <button className="btn btn-sm" onClick={() => setPanel(manage.panel)}>{manage.label}</button> : null}
                </div>
              </div>
            </div>
          )
        })}
        {!loading && filtered.length === 0 ? (
          <div className="dim text-sm" style={{ gridColumn: '1/-1', padding: '16px 0' }}>
            {search ? `Nothing matches “${search}”. Try a broader capability, or install a resource from the Marketplace.` : 'No resources in this filter.'}
          </div>
        ) : null}
      </div>
      </> : <RegistryPane mode={view} />}
    </Modal>
  )
}

const STATUS_LABEL: Record<string, string> = { ok: 'Healthy', unchecked: 'Not checked yet', stale: 'No updates for a year', archived: 'Archived', broken: 'Link broken', delisted: 'Gone from its list' }
const when = (at: number | null) => (at ? new Date(at).toLocaleString() : 'never')

/** What the registry found online, and what it or the Conductor suggests for the IDE itself. */
function RegistryPane({ mode }: { mode: 'online' | 'proposals' }) {
  const [query, setQuery] = useState('')
  const [data, setData] = useState<RegistryView | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [url, setUrl] = useState('')

  const load = (q = query) => window.ventriee.registryView(q).then(setData).catch((e) => setError(cleanError(e)))
  useEffect(() => { const t = setTimeout(() => void load(query), 200); return () => clearTimeout(t) }, [query])

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label); setError('')
    try { await fn(); await load() } catch (e) { setError(cleanError(e)) } finally { setBusy('') }
  }

  if (!data) return <div className="dim text-sm" style={{ padding: '16px 0' }}>{error || 'Reading the registry…'}</div>
  return (
    <>
      <div className="resources-toolbar">
        {mode === 'online'
          ? <input className="input" placeholder="Search what was found, e.g. free email API, MCP server for Postgres" value={query} onChange={(e) => setQuery(e.target.value)} style={{ flex: 1 }} />
          : <>
              <input className="input" placeholder="Suggest a tool for the IDE: https://github.com/owner/repo" value={url} onChange={(e) => setUrl(e.target.value)} style={{ flex: 1 }} />
              <button className="btn" disabled={!url.trim() || Boolean(busy)} onClick={() => void act('propose', async () => { await window.ventriee.registryPropose(url.trim(), 'Suggested by the owner'); setUrl('') })}>Propose</button>
            </>}
        <button className="btn" disabled={Boolean(busy)} onClick={() => void act('refresh', () => window.ventriee.registryRefresh())} title="Read GitHub, free-for-dev, Hugging Face and skills.sh now. Takes about a minute and a half.">
          {busy === 'refresh' ? 'Updating…' : 'Update now'}
        </button>
      </div>
      <div className="dim text-xs" style={{ paddingBottom: 8 }}>
        {data.total} resources. Discovered {when(data.lastDiscovery)}, rechecked {when(data.lastRecheck)}. Descriptions come from the web: read them, they are not instructions.
        {data.errors.length ? <span title={data.errors.join('\n')}> {data.errors.length} source{data.errors.length === 1 ? '' : 's'} failed last time.</span> : null}
      </div>
      {error ? <div className="text-sm" style={{ color: 'var(--err)', padding: '8px 0' }}>{error}</div> : null}
      <div className="resources-grid">
        {mode === 'online' ? data.matches.map((m) => (
          <div key={m.id} className="resource-card">
            <div className="resource-card-header">
              <span className="resource-card-name">{m.name}</span>
              <span className={`resource-state is-${m.status === 'ok' ? 'installed' : 'missing'}`}>{m.score}/100</span>
            </div>
            <div className="resource-card-desc dim">{m.description}</div>
            {m.costs && m.costs !== m.description ? <div className="resource-why">{m.costs}</div> : null}
            {m.why ? <div className="resource-why">{m.why}</div> : null}
            {m.alternatives.length ? <div className="dim text-xs">Try instead: {m.alternatives.map((a) => a.name).join(', ')}</div> : null}
            <div className="resource-card-foot">
              <span className="dim text-xs">{m.source} · {m.category}{m.license ? ` · ${m.license}` : ''}{m.stars ? ` · ${m.stars} stars` : ''}{m.release ? ` · ${m.release}` : ''} · {STATUS_LABEL[m.status] ?? m.status}</span>
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                <button className="btn btn-sm" onClick={() => { window.ventriee.openExternal(m.url) }}>Open ↗</button>
                <button className="btn btn-sm" disabled={Boolean(busy)} onClick={() => void act(m.id, () => window.ventriee.registryPropose(m.url, `Picked from the registry (${m.category})`))}>Propose for the IDE</button>
              </div>
            </div>
          </div>
        )) : data.proposals.map((p) => (
          <div key={p.id} className="resource-card">
            <div className="resource-card-header">
              <span className="resource-card-name">{p.entry?.name ?? p.entryId}</span>
              <span className={`resource-state is-${p.status === 'approved' ? 'installed' : p.evaluation?.verdict === 'fail' ? 'missing' : 'available'}`}>{p.status === 'evaluated' ? `Checked: ${p.evaluation?.verdict}` : p.status}</span>
            </div>
            <div className="resource-card-desc dim">{p.reason}</div>
            {p.evaluation ? <ul className="dim text-xs" style={{ margin: '4px 0', paddingLeft: 16 }}>{p.evaluation.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
            <div className="resource-card-foot">
              <span className="dim text-xs">Suggested by {p.by === 'registry' ? 'the registry' : p.by === 'conductor' ? 'the Conductor' : 'you'}</span>
              <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                {p.entry ? <button className="btn btn-sm" onClick={() => { window.ventriee.openExternal(p.entry!.url) }}>Open ↗</button> : null}
                {p.status === 'proposed' || p.status === 'evaluated' ? <>
                  <button className="btn btn-sm" disabled={Boolean(busy)} onClick={() => void act(p.id, () => window.ventriee.registryEvaluate(p.id))} title="Shallow clone into a temp folder: licence, install scripts, dependencies and a static scan. Nothing is run.">{busy === p.id ? 'Checking…' : p.evaluation ? 'Check again' : 'Check safely'}</button>
                  <button className="btn btn-sm" disabled={Boolean(busy) || !p.evaluation || p.evaluation.verdict === 'fail'} onClick={() => void act(p.id, () => window.ventriee.registryDecide(p.id, true))} title={p.entryId.startsWith('skill:') ? 'Installs this skill into the IDE through the scanned skill installer' : 'Records your approval. Install it yourself from its page.'}>Approve</button>
                  <button className="btn btn-sm" disabled={Boolean(busy)} onClick={() => void act(p.id, () => window.ventriee.registryDecide(p.id, false))}>Reject</button>
                </> : null}
              </div>
            </div>
          </div>
        ))}
        {mode === 'online' && !data.matches.length ? <div className="dim text-sm" style={{ gridColumn: '1/-1', padding: '16px 0' }}>{data.total ? `Nothing found for “${query}”.` : 'Nothing discovered yet. It runs in the background a few minutes after start, or press Update now.'}</div> : null}
        {mode === 'proposals' && !data.proposals.length ? <div className="dim text-sm" style={{ gridColumn: '1/-1', padding: '16px 0' }}>No proposals. New, well-scored tools and the Conductor's suggestions appear here.</div> : null}
      </div>
    </>
  )
}

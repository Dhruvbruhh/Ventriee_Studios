import { useCallback, useEffect, useState } from 'react'
import { Modal } from '../shell'
import { cleanError, useStore } from '../store'
import { SEVERITY_ORDER } from '../../../shared/security'
import { JURISDICTIONS, isJurisdiction, jurisdictionLabel, type ComplianceFinding, type ComplianceReport } from '../../../shared/compliance'
import type { A11yFinding, A11yReport } from '../../../shared/a11y'

const STATE_COLOR: Record<string, string> = { critical: '#b42318', high: '#b0600f', medium: '#8a6d00', low: 'var(--text-dim, #667085)' }

function Item({ finding }: { finding: ComplianceFinding }) {
  return (
    <div className="security-finding">
      <div className="security-finding-head">
        <span className="security-sev" style={{ color: STATE_COLOR[finding.severity] }}>{finding.severity}</span>
        <span className="resource-card-name">{finding.title}</span>
      </div>
      <div className="dim text-xs">
        {finding.area}
        {finding.file ? ` · ${finding.file}${finding.line ? `:${finding.line}` : ''}` : ''}
        {finding.legalJudgement ? ' · needs a human decision' : ''}
      </div>
      {finding.evidence ? <code className="resource-install">{finding.evidence}</code> : null}
      <div className="text-xs" style={{ marginTop: 4 }}><strong>Risk:</strong> {finding.risk}</div>
      <div className="text-xs"><strong>Action:</strong> {finding.fix}</div>
      {finding.sources?.length ? (
        <div className="dim text-xs" style={{ marginTop: 2 }}>
          Source: {finding.sources.map((s, i) => (
            <span key={s.url}>
              {i ? ', ' : ''}
              <button className="ghost-link" onClick={() => void window.ventriee.openExternal(s.url)}>{s.name} ↗</button>
            </span>
          ))}
        </div>
      ) : (
        <div className="dim text-xs" style={{ marginTop: 2 }}>No single statute makes this a finding: it is a practice question, and the owner decides it.</div>
      )}
    </div>
  )
}

function A11yItem({ finding }: { finding: A11yFinding }) {
  return (
    <div className="security-finding">
      <div className="security-finding-head">
        <span className="security-sev" style={{ color: STATE_COLOR[finding.severity] }}>{finding.severity}</span>
        <span className="resource-card-name">{finding.title}</span>
      </div>
      <div className="dim text-xs">
        {finding.wcag.level ? `WCAG ${finding.wcag.id} ${finding.wcag.level} ${finding.wcag.name}` : `WCAG ${finding.wcag.id} (advisory)`}
        {finding.selector ? ` · ${finding.selector}` : ''}
      </div>
      {finding.evidence ? <code className="resource-install">{finding.evidence}</code> : null}
      <div className="text-xs"><strong>Action:</strong> {finding.fix}</div>
    </div>
  )
}

/**
 * Read-only compliance screen over the active project: licensing, privacy and
 * consent, third-party assets, payment terms and marketing claims, plus an audit
 * of the rendered preview. It names the questions; it never answers them and
 * never changes the project.
 */
export function CompliancePanel({ onClose }: { onClose: () => void }) {
  const snapshot = useStore((s) => s.snapshot)
  const project = snapshot?.projects.find((p) => p.id === snapshot.activeProjectId) ?? null
  const [report, setReport] = useState<ComplianceReport | null>(null)
  const [error, setError] = useState('')
  const [scanning, setScanning] = useState(false)
  const [severity, setSeverity] = useState<string>('all')
  const [a11y, setA11y] = useState<A11yReport | null>(null)
  const [auditing, setAuditing] = useState(false)

  const audit = useCallback(async () => {
    if (!project || auditing) return
    setAuditing(true)
    try {
      setA11y(await window.ventriee.a11yAudit(project.id))
    } catch (e) {
      // A failed audit of the live page is not a failed compliance screen.
      setA11y({ ran: false, url: '', reason: cleanError(e), findings: [], summary: { critical: 0, high: 0, medium: 0, low: 0, total: 0 }, elements: 0, contrast: { measured: 0, unmeasured: 0 }, limits: [] })
    } finally {
      setAuditing(false)
    }
  }, [project, auditing])

  const scan = useCallback(async () => {
    if (!project || scanning) return
    setScanning(true)
    setError('')
    try {
      setReport(await window.ventriee.complianceScan(project.id))
    } catch (e) {
      setError(cleanError(e))
    } finally {
      setScanning(false)
    }
  }, [project, scanning])

  useEffect(() => {
    if (project) void scan()
    // Screen once when the panel opens; the button re-runs it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id])

  const findings = report ? [...report.findings].sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)) : []
  const shown = severity === 'all' ? findings : findings.filter((f) => f.severity === severity)
  const place = report ? jurisdictionLabel(report.jurisdiction) : ''
  const current = isJurisdiction(project?.jurisdiction) ? project.jurisdiction : ''

  return (
    <Modal title="Compliance Review" subtitle={project ? `Risk screen of ${project.name}. Not legal advice; nothing is changed.` : 'Open a project to screen it.'} onClose={onClose} wide>
      {!project ? <p className="dim text-sm">Select a project first.</p> : (
        <>
          <div className="resources-toolbar">
            <button className="btn primary" onClick={() => void scan()} disabled={scanning}>{scanning ? 'Screening…' : 'Screen again'}</button>
            <button className="btn" onClick={() => void audit()} disabled={auditing}>{auditing ? 'Auditing…' : 'Audit rendered page'}</button>
            <label className="dim text-xs" htmlFor="compliance-jurisdiction">Where you sell</label>
            <select
              id="compliance-jurisdiction"
              className="select"
              value={current}
              disabled={scanning}
              onChange={async (e) => {
                const next = e.target.value
                const saved = await window.ventriee.updateProject(project.id, { jurisdiction: next || null }).then(() => true).catch((err) => { setError(cleanError(err)); return false })
                if (saved) await scan()
              }}
            >
              <option value="">Not set</option>
              {JURISDICTIONS.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}
            </select>
            {report ? (
              <div className="seg" role="group" aria-label="Filter by severity">
                <button className={severity === 'all' ? 'on' : ''} onClick={() => setSeverity('all')}>All {findings.length}</button>
                {SEVERITY_ORDER.filter((s) => report.summary[s] > 0).map((s) => (
                  <button key={s} className={severity === s ? 'on' : ''} onClick={() => setSeverity(s)} style={{ color: STATE_COLOR[s] }}>{s} {report.summary[s]}</button>
                ))}
              </div>
            ) : null}
          </div>
          {error ? <div className="text-sm" style={{ color: 'var(--err)', padding: '8px 0' }}>{error}</div> : null}
          {scanning && !report ? <div className="dim text-sm" style={{ padding: '16px 0' }}>Reading the project for licences, data collection, third-party assets, payment terms and claims…</div> : null}
          {report ? (
            <>
              <p className="dim text-xs" style={{ margin: '8px 0' }}>
                {report.files} files read{report.truncated ? ' (cap reached, report is partial)' : ''}. Areas checked: {report.areasChecked.join(', ')}.
              </p>
              {findings.length === 0 ? (
                <p className="text-sm" style={{ padding: '8px 0' }}>
                  These checks found nothing to flag. That is not a compliance claim; see the limits below.
                </p>
              ) : (
                <div className="security-list">
                  {shown.map((f) => <Item key={f.id} finding={f} />)}
                </div>
              )}
              {report.notApplicable.length ? (
                <details style={{ marginTop: 12 }}>
                  <summary className="dim text-xs" style={{ cursor: 'pointer' }}>
                    {report.notApplicable.length} finding{report.notApplicable.length === 1 ? '' : 's'} not applicable where you operate
                    {place ? ` (${place})` : ''}. Shown, not deleted.
                  </summary>
                  <div className="security-list" style={{ marginTop: 8 }}>
                    {report.notApplicable.map((f) => <Item key={f.id} finding={f} />)}
                  </div>
                </details>
              ) : null}
              <div className="dim text-xs" style={{ marginTop: 12 }}>
                {report.limits.map((l) => <div key={l}>· {l}</div>)}
              </div>
              <div style={{ marginTop: 16 }}>
                <div className="dim text-xs" style={{ marginBottom: 4 }}>Rendered page (runtime only)</div>
                {!a11y ? (
                  <p className="dim text-xs" style={{ margin: 0 }}>Not audited this time. The source screen above cannot see elements JavaScript adds, or the colours the browser paints.</p>
                ) : !a11y.ran ? (
                  <p className="text-xs" style={{ margin: 0 }}>{a11y.reason}</p>
                ) : (
                  <>
                    <p className="dim text-xs" style={{ margin: '4px 0' }}>
                      {a11y.summary.total === 0 ? 'These checks found nothing on the rendered page.' : `${a11y.summary.total} finding${a11y.summary.total === 1 ? '' : 's'} on the rendered page.`}{' '}
                      {a11y.elements} elements walked; contrast measured on {a11y.contrast.measured}
                      {a11y.contrast.unmeasured ? `, not measurable on ${a11y.contrast.unmeasured}` : ''}.
                    </p>
                    {a11y.findings.length ? <div className="security-list">{a11y.findings.map((f) => <A11yItem key={f.id} finding={f} />)}</div> : null}
                    <div className="dim text-xs" style={{ marginTop: 8 }}>
                      {a11y.limits.map((l) => <div key={l}>· {l}</div>)}
                    </div>
                  </>
                )}
              </div>
            </>
          ) : null}
        </>
      )}
    </Modal>
  )
}

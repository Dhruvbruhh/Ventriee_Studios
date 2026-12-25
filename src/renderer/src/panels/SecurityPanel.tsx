import { useCallback, useEffect, useState } from 'react'
import { FindingCard, Modal, SeverityFilter } from '../shell'
import { cleanError, useStore } from '../store'
import AIRedact from '../components/kokonutui/ai-redact'
import { Spoiler } from '../components/kokonutui/spoiler-text'
import { bySeverity, type SecurityReport } from '../../../shared/security'

/** A value that reads like a secret: the name says so, or it is long. */
const secretLike = (v: string) => /key|secret|token|password|passwd|sk_|ghp_|-----BEGIN/i.test(v) || v.length > 40

/** Read-only security report over the active project. Nothing is fixed automatically. */
export function SecurityPanel({ onClose }: { onClose: () => void }) {
  const snapshot = useStore((s) => s.snapshot)
  const project = snapshot?.projects.find((p) => p.id === snapshot.activeProjectId) ?? null
  const [report, setReport] = useState<SecurityReport | null>(null)
  const [error, setError] = useState('')
  const [scanning, setScanning] = useState(false)
  const [severity, setSeverity] = useState<string>('all')

  const scan = useCallback(async () => {
    if (!project || scanning) return
    setScanning(true)
    setError('')
    try {
      setReport(await window.ventriee.securityScan(project.id))
    } catch (e) {
      setError(cleanError(e))
    } finally {
      setScanning(false)
    }
  }, [project, scanning])

  useEffect(() => {
    if (project) void scan()
    // Scan once when the panel opens for a project; the button re-runs it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id])

  const findings = report ? bySeverity(report.findings) : []
  const shown = severity === 'all' ? findings : findings.filter((f) => f.severity === severity)

  return (
    <Modal title="Security" subtitle={project ? `Read-only scan of ${project.name}. Nothing is changed or fixed automatically.` : 'Open a project to scan it.'} onClose={onClose} wide actions={project ? <button className="btn primary" onClick={() => void scan()} disabled={scanning}>{scanning ? 'Scanning…' : 'Scan again'}</button> : null}>
      {!project ? <p className="dim text-sm">Select a project first.</p> : (
        <>
          <div className="resources-toolbar">
            {report ? (
              <SeverityFilter value={severity} summary={report.summary} total={findings.length} onChange={setSeverity} />
            ) : null}
          </div>
          {error ? <div className="text-sm" style={{ color: 'var(--err)', padding: '8px 0' }}>{error}</div> : null}
          {scanning && !report ? <div className="dim text-sm" style={{ padding: '16px 0' }}>Walking the project, checking secrets, patterns and dependencies…</div> : null}
          {report && shown.length && secretLike(shown[0].evidence) ? (
            <AIRedact
              className="space-below max-w-none"
              title="Scrub a finding"
              defaultValue={shown[0].evidence}
              names={[]}
              respond={() => 'Masked on this machine. The secret never leaves; only the placeholder is shown to a model.'}
            />
          ) : null}
          {report ? (
            <>
              <p className="dim text-xs" style={{ margin: '8px 0' }}>
                {report.files} {report.files === 1 ? 'file' : 'files'} scanned{report.truncated ? ' (cap reached, report is partial)' : ''}. Ran: {report.tools.map((t) => `${t.tool} (${t.status})`).join(', ')}.
              </p>
              {findings.length === 0 ? (
                <p className="text-sm" style={{ padding: '8px 0' }}>
                  These checks found nothing. That is not proof the project is secure — see the limits below.
                </p>
              ) : (
                <div className="security-list">
                  {shown.map((f) => (
                    <FindingCard
                      key={f.id}
                      severity={f.severity}
                      title={f.title}
                      meta={f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : ''}
                      evidence={secretLike(f.evidence) ? undefined : f.evidence}
                    >
                      {secretLike(f.evidence) ? (
                        <div className="text-xs" style={{ marginTop: 4 }}>
                          <span className="dim">Evidence:</span> <Spoiler>{f.evidence}</Spoiler>
                        </div>
                      ) : null}
                      <div className="text-xs" style={{ marginTop: 4 }}><strong>Impact:</strong> {f.impact}</div>
                      <div className="text-xs"><strong>Fix:</strong> {f.fix}</div>
                    </FindingCard>
                  ))}
                </div>
              )}
              <div className="dim text-xs" style={{ marginTop: 12 }}>
                {report.limits.map((l) => <div key={l}>· {l}</div>)}
              </div>
            </>
          ) : null}
        </>
      )}
    </Modal>
  )
}

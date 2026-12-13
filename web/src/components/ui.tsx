// Small reusable UI kit. Plain elements + the design-system classes in index.css.
import { useEffect, useRef, useState, type ReactNode } from 'react'

export function Button(
  { children, variant = 'default', size, ...rest }:
  { children: ReactNode; variant?: 'default' | 'primary' | 'danger' | 'ghost'; size?: 'sm' } &
  React.ButtonHTMLAttributes<HTMLButtonElement>,
) {
  const cls = ['btn', variant !== 'default' && `btn-${variant}`, size === 'sm' && 'btn-sm'].filter(Boolean).join(' ')
  return <button className={cls} {...rest}>{children}</button>
}

export function Card({ children, pad = true, className = '', style }: { children: ReactNode; pad?: boolean; className?: string; style?: React.CSSProperties }) {
  return <div className={`card ${pad ? 'card-pad' : ''} ${className}`} style={style}>{children}</div>
}

export function Stat({ label, value, danger }: { label: string; value: number | string; danger?: boolean }) {
  return (
    <Card className="stat">
      <div className="stat-label">{label}</div>
      <div className={`stat-value ${danger && value ? 'danger' : ''}`}>{value}</div>
    </Card>
  )
}

export function Badge({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'accent' | 'ok' | 'warn' | 'danger' }) {
  return <span className={`badge ${tone}`}>{children}</span>
}

export function Spinner() {
  return <div className="center"><div className="spinner" role="status" aria-label="Loading" /></div>
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="state">
      <h3>{title}</h3>
      {hint && <p>{hint}</p>}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state error">
      <h3>Something went wrong</h3>
      <p>{message}</p>
      {onRetry && <div style={{ marginTop: 14 }}><Button onClick={onRetry}>Try again</Button></div>}
    </div>
  )
}

/** A visible label that also names its control, because it wraps it. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span className="field-label">{label}</span>{children}</label>
}

/**
 * Keep keyboard focus inside a dialog, close it on Escape, and hand focus back
 * to whatever opened it. Attach the returned ref to the dialog element.
 */
export function useDialogFocus(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  // Read on first render: an autoFocus field takes the focus before effects run.
  const [previous] = useState(() => document.activeElement as HTMLElement | null)

  const autoFocused = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const node = ref.current
    if (node?.contains(document.activeElement)) autoFocused.current = document.activeElement as HTMLElement
    const focusables = () => Array.from(
      node?.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])') ?? [],
    ).filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null)

    const frame = requestAnimationFrame(() => {
      const preferred = node?.querySelector<HTMLElement>('input, select, textarea')
      ;(autoFocused.current ?? preferred ?? focusables()[0] ?? node)?.focus()
    })

    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current(); return }
      if (e.key !== 'Tab' || !node) return
      const els = focusables()
      if (els.length === 0) { e.preventDefault(); node.focus(); return }
      const first = els[0]
      const last = els[els.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }

    document.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', onKey)
      previous?.focus?.()
    }
  }, [previous])

  return ref
}

export function Modal({ title, onClose, children, footer, wide }: {
  title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean
}) {
  const ref = useDialogFocus(onClose)
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div ref={ref} className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}
        tabIndex={-1} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close">✕</Button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

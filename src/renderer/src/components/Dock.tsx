import { Fragment, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

// A glass dock, after Vengeance UI's GlassDock (MIT), in plain CSS: icons lift on hover and one
// label glides above whichever icon you point at or focus.
export interface DockItem { id: string; label: string; icon: ReactNode; active: boolean; onSelect: () => void; extra?: ReactNode; divider?: boolean }

export function Dock({ items, label }: { items: DockItem[]; label: string }) {
  const [tip, setTip] = useState<{ x: number; text: string } | null>(null)
  const bar = useRef<HTMLDivElement>(null)
  const show = (el: HTMLElement, text: string) => setTip({ x: el.offsetLeft + el.offsetWidth / 2, text })
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length
    event.preventDefault(); buttons[next]?.focus(); buttons[next]?.click()
  }
  return (
    <div ref={bar} className="dock" role="tablist" aria-label={label} onKeyDown={keys} onMouseLeave={() => setTip(null)}>
      <span className={`dock-tip${tip ? ' show' : ''}`} style={{ transform: `translateX(calc(${tip?.x ?? 0}px - 50%))` }} aria-hidden>{tip?.text}</span>
      {items.map((item) => (<Fragment key={item.id}>
        {item.divider ? <span className="dock-divider" aria-hidden /> : null}
        <button role="tab" aria-selected={item.active} aria-label={item.label} className={`dock-item${item.active ? ' on' : ''}`}
          onClick={item.onSelect} onMouseEnter={(e) => show(e.currentTarget, item.label)} onFocus={(e) => show(e.currentTarget, item.label)} onBlur={() => setTip(null)}>
          {item.icon}{item.extra}
        </button>
      </Fragment>))}
    </div>
  )
}

// Minimal Tailwind button, local equivalent of the shadcn/ui button the
// KokonutUI components import. The brand buttons live in components/ui.tsx.
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/utils'

type Variant = 'default' | 'ghost' | 'primary' | 'danger'

const variants: Record<Variant, string> = {
  default:
    'bg-zinc-100 text-zinc-900 hover:bg-zinc-200 dark:bg-white/[0.08] dark:text-zinc-100 dark:hover:bg-white/[0.14]',
  ghost:
    'bg-transparent text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/[0.08]',
  primary: 'bg-violet-600 text-white hover:bg-violet-500',
  danger: 'bg-rose-600 text-white hover:bg-rose-500',
}

export function Button({
  children,
  variant = 'default',
  className,
  type,
  ...props
}: { children: ReactNode; variant?: Variant; className?: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type ?? 'button'}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-violet-500/50 disabled:pointer-events-none disabled:opacity-50',
        variants[variant],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

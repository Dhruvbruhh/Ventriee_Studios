import { useState } from 'react'
import { resetPassword, signIn } from '../lib/api'
import { surface } from '../lib/surface'
import { SkyGradient } from '../components/studio/SkyGradient'
import { MatrixRain } from '../components/studio/MatrixRain'
import { LiquidGlassCard } from '../components/kokonut/liquid-glass-card'

/** Email + password sign-in against the same Supabase users as the desktop app. */
export function SignIn() {
  const [mode, setMode] = useState<'signin' | 'forgot'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const subtitle = surface === 'dashboard' ? 'Agency dashboard' : 'Workspace'

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (mode === 'forgot') {
        await resetPassword(email)
        setSent(true)
      } else {
        await signIn(email.trim(), password)
        // onAuthStateChange in App picks up the new session.
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed')
    } finally {
      setBusy(false)
    }
  }

  const field =
    'rounded-xl border border-white/70 bg-white/55 px-4 py-2.5 text-sm text-[#241a33] placeholder:text-[#241a33]/35 outline-none transition focus:border-[#7e57d0] focus:ring-2 focus:ring-[#7e57d0]/25'
  const pill =
    'w-full rounded-full border border-white/70 bg-white/55 px-4 py-2 text-sm font-medium text-[#241a33] transition hover:bg-white/75'

  return (
    <div className="relative min-h-screen overflow-hidden text-[#241a33] [--accent:#7e57d0] [--text:#241a33]">
      {/* Same blossom sky + matrix rain as the desktop app's sign-in. */}
      <SkyGradient />
      <MatrixRain />

      <div className="relative z-10 mx-auto grid min-h-screen w-full max-w-6xl items-center gap-12 px-6 py-16 lg:grid-cols-[1fr_440px]">
        <div className="max-w-xl">
          <div className="flex items-center gap-3">
            <img src="/logo.png" alt="Ventriee" className="h-11 w-11 rounded-xl shadow-[0_6px_18px_rgba(80,40,110,0.25)]" />
            <span className="text-lg font-semibold tracking-tight">Ventriee</span>
          </div>
          <h1 className="mt-16 text-5xl font-semibold leading-[1.05] tracking-[-0.05em] lg:text-[66px]">
            Ideas become
            <br />
            <span className="text-[#734bcb]">real work.</span>
          </h1>
          <p className="mt-6 max-w-md text-[15px] leading-[1.8] text-[#241a33]/75">
            Plan your next project, bring your agents together, and build in a
            workspace on your computer.
          </p>
          <p className="mt-16 max-w-sm text-xs leading-relaxed text-[#241a33]/55">
            Your project files stay on this device. Supabase manages sign-in.
          </p>
        </div>

        <LiquidGlassCard className="w-full rounded-[24px] border border-white/70 bg-white/45 dark:border-white/70 dark:bg-white/45 p-8 shadow-[0_30px_80px_-30px_rgba(80,40,110,0.45),inset_0_1px_0_rgba(255,255,255,0.8)] backdrop-blur-2xl backdrop-saturate-150">
          <div className="mb-6">
            <h2 className="text-[23px] font-semibold tracking-[-0.03em]">Sign in to your studio</h2>
            <p className="mt-1 text-sm text-[#241a33]/60">{subtitle}</p>
          </div>

          <form onSubmit={submit} className="flex flex-col gap-3.5">
            {sent ? (
              <p className="text-sm leading-relaxed text-[#241a33]/75">
                If that email has an account, a reset link is on its way. Check your inbox,
                then{' '}
                <button type="button" className="font-medium text-[#734bcb] underline underline-offset-2" onClick={() => { setMode('signin'); setSent(false) }}>
                  sign in
                </button>
                .
              </p>
            ) : (
              <>
                {error && (
                  <div role="alert" className="rounded-xl border border-rose-300/60 bg-rose-50/70 px-3.5 py-2.5 text-sm text-rose-700">
                    {error}
                  </div>
                )}

                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  Email
                  <input type="email" autoComplete="email" value={email} required onChange={(e) => setEmail(e.target.value)} className={field} />
                </label>

                {mode === 'signin' && (
                  <label className="flex flex-col gap-1.5 text-sm font-medium">
                    Password
                    <input type="password" autoComplete="current-password" value={password} required onChange={(e) => setPassword(e.target.value)} className={field} />
                  </label>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="mt-1 w-full rounded-full bg-gradient-to-b from-[#7e57d0] to-[#5f3db3] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_10px_24px_-10px_rgba(95,61,179,0.8),inset_0_1px_0_rgba(255,255,255,0.25)] transition hover:brightness-110 disabled:opacity-60"
                >
                  {busy ? (mode === 'forgot' ? 'Sending…' : 'Signing in…') : mode === 'forgot' ? 'Send reset link' : 'Sign in'}
                </button>

                {mode === 'forgot' ? (
                  <button type="button" className={pill} onClick={() => { setMode('signin'); setError(null) }}>Back to sign in</button>
                ) : (
                  <button type="button" className={pill} onClick={() => { setMode('forgot'); setError(null) }}>Forgot password?</button>
                )}
              </>
            )}
          </form>

          {!sent && mode === 'signin' && (
            <p className="mt-5 text-center text-xs text-[#241a33]/55">Same account as the Ventriee desktop app.</p>
          )}
        </LiquidGlassCard>
      </div>
    </div>
  )
}

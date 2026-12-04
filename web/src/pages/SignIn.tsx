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

  return (
    <div className="studio-auth relative min-h-screen overflow-hidden">
      {/* Same blossom sky + matrix rain as the desktop app's sign-in. */}
      <SkyGradient />
      <MatrixRain />

      <div className="relative z-10 mx-auto grid min-h-screen w-full max-w-6xl items-center gap-12 px-6 py-16 lg:grid-cols-[1fr_440px]">
        <div className="max-w-xl">
          <div className="flex items-center gap-3">
            <img src="/logo.png" alt="Ventriee" className="auth-mark h-11 w-11 rounded-xl" />
            <span className="text-lg font-semibold tracking-tight">Ventriee</span>
          </div>
          <h1 className="mt-16 text-5xl font-semibold leading-[1.05] tracking-[-0.05em] lg:text-[66px]">
            Ideas become
            <br />
            <span className="auth-accent">real work.</span>
          </h1>
          <p className="auth-lede mt-6 max-w-md text-[15px] leading-[1.8]">
            Plan your next project, bring your agents together, and build in a
            workspace on your computer.
          </p>
          <p className="auth-note mt-16 max-w-sm text-xs leading-relaxed">
            Your project files stay on this device. Supabase manages sign-in.
          </p>
        </div>

        <LiquidGlassCard className="auth-card w-full rounded-[24px] p-8">
          <div className="mb-6">
            <h2 className="text-[23px] font-semibold tracking-[-0.03em]">Sign in to your studio</h2>
            <p className="auth-note mt-1 text-sm">{subtitle}</p>
          </div>

          <form onSubmit={submit} className="flex flex-col gap-3.5">
            {sent ? (
              <p className="auth-lede text-sm leading-relaxed">
                If that email has an account, a reset link is on its way. Check your inbox,
                then{' '}
                <button type="button" className="auth-link font-medium underline underline-offset-2" onClick={() => { setMode('signin'); setSent(false) }}>
                  sign in
                </button>
                .
              </p>
            ) : (
              <>
                {error && (
                  <div role="alert" className="auth-alert rounded-xl px-3.5 py-2.5 text-sm">
                    {error}
                  </div>
                )}

                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  Email
                  <input type="email" autoComplete="email" value={email} required onChange={(e) => setEmail(e.target.value)} className="auth-field rounded-xl px-4 py-2.5 text-sm outline-none transition" />
                </label>

                {mode === 'signin' && (
                  <label className="flex flex-col gap-1.5 text-sm font-medium">
                    Password
                    <input type="password" autoComplete="current-password" value={password} required onChange={(e) => setPassword(e.target.value)} className="auth-field rounded-xl px-4 py-2.5 text-sm outline-none transition" />
                  </label>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="auth-primary mt-1 w-full rounded-full px-4 py-2.5 text-sm font-semibold transition disabled:opacity-60"
                >
                  {busy ? (mode === 'forgot' ? 'Sending…' : 'Signing in…') : mode === 'forgot' ? 'Send reset link' : 'Sign in'}
                </button>

                {mode === 'forgot' ? (
                  <button type="button" className="auth-pill w-full rounded-full px-4 py-2 text-sm font-medium transition" onClick={() => { setMode('signin'); setError(null) }}>Back to sign in</button>
                ) : (
                  <button type="button" className="auth-pill w-full rounded-full px-4 py-2 text-sm font-medium transition" onClick={() => { setMode('forgot'); setError(null) }}>Forgot password?</button>
                )}
              </>
            )}
          </form>

          {!sent && mode === 'signin' && (
            <p className="auth-note mt-5 text-center text-xs">Same account as the Ventriee desktop app.</p>
          )}
        </LiquidGlassCard>
      </div>
    </div>
  )
}

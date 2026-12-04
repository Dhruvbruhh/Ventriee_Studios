import { useState } from 'react'
import { resetPassword, signIn } from '../lib/api'
import { surface } from '../lib/surface'
import BackgroundPaths from '../components/kokonut/background-paths'
import { LiquidGlassCard } from '../components/kokonut/liquid-glass-card'
import GradientButton from '../components/kokonut/gradient-button'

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
    <div className="relative min-h-screen overflow-hidden bg-[#09070f] text-white">
      {/* Animated violet line field + glow behind everything. */}
      <div className="absolute inset-0" aria-hidden="true">
        <BackgroundPaths count={34} angle={-7} className="absolute inset-0 bg-transparent text-[#8b5cf6]">{null}</BackgroundPaths>
        <div className="absolute inset-0 bg-[radial-gradient(760px_560px_at_50%_-5%,rgba(139,92,246,0.28),transparent_62%)]" />
      </div>

      <div className="relative z-10 mx-auto grid min-h-screen w-full max-w-5xl items-center gap-12 px-6 py-16 lg:grid-cols-2">
        {/* Left column: brand + message */}
        <div className="max-w-md">
          <div className="flex items-center gap-2.5">
            <img src="/logo.png" alt="Ventriee" className="h-8 w-8 rounded-lg" />
            <span className="text-lg font-bold tracking-tight">Ventriee</span>
          </div>
          <h1 className="mt-6 text-5xl font-bold leading-[1.02] tracking-tight lg:text-7xl">
            Ideas become
            <br />
            <span className="bg-gradient-to-r from-[#a78bfa] to-[#8b5cf6] bg-clip-text text-transparent">
              real work.
            </span>
          </h1>
          <p className="mt-4 text-base leading-relaxed text-white/70">
            Plan your next project, bring your agents together, and build in a
            workspace on your computer.
          </p>
          <p className="mt-8 text-xs text-white/40">
            Your project files stay on this device. Supabase manages sign-in.
          </p>
        </div>

        {/* Right column: glass card */}
        <LiquidGlassCard glassEffect className="w-full max-w-md justify-self-center bg-white/[0.04] p-7 backdrop-blur-xl sm:p-8">
          <div className="mb-6">
            <h2 className="text-xl font-semibold tracking-tight">Sign in to your studio</h2>
            <p className="mt-1 text-sm text-white/50">{subtitle}</p>
          </div>

          <form onSubmit={submit} className="flex flex-col gap-4">
            {sent ? (
              <p className="text-sm text-white/70">
                If that email has an account, a reset link is on its way. Check your inbox,
                then{' '}
                <button type="button" className="font-medium text-[#a78bfa] underline underline-offset-2" onClick={() => { setMode('signin'); setSent(false) }}>
                  sign in
                </button>
                .
              </p>
            ) : (
              <>
                {error && (
                  <div className="rounded-lg bg-rose-500/15 px-3.5 py-2.5 text-sm text-rose-300">
                    {error}
                  </div>
                )}

                <label className="flex flex-col gap-1.5 text-sm">
                  <span className="font-medium text-white/60">Email</span>
                  <input
                    type="email"
                    autoComplete="email"
                    value={email}
                    required
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@studio.com"
                    className="rounded-full border border-white/15 bg-white/[0.05] px-4 py-2.5 text-sm text-white placeholder:text-white/30 outline-none transition focus:border-[#8b5cf6] focus:ring-2 focus:ring-[#8b5cf6]/30"
                  />
                </label>

                {mode === 'signin' && (
                  <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-white/60">Password</span>
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      required
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="rounded-full border border-white/15 bg-white/[0.05] px-4 py-2.5 text-sm text-white placeholder:text-white/30 outline-none transition focus:border-[#8b5cf6] focus:ring-2 focus:ring-[#8b5cf6]/30"
                    />
                  </label>
                )}

                <GradientButton type="submit" variant="purple" label={busy ? 'Signing in…' : 'Sign in'} disabled={busy} className="w-full rounded-full">
                  {busy ? (mode === 'forgot' ? 'Sending…' : 'Signing in…') : mode === 'forgot' ? 'Send reset link' : 'Sign in'}
                </GradientButton>
              </>
            )}
          </form>

          {!sent && (
            <div className="mt-6 text-center text-xs text-white/40">
              {mode === 'forgot' ? (
                <button type="button" className="font-medium text-[#a78bfa] underline underline-offset-2" onClick={() => { setMode('signin'); setError(null) }}>
                  Back to sign in
                </button>
              ) : (
                <>
                  <button type="button" className="font-medium text-[#a78bfa] underline underline-offset-2" onClick={() => { setMode('forgot'); setError(null) }}>
                    Forgot password?
                  </button>
                  {' · '}Same account as the Ventriee desktop app.
                </>
              )}
            </div>
          )}
        </LiquidGlassCard>
      </div>
    </div>
  )
}

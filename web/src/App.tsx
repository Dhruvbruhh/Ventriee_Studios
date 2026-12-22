import { lazy, Suspense, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, isConfigured } from './lib/supabase'
import { SessionProvider } from './state/session'
import { ResetPassword } from './pages/ResetPassword'
import { AppLanding } from './pages/Landing'
import { surface } from './lib/surface'
import { DEMO_USER, isDemo } from './lib/demoConfig'

// The workspace and dashboard are separate chunks: visitors to the public
// landing page never download the signed-in app.
const Shell = lazy(() => import('./Shell').then((m) => ({ default: m.Shell })))
const SignIn = lazy(() => import('./pages/SignIn').then((m) => ({ default: m.SignIn })))

function Loading() {
  return <div className="auth-wrap"><div className="spinner" role="status" aria-label="Loading" /></div>
}

export function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  // A recovery link must land on "set a new password", not a silent sign-in.
  const [recovering, setRecovering] = useState(false)
  // Local preview: `?demo=1` in a dev build signs straight into the demo workspace.
  const demo = isDemo()

  useEffect(() => {
    if (demo) { setReady(true); return }
    if (!isConfigured) { setReady(true); return }
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
    })
    return () => sub.subscription.unsubscribe()
  }, [demo])

  if (!demo && !isConfigured) {
    return (
      <div className="auth-wrap">
        <div className="state error" style={{ maxWidth: 440 }}>
          <h3>Not configured</h3>
          <p>Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> in <code>web/.env</code>, then restart. See <code>web/README.md</code>.</p>
        </div>
      </div>
    )
  }
  if (!ready) return <Loading />
  if (demo) {
    return (
      <SessionProvider user={DEMO_USER as unknown as Session['user']} onSignedOut={() => {}}>
        <Suspense fallback={<Loading />}><Shell /></Suspense>
      </SessionProvider>
    )
  }
  if (session && recovering) return <ResetPassword onDone={() => setRecovering(false)} />
  if (!session) {
    return (
      <Suspense fallback={<Loading />}>
        {surface === 'app' ? <AppLanding /> : <SignIn />}
      </Suspense>
    )
  }

  return (
    <SessionProvider user={session.user} onSignedOut={() => setSession(null)}>
      <Suspense fallback={<Loading />}><Shell /></Suspense>
    </SessionProvider>
  )
}

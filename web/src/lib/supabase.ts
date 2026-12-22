import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'

// Public connection values, injected at build time. The publishable/anon key is
// safe in the browser: RLS, not this key, decides what each signed-in user sees.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  || import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined

/** True when the app is configured; the UI shows a setup message otherwise. */
export const isConfigured = Boolean(url && key)

const baseClient = createClient(url ?? 'http://localhost', key ?? 'anon', {
  auth: { persistSession: true, autoRefreshToken: true },
})

// Local demo preview (`?demo=1` in a dev build) swaps in a read-only fake so the
// app renders without any Supabase call. Vite replaces `import.meta.env.DEV`
// with `false` in production, so the dynamic import below (and the whole heavy
// `./demo` module) is tree-shaken out of the shipped bundle.
export const supabase: SupabaseClient =
  import.meta.env.DEV &&
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('demo') === '1'
    ? ((await import('./demo')).createDemoSupabase() as unknown as SupabaseClient)
    : baseClient

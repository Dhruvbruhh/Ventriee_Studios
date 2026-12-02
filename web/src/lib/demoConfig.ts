// Lightweight demo gate + constants. Kept separate from the heavy demo data
// (`demo.ts`) so production builds can tree-shake the data entirely while this
// tiny module stays for the `?demo=1` / DEV guard.
export const DEMO_USER_ID = 'user_demo_owner'
export const DEMO_ORG_ID = 'org_vriee'

/** A fake signed-in user, shaped like a Supabase `User` for the session context. */
export const DEMO_USER = {
  id: DEMO_USER_ID,
  email: 'dhruv@ventriee.in',
  app_metadata: {},
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
  created_at: '2025-01-01T00:00:00Z',
} as const

/** True only in dev when the URL asks for `?demo=1`. Guarded by DEV for prod-strip. */
export function isDemo(): boolean {
  return (
    import.meta.env.DEV &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('demo') === '1'
  )
}

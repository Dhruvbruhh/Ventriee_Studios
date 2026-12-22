// Edge Function: checks every client website once and records the result in
// uptime_checks. The database calls it every hour (migration 0016). Service role
// only: the public key must not be able to start checks.
// Deploy: supabase functions deploy check-uptime
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'

/** A site that answers but refuses a bot (401, 403, 429) is up. */
async function ping(url: string): Promise<{ ok: boolean; response_ms: number }> {
  const start = Date.now()
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'uptime-check' } })
    await res.body?.cancel()
    return { ok: res.ok || [401, 403, 429].includes(res.status), response_ms: Date.now() - start }
  } catch {
    return { ok: false, response_ms: Date.now() - start }
  }
}

Deno.serve(async (req) => {
  // verify_jwt is on, so the gateway has already checked this JWT's signature.
  const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '')
  if (jwtRole(bearer) !== 'service_role') return new Response('Service key required', { status: 401 })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, bearer, { auth: { autoRefreshToken: false, persistSession: false } })
  const { data, error } = await admin.from('companies').select('id, org_id, website').neq('website', '').not('org_id', 'is', null).limit(100)
  if (error) { console.error('check-uptime read', error.message); return new Response('Read failed', { status: 500 }) }

  const rows = await Promise.all((data ?? []).map(async (c) => {
    const url = /^https?:\/\//i.test(c.website) ? c.website : `https://${c.website}`
    let result = await ping(url)
    if (!result.ok) result = await ping(url) // one blip is not an outage
    return { org_id: c.org_id, company_id: c.id, ...result }
  }))
  if (rows.length) {
    const { error: failed } = await admin.from('uptime_checks').insert(rows)
    if (failed) { console.error('check-uptime write', failed.message); return new Response('Write failed', { status: 500 }) }
  }
  return new Response(JSON.stringify({ checked: rows.length, down: rows.filter((r) => !r.ok).length }), { headers: { 'Content-Type': 'application/json' } })
})

function jwtRole(token: string): string | null {
  try {
    const part = token.split('.')[1] ?? ''
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))).role ?? null
  } catch {
    return null
  }
}

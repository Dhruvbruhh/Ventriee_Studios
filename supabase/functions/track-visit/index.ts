// Edge Function: records one page view sent by web/public/track.js on a client's site.
// Public by design (visitors have no account), so it runs with verify_jwt off and:
//   * the organization comes from the company row, never from the request;
//   * the browser's Origin must be that company's own website;
//   * one company cannot write more than MAX_PER_MINUTE rows a minute.
// Origin can be forged outside a browser, so treat the numbers as estimates.
// Deploy: supabase functions deploy track-visit (config.toml turns verify_jwt off)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'
import { siteHost, visitRow } from './visit.ts'

const MAX_PER_MINUTE = 120
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const reply = (status: number) => new Response(null, { status })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405)
  const raw = await req.text()
  if (raw.length > 4000) return reply(413)
  let body: Record<string, unknown>
  try { body = JSON.parse(raw) } catch { return reply(400) }
  if (!body || typeof body.company_id !== 'string' || !UUID.test(body.company_id)) return reply(400)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { autoRefreshToken: false, persistSession: false } })
  const { data: company, error } = await admin.from('companies').select('id, org_id, website, domain').eq('id', body.company_id).maybeSingle()
  if (error) { console.error('track-visit lookup', error.message); return reply(500) }
  const origin = siteHost(req.headers.get('origin') ?? '')
  if (!company?.org_id || !origin || origin !== siteHost(company.website || company.domain)) return reply(403)

  const { count } = await admin.from('site_events').select('id', { count: 'exact', head: true })
    .eq('company_id', company.id).gte('created_at', new Date(Date.now() - 60_000).toISOString())
  if ((count ?? 0) >= MAX_PER_MINUTE) return reply(429)

  const { error: failed } = await admin.from('site_events').insert({ org_id: company.org_id, company_id: company.id, ...visitRow(body) })
  if (failed) { console.error('track-visit insert', failed.message); return reply(500) }
  return reply(204)
})

// Edge Function stub: receive a visitor event from the tracking snippet and
// write it to site_events. Uses the service-role key so the anon client can
// POST here without a public insert policy on site_events. NOT deployed yet —
// see web/STATUS.md.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  const body = await req.json().catch(() => null);
  if (!body?.org_id || !body?.company_id) {
    return new Response("org_id and company_id are required", { status: 400 });
  }
  const { error } = await supabase.from("site_events").insert({
    org_id: body.org_id,
    company_id: body.company_id,
    path: String(body.path ?? "").slice(0, 500),
    ref_domain: String(body.ref_domain ?? "").slice(0, 200),
    country: String(body.country ?? "").slice(0, 8),
    device_type: String(body.device_type ?? "").slice(0, 20),
  });
  if (error) return new Response(error.message, { status: 500 });
  return new Response("ok", { status: 200 });
});

// Edge Function stub: periodic uptime checker. Runs on a cron (not configured),
// reads client companies with a website, pings them, and records a row in
// uptime_checks. NOT deployed yet — see web/STATUS.md.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

async function ping(url: string, timeoutMs = 8000): Promise<{ ok: boolean; ms: number }> {
  const start = Date.now();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, redirect: "follow" });
    return { ok: res.ok, ms: Date.now() - start };
  } catch {
    return { ok: false, ms: Date.now() - start };
  } finally {
    clearTimeout(t);
  }
}

Deno.serve(async () => {
  const { data: companies, error } = await supabase
    .from("companies")
    .select("id, org_id, website")
    .neq("website", "")
    .limit(100);
  if (error) return new Response(error.message, { status: 500 });

  const rows = [];
  for (const c of companies ?? []) {
    const url = /^https?:\/\//.test(c.website) ? c.website : `https://${c.website}`;
    const r = await ping(url);
    rows.push({ org_id: c.org_id, company_id: c.id, ok: r.ok, response_ms: r.ms });
  }
  if (rows.length) {
    const { error: ins } = await supabase.from("uptime_checks").insert(rows);
    if (ins) return new Response(ins.message, { status: 500 });
  }
  return new Response("checked " + rows.length, { status: 200 });
});

"use client";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { agents } from "@/lib/agents/core";

export default function Assistant({ orgId, onChange }: { orgId: string; onChange: () => void }) {
  const [runs, setRuns] = useState<any[]>([]);
  const [pending, setPending] = useState<any[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const db = supabase!;
    const [r, a, c, p, o] = await Promise.all([
      db.from("agent_runs").select("*").eq("org_id", orgId).order("created_at", { ascending: false }).limit(20),
      db.from("approvals").select("*").eq("org_id", orgId).eq("status", "pending"),
      db.from("customers").select("id,name").eq("org_id", orgId),
      db.from("products").select("id,name").eq("org_id", orgId),
      db.from("orders").select("id,total_cents,created_at,customers(name),order_items(quantity,products(name))").eq("org_id", orgId).order("created_at", { ascending: false }),
    ]);
    if (r.error || a.error) setMsg((r.error || a.error)!.message);
    setRuns(r.data ?? []); setPending(a.data ?? []);
    setNames(Object.fromEntries([...(c.data ?? []), ...(p.data ?? []), ...((o.data ?? []) as any[]).map(x => ({ id: x.id, name: `for ${x.customers.name}: ${x.order_items.map((i: any) => `${i.quantity} × ${i.products.name}`).join(", ")}, total ${(x.total_cents / 100).toFixed(2)}, ${new Date(x.created_at).toLocaleString()}` }))].map(x => [x.id, x.name])));
  }, [orgId]);
  useEffect(() => { load(); }, [load]);

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form);
    setBusy(true); setMsg("");
    try {
      const { data } = await supabase!.auth.getSession();
      const res = await fetch("/api/agent", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify({ orgId, agent: f.get("agent"), message: f.get("message") }) });
      const json = await res.json();
      if (!res.ok) setMsg(json.error); else { form.reset(); setMsg("Reply received."); }
    } catch { setMsg("Could not reach the assistant. Check your connection."); }
    setBusy(false); load();
  }
  async function decide(id: string, ok: boolean) {
    setBusy(true);
    const { error } = await supabase!.rpc("decide_approval", { p_id: id, p_approve: ok });
    setMsg(error?.message ?? (ok ? "Approved and applied." : "Rejected."));
    setBusy(false); load(); onChange();
  }
  const describe = (a: any) => `${a.kind.replace("_", " ")}: ${Object.entries(a.payload).map(([k, v]) => `${k.replace("_id", "")} ${names[String(v)] ?? v}`).join(", ")}`;

  return <div className="space-y-4">
    <form onSubmit={send} className="space-y-3">
      <select name="agent" className="field" aria-label="Agent"><option value="auto">Automatic (OPRA AI Core)</option>{Object.entries(agents).map(([id, a]) => <option key={id} value={id}>{a.name}</option>)}</select>
      <textarea name="message" className="field" rows={3} maxLength={2000} required aria-label="Message" placeholder="Which products are running low?" />
      <button className="btn" disabled={busy}>{busy ? "Working…" : "Send"}</button>
    </form>
    {msg && <p role="status" className="border-l-2 border-violet-500 pl-3">{msg}</p>}
    {pending.map(a => <div key={a.id} className="border border-violet-500 rounded-md p-3 space-y-2">
      <p className="break-words">Needs your approval. {describe(a)}</p>
      <div className="flex gap-3"><button className="btn" disabled={busy} onClick={() => decide(a.id, true)}>Approve</button><button className="underline" disabled={busy} onClick={() => decide(a.id, false)}>Reject</button></div>
    </div>)}
    {runs.length === 0 && <p className="text-zinc-400">No conversations yet.</p>}
    {runs.map(r => <article key={r.id} className="border-b border-zinc-800 pb-3 whitespace-pre-wrap break-words">
      <p className="text-white">{r.input}</p>
      <p>{r.status === "running" ? "No reply recorded." : r.output}</p>
      <details className="text-sm text-zinc-400"><summary>{r.agent ?? "unrouted"}, {r.status}, {r.tool_calls.length} tool calls</summary>{r.tool_calls.map((t: any) => `${t.tool}: ${t.ok ? "ok" : "failed"}`).join("\n")}</details>
    </article>)}
  </div>;
}

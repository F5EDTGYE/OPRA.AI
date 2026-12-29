"use client";
import { FormEvent, KeyboardEvent, useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { agents } from "@/lib/agents/core";

export default function Assistant({ orgId, onChange }: { orgId: string; onChange: () => void }) {
  const [runs, setRuns] = useState<any[]>([]);
  const [pending, setPending] = useState<any[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [input, setInput] = useState("");
  const [agent, setAgent] = useState("auto");
  const [copiedId, setCopiedId] = useState<string | null>(null);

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
    setRuns(r.data ?? []);
    setPending(a.data ?? []);
    setNames(
      Object.fromEntries(
        [
          ...(c.data ?? []),
          ...(p.data ?? []),
          ...((o.data ?? []) as any[]).map(x => ({
            id: x.id,
            name: `for ${x.customers.name}: ${x.order_items.map((i: any) => `${i.quantity} × ${i.products.name}`).join(", ")}, total ${(x.total_cents / 100).toFixed(2)}, ${new Date(x.created_at).toLocaleString()}`,
          })),
        ].map(x => [x.id, x.name])
      )
    );
  }, [orgId]);

  useEffect(() => {
    load();
  }, [load]);

  async function sendMessage(text: string) {
    const clean = text.trim();
    if (!clean || busy) return;
    setBusy(true);
    setMsg("");
    setInput("");
    try {
      const { data } = await supabase!.auth.getSession();
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${data.session?.access_token}`,
        },
        body: JSON.stringify({ orgId, agent, message: clean }),
      });
      const json = await res.json();
      if (!res.ok) {
        setMsg(json.error);
        setInput(clean);
      }
    } catch {
      setMsg("Could not reach the assistant. Check your connection.");
      setInput(clean);
    }
    setBusy(false);
    load();
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    sendMessage(input);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  }

  async function decide(id: string, ok: boolean) {
    setBusy(true);
    const { error } = await supabase!.rpc("decide_approval", { p_id: id, p_approve: ok });
    setMsg(error?.message ?? (ok ? "Approved and applied." : "Rejected."));
    setBusy(false);
    load();
    onChange();
  }

  function copyText(id: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  }

  const describe = (a: any) =>
    `${a.kind.replace("_", " ")}: ${Object.entries(a.payload)
      .map(([k, v]) => `${k.replace("_id", "")} ${names[String(v)] ?? v}`)
      .join(", ")}`;

  return (
    <div className="space-y-5">
      {/* فرم ارسال هماهنگ با استایل اصلی سایت */}
      <form onSubmit={handleSubmit} className="space-y-3">
        <select
          name="agent"
          value={agent}
          onChange={e => setAgent(e.target.value)}
          className="field"
          aria-label="Agent"
        >
          <option value="auto">Automatic (OPRA AI Core)</option>
          {Object.entries(agents).map(([id, a]) => (
            <option key={id} value={id}>
              {a.name}
            </option>
          ))}
        </select>

        <textarea
          name="message"
          dir="auto"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          className="field leading-relaxed"
          rows={3}
          maxLength={2000}
          required
          aria-label="Message"
          placeholder="Which products are running low?"
        />

        <div className="flex items-center justify-between gap-3">
          <button className="btn" disabled={busy || !input.trim()}>
            {busy ? "Working…" : "Send"}
          </button>
          <span className="text-xs text-zinc-500">
            {busy ? "Checking database..." : "Enter to send"}
          </span>
        </div>
      </form>

      {/* پیام وضعیت یا خطا */}
      {msg && (
        <p role="status" dir="auto" className="border-l-2 border-violet-500 pl-3 text-sm text-zinc-200">
          {msg}
        </p>
      )}

      {/* درخواست‌های نیازمند تایید */}
      {pending.map(a => (
        <div key={a.id} className="border border-violet-500/70 bg-zinc-900/50 rounded-lg p-3.5 space-y-2.5">
          <p dir="auto" className="text-sm text-zinc-100 break-words leading-relaxed">
            Needs your approval. {describe(a)}
          </p>
          <div className="flex gap-3">
            <button className="btn" disabled={busy} onClick={() => decide(a.id, true)}>
              Approve
            </button>
            <button className="text-sm text-zinc-400 hover:text-white underline" disabled={busy} onClick={() => decide(a.id, false)}>
              Reject
            </button>
          </div>
        </div>
      ))}

      {/* تاریخچه چت تمیز، منظم و هماهنگ */}
      {runs.length === 0 && (
        <p className="text-sm text-zinc-400">No conversations yet.</p>
      )}

      <div className="space-y-4">
        {runs.map(r => (
          <article key={r.id} className="border border-zinc-800 bg-zinc-900/30 rounded-lg p-3.5 space-y-3">
            {/* پیام کاربر */}
            <div className="flex justify-end">
              <div
                dir="auto"
                className="bg-violet-600/20 border border-violet-500/40 text-white text-sm px-3.5 py-2 rounded-lg max-w-[88%] whitespace-pre-wrap break-words leading-relaxed"
              >
                {r.input}
              </div>
            </div>

            {/* پاسخ دستیار */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span className="font-medium text-violet-400">
                  OPRA AI • {r.agent ?? "core"}
                </span>
                {r.status !== "running" && r.output && (
                  <button
                    type="button"
                    onClick={() => copyText(r.id, r.output)}
                    className="text-zinc-400 hover:text-white transition-colors"
                  >
                    {copiedId === r.id ? "Copied ✓" : "Copy"}
                  </button>
                )}
              </div>

              <div
                dir="auto"
                className={`text-sm whitespace-pre-wrap break-words leading-7 ${
                  r.status === "error" ? "text-red-400" : "text-zinc-200"
                }`}
              >
                {r.status === "running" ? "No reply recorded." : r.output}
              </div>

              <details className="text-xs text-zinc-500 pt-1 border-t border-zinc-800/70">
                <summary className="cursor-pointer hover:text-zinc-300">
                  {r.status}, {r.tool_calls?.length ?? 0} tool calls
                </summary>
                {r.tool_calls?.length > 0 && (
                  <div className="mt-1.5 space-y-0.5 font-mono text-[11px] text-zinc-400">
                    {r.tool_calls.map((t: any, idx: number) => (
                      <div key={idx}>
                        {t.tool}: {t.ok ? "ok" : "failed"}
                      </div>
                    ))}
                  </div>
                )}
              </details>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}


"use client";
import { FormEvent, KeyboardEvent, useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { agents } from "@/lib/agents/core";

function formatReply(text: string) {
  return text.split("\n").map((line, i) => {
    const cleanLine = line.replace(/^\s*[-*]\s+/, "• ");
    const parts = cleanLine.split(/(\*\*.*?\*\*)/g);
    return (
      <div key={i} className={cleanLine.trim() === "" ? "h-2" : ""}>
        {parts.map((part, j) => {
          if (part.startsWith("**") && part.endsWith("**")) {
            return (
              <strong key={j} className="font-semibold text-white">
                {part.slice(2, -2)}
              </strong>
            );
          }
          return <span key={j}>{part.replace(/\*/g, "")}</span>;
        })}
      </div>
    );
  });
}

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
    navigator.clipboard.writeText(text.replace(/\*\*/g, ""));
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  }

  const describe = (a: any) =>
    `${a.kind.replace("_", " ")}: ${Object.entries(a.payload)
      .map(([k, v]) => `${k.replace("_id", "")} ${names[String(v)] ?? v}`)
      .join(", ")}`;
    return (
    <div className="space-y-6" style={{ fontFamily: "'Vazirmatn', system-ui, -apple-system, sans-serif" }}>
      <style>{`
        @import url('https://googleapis.com');
        @keyframes msgSlideIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes dotWave {
          0%, 60%, 100% { transform: translateY(0); opacity: 0.35; }
          30% { transform: translateY(-4px); opacity: 1; }
        }
        .animate-msg-in {
          animation: msgSlideIn 0.35s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        .dot-1 { animation: dotWave 1.2s infinite ease-in-out 0s; }
        .dot-2 { animation: dotWave 1.2s infinite ease-in-out 0.2s; }
        .dot-3 { animation: dotWave 1.2s infinite ease-in-out 0.4s; }
      `}</style>

      <form onSubmit={handleSubmit} className="space-y-3">
        <select
          name="agent"
          value={agent}
          onChange={e => setAgent(e.target.value)}
          className="field transition-colors"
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
          className="field leading-relaxed transition-all"
          rows={3}
          maxLength={2000}
          required
          aria-label="Message"
          placeholder="Which products are running low?"
        />

        <div className="flex items-center justify-between gap-3">
          <button
            className="btn transition-transform active:scale-95"
            disabled={busy || !input.trim()}
          >
            {busy ? "Thinking…" : "Send"}
          </button>

          {busy ? (
            <div className="flex items-center gap-2 text-xs text-violet-400">
              <span className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-violet-400 dot-1" />
                <span className="w-1.5 h-1.5 rounded-full bg-violet-400 dot-2" />
                <span className="w-1.5 h-1.5 rounded-full bg-violet-400 dot-3" />
              </span>
              <span>Thinking…</span>
            </div>
          ) : (
            <span className="text-xs text-zinc-500">Enter to send</span>
          )}
        </div>
      </form>

      {msg && (
        <p role="status" dir="auto" className="animate-msg-in border-l-2 border-violet-500 pl-3 text-sm text-zinc-200">
          {msg}
        </p>
      )}

      {pending.map(a => (
        <div key={a.id} className="animate-msg-in border border-violet-500/70 rounded-lg p-3.5 space-y-2.5">
          <p dir="auto" className="text-sm text-zinc-100 break-words leading-relaxed">
            Needs your approval. {describe(a)}
          </p>
          <div className="flex gap-3">
            <button className="btn transition-transform active:scale-95" disabled={busy} onClick={() => decide(a.id, true)}>
              Approve
            </button>
            <button className="text-sm text-zinc-400 hover:text-white underline transition-colors" disabled={busy} onClick={() => decide(a.id, false)}>
              Reject
            </button>
          </div>
        </div>
      ))}

      {busy && (
        <div className="animate-msg-in py-3 flex items-center gap-3 text-sm text-zinc-300">
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-violet-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-violet-500" />
          </span>
          <span className="text-violet-300 font-medium">OPRA AI</span>
          <span className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 dot-1" />
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 dot-2" />
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 dot-3" />
          </span>
        </div>
      )}

      {runs.length === 0 && !busy && (
        <p className="text-sm text-zinc-400">No conversations yet.</p>
      )}

      <div className="divide-y divide-zinc-800/70">
        {runs.map(r => (
          <article key={r.id} className="animate-msg-in py-5 first:pt-2 space-y-3">
            <div className="flex justify-end">
              <div
                dir="auto"
                className="bg-violet-600/25 text-white text-sm px-4 py-2.5 rounded-2xl rounded-tr-sm max-w-[85%] whitespace-pre-wrap break-words leading-relaxed"
              >
                {r.input}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-violet-500 animate-pulse" />
                  <span className="font-medium text-violet-400">
                    OPRA AI • {r.agent ?? "core"}
                  </span>
                </div>
                {r.status !== "running" && r.output && (
                  <button
                    type="button"
                    onClick={() => copyText(r.id, r.output)}
                    className="text-zinc-500 hover:text-white transition-colors"
                  >
                    {copiedId === r.id ? "Copied ✓" : "Copy"}
                  </button>
                )}
              </div>

              <div
                dir="auto"
                className={`text-sm break-words leading-7 ${
                  r.status === "error" ? "text-red-400" : "text-zinc-200"
                }`}
              >
                {r.status === "running" ? "Thinking…" : formatReply(r.output ?? "")}
              </div>

              <details className="text-xs text-zinc-500 pt-1">
                <summary className="cursor-pointer hover:text-zinc-300">
                  {r.status}, {r.tool_calls?.length ?? 0} tool calls
                </summary>
                {r.tool_calls?.length > 0 && (
                  <div className="mt-1 space-y-0.5 font-mono text-[11px] text-zinc-400">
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

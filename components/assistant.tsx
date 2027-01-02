"use client";

import { useState, useEffect, useRef, useCallback, type FormEvent, type KeyboardEvent } from "react";
import { supabase } from "@/lib/supabase";
import { agents } from "@/lib/agents/core";

const AGENT_INFO: Record<string, { tag: string; desc: string }> = {
  auto: { tag: "CORE", desc: "Automatically routes to the best agent" },
  support: { tag: "SUPPORT", desc: "Customer inquiries, orders, and product details" },
  sales: { tag: "SALES", desc: "Revenue analytics, trends, and sales reports" },
  inventory: { tag: "STOCK", desc: "Stock levels, low inventory alerts, and restocking" },
  ops: { tag: "OPS", desc: "Approvals and step-by-step operational workflows" },
};

const QUICK_PROMPTS = [
  { id: "sales", label: "sales today", query: "What were today's sales?" },
  { id: "inventory", label: "low inventory", query: "Which products are running low?" },
];

function formatReply(text: string) {
  return text.split("\n").map((line, i) => {
    const cleanLine = line.replace(/^\s*[-*]\s+/, "• ");
    const parts = cleanLine.split(/(\*\*.*?\*\*)/g);
    return (
      <div key={i} className={cleanLine.trim() === "" ? "h-2" : "mb-1.5 last:mb-0"}>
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [atTop, setAtTop] = useState(true);

  const menuRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onScroll() {
      setAtTop(window.scrollY < 40);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input]);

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
    setRuns((r.data ?? []).slice().reverse());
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

  useEffect(() => {
    if (runs.length > 0 || busy) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [runs.length, busy]);
    async function sendMessage(text: string) {
    const clean = text.trim();
    if (!clean || busy) return;
    setBusy(true);
    setMsg("");
    setInput("");

    const tempId = `temp-${Date.now()}`;
    setRuns(prev => [
      ...prev,
      { id: tempId, input: clean, output: "", agent: agent === "auto" ? "core" : agent, status: "streaming", tool_calls: [] },
    ]);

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

      if (!res.ok || !res.body) {
        const json = await res.json().catch(() => ({}));
        setMsg(json.error || "Could not reach the assistant.");
        setRuns(prev => prev.filter(r => r.id !== tempId));
        setInput(clean);
        setBusy(false);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const ev of events) {
          if (!ev.startsWith("data: ")) continue;
          const payload = JSON.parse(ev.slice(6));

          if (payload.type === "meta") {
            setRuns(prev => prev.map(r => (r.id === tempId ? { ...r, agent: payload.agent } : r)));
          } else if (payload.type === "delta") {
            setRuns(prev =>
              prev.map(r => (r.id === tempId ? { ...r, output: (r.output ?? "") + payload.text } : r))
            );
            bottomRef.current?.scrollIntoView({ behavior: "smooth" });
          } else if (payload.type === "done") {
            setRuns(prev =>
              prev.map(r =>
                r.id === tempId ? { ...r, status: "done", agent: payload.agent, tool_calls: payload.tool_calls } : r
              )
            );
          } else if (payload.type === "error") {
            setMsg(payload.error);
            setRuns(prev => prev.map(r => (r.id === tempId ? { ...r, status: "error", output: payload.error } : r)));
          }
        }
      }
    } catch {
      setMsg("Could not reach the assistant. Check your connection.");
      setRuns(prev => prev.filter(r => r.id !== tempId));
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

  const options = [
    { id: "auto", name: "Automatic (OPRA AI Core)" },
    ...Object.entries(agents).map(([id, a]) => ({ id, name: a.name })),
  ];
  const current = options.find(x => x.id === agent) ?? options[0];
  const info = AGENT_INFO[agent] ?? AGENT_INFO.auto;
  const showQuickPrompts = runs.length === 0 || atTop;

  return (
    <div
      className="relative isolate space-y-5 pb-32"
      style={{ fontFamily: "'Vazirmatn', system-ui, -apple-system, sans-serif" }}
    >
      <style>{`
        @keyframes msgSlideIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes menuDropIn {
          from { opacity: 0; transform: translateY(-6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes dotWave {
          0%, 60%, 100% { transform: translateY(0); opacity: 0.35; }
          30% { transform: translateY(-4px); opacity: 1; }
        }
        .animate-msg-in { animation: msgSlideIn 0.35s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
        .animate-menu-in { animation: menuDropIn 0.18s ease-out forwards; }
        .opra-agent-card {
          background: rgba(20, 20, 24, 0.65);
          backdrop-filter: blur(14px);
          -webkit-backdrop-filter: blur(14px);
          border: 1px solid rgba(255, 255, 255, 0.07);
          transition: all 0.2s ease;
        }
        .opra-agent-card:hover {
          border-color: rgba(139, 92, 246, 0.35);
          background: rgba(24, 24, 30, 0.85);
        }
        .opra-capsule {
          background: linear-gradient(180deg, rgba(31, 29, 41, 0.92) 0%, rgba(19, 18, 26, 0.96) 100%);
          backdrop-filter: blur(22px);
          -webkit-backdrop-filter: blur(22px);
          border: 1px solid rgba(139, 92, 246, 0.26);
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.06);
          transition: border-color 0.25s ease, box-shadow 0.25s ease;
        }
        .opra-capsule:focus-within {
          border-color: rgba(139, 92, 246, 0.65);
          box-shadow: 0 0 0 3px rgba(139, 92, 246, 0.12), 0 16px 40px rgba(0, 0, 0, 0.75);
        }
        textarea.opra-clean-input,
        textarea.opra-clean-input:focus,
        textarea.opra-clean-input:focus-visible,
        textarea.opra-clean-input:active {
          outline: 0 !important;
          outline-style: none !important;
          outline-width: 0 !important;
          border: 0 !important;
          box-shadow: none !important;
          -webkit-box-shadow: none !important;
          -webkit-appearance: none !important;
          -webkit-tap-highlight-color: transparent !important;
        }
        .chat-text { font-size: 16px; line-height: 1.85; }
        .dot-1 { animation: dotWave 1.2s infinite ease-in-out 0s; }
        .dot-2 { animation: dotWave 1.2s infinite ease-in-out 0.2s; }
        .dot-3 { animation: dotWave 1.2s infinite ease-in-out 0.4s; }
      `}</style>

      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div
          className="absolute top-[18%] left-1/2 -translate-x-1/2 w-[520px] h-[340px] rounded-full opacity-35 blur-[110px]"
          style={{
            background:
              "radial-gradient(circle, rgba(124, 58, 237, 0.42) 0%, rgba(67, 56, 202, 0.18) 45%, rgba(9, 9, 11, 0) 75%)",
          }}
        />
        <div
          className="absolute bottom-[10%] left-[20%] w-[360px] h-[280px] rounded-full opacity-20 blur-[100px]"
          style={{
            background: "radial-gradient(circle, rgba(139, 92, 246, 0.35) 0%, rgba(9, 9, 11, 0) 70%)",
          }}
        />
      </div>
      <div ref={menuRef} className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen(v => !v)}
          className="opra-agent-card w-full rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3 text-left"
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="mt-0.5 text-zinc-400 shrink-0">
              <svg
                className="w-5 h-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 8V4H8" />
                <rect width="16" height="12" x="4" y="8" rx="2" />
                <path d="M2 14h2" />
                <path d="M20 14h2" />
                <path d="M15 13v2" />
                <path d="M9 13v2" />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[14px] font-medium text-zinc-100 truncate">{current.name}</span>
                <span
                  style={{ fontFamily: "'JetBrains Mono', monospace" }}
                  className="text-[9px] font-semibold tracking-[0.18em] uppercase px-2 py-0.5 rounded bg-zinc-800/90 text-zinc-300 border border-zinc-700/70"
                >
                  {info.tag}
                </span>
              </div>
              <p dir="auto" className="text-xs text-zinc-400 truncate mt-1">{info.desc}</p>
            </div>
          </div>

          <svg
            className={`w-4 h-4 text-zinc-500 shrink-0 transition-transform duration-200 ${menuOpen ? "rotate-90 text-violet-400" : ""}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>

        {menuOpen && (
          <div className="animate-menu-in absolute z-30 left-0 right-0 mt-2 bg-zinc-950/95 backdrop-blur-xl border border-zinc-800/90 rounded-2xl p-1.5 shadow-2xl shadow-black divide-y divide-zinc-900/80">
            {options.map(opt => {
              const meta = AGENT_INFO[opt.id] ?? AGENT_INFO.auto;
              const active = opt.id === agent;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setAgent(opt.id);
                    setMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                    active ? "bg-violet-600/15 text-white" : "hover:bg-zinc-900/80 text-zinc-300"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium truncate">{opt.name}</span>
                      <span
                        style={{ fontFamily: "'JetBrains Mono', monospace" }}
                        className={`text-[9px] font-semibold tracking-[0.18em] uppercase px-2 py-0.5 rounded border ${
                          active ? "bg-violet-500/15 text-violet-300 border-violet-500/30" : "bg-zinc-900 text-zinc-400 border-zinc-800"
                        }`}
                      >
                        {meta.tag}
                      </span>
                    </div>
                    <p dir="auto" className="text-xs text-zinc-400 truncate mt-0.5">{meta.desc}</p>
                  </div>
                  {active && <span className="text-violet-400 text-sm font-bold shrink-0">✓</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {msg && (
        <p role="status" dir="auto" className="animate-msg-in border-l-2 border-violet-500 pl-3 chat-text text-zinc-200">
          {msg}
        </p>
      )}

      {pending.map(a => (
        <div key={a.id} className="animate-msg-in bg-zinc-900/60 border border-violet-500/40 rounded-2xl p-4 space-y-3">
          <p dir="auto" className="chat-text text-zinc-100 break-words">
            Needs your approval. {describe(a)}
          </p>
          <div className="flex gap-3">
            <button className="btn transition-transform active:scale-95" disabled={busy} onClick={() => decide(a.id, true)}>
              Approve
            </button>
            <button
              className="text-sm text-zinc-400 hover:text-white underline transition-colors"
              disabled={busy}
              onClick={() => decide(a.id, false)}
            >
              Reject
            </button>
          </div>
        </div>
      ))}

      {runs.length === 0 && !busy && (
        <p className="text-center text-xs text-zinc-500 py-8">No conversations yet. Ask anything below.</p>
      )}

      <div className="space-y-6 pt-2">
        {runs.map(r => (
          <article key={r.id} className="animate-msg-in space-y-4">
            <div className="flex justify-end">
              <div
                dir="auto"
                className="bg-[#251f36] text-zinc-100 chat-text px-4 py-2.5 rounded-2xl rounded-br-sm max-w-[85%] whitespace-pre-wrap break-words"
              >
                {r.input}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <div className="flex items-center gap-1.5">
                  <svg className="w-3.5 h-3.5 text-violet-400" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
                  </svg>
                  <span className="font-medium text-violet-300/90">
                    OPRA AI <span className="text-zinc-500 mx-0.5">•</span>{" "}
                    <span className="text-zinc-400 font-normal">{r.agent ?? "core"}</span>
                  </span>
                </div>
                {r.status !== "running" && r.output && (
                  <button
                    type="button"
                    onClick={() => copyText(r.id, r.output)}
                    className="flex items-center gap-1 text-zinc-500 hover:text-zinc-300 transition-colors"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                    </svg>
                    <span>{copiedId === r.id ? "Copied" : "Copy"}</span>
                  </button>
                )}
              </div>

              <div
                dir="auto"
                className={`chat-text break-words ${
                  r.status === "error" ? "text-red-400" : "text-zinc-200"
                }`}
              >
               {(r.status === "running" || (r.status === "streaming" && !r.output)) ? (
  <span className="inline-flex items-center gap-1.5 py-2">
    <span className="w-2 h-2 rounded-full bg-violet-400 dot-1" />
    <span className="w-2 h-2 rounded-full bg-zinc-400 dot-2" />
    <span className="w-2 h-2 rounded-full bg-violet-400 dot-3" />
  </span>
) : (
  formatReply(r.output ?? "")
)}
 
              </div>

              {r.tool_calls?.length > 0 && (
                <details className="group pt-1.5">
                  <summary className="list-none [&::-webkit-details-marker]:hidden inline-flex items-center gap-2 cursor-pointer text-[11px] font-medium text-zinc-400 hover:text-zinc-100 bg-white/[0.025] hover:bg-white/[0.05] border border-white/[0.07] hover:border-violet-500/35 px-3 py-1.5 rounded-xl transition-all select-none">
                    <svg
                      className="w-3.5 h-3.5 text-violet-400"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" />
                    </svg>
                    <span>
                      {r.tool_calls.length} action{r.tool_calls.length > 1 ? "s" : ""}
                    </span>
                    <svg
                      className="w-3.5 h-3.5 text-zinc-500 transition-transform duration-200 group-open:rotate-180"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </summary>

                  <div className="mt-2 rounded-xl bg-[#121217]/90 border border-white/[0.06] divide-y divide-white/[0.04] overflow-hidden max-w-xs">
                    {r.tool_calls.map((t: any, idx: number) => (
                      <div key={idx} className="flex items-center justify-between gap-3 px-3 py-2 text-[11px]">
                        <div className="flex items-center gap-2 min-w-0">
                          {t.ok ? (
                            <svg
                              className="w-3.5 h-3.5 text-emerald-400 shrink-0"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <circle cx="12" cy="12" r="10" />
                              <path d="m9 12 2 2 4-4" />
                            </svg>
                          ) : (
                            <svg
                              className="w-3.5 h-3.5 text-red-400 shrink-0"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <circle cx="12" cy="12" r="10" />
                              <path d="m15 9-6 6" />
                              <path d="m9 9 6 6" />
                            </svg>
                          )}
                          <span className="font-mono text-zinc-300 truncate">{t.tool}</span>
                        </div>
                        <span
                          className={`text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded ${
                            t.ok ? "bg-emerald-500/10 text-emerald-400" : "bg-red-500/10 text-red-400"
                          }`}
                        >
                          {t.ok ? "done" : "fail"}
                        </span>
                      </div>
                    ))}
                  </div>
                </details>
              )}

            </div>
          </article>
        ))}
      </div>
     {busy && runs[runs.length - 1]?.status !== "streaming" && ( 
        <div className="animate-msg-in py-2 flex items-center gap-3 chat-text text-zinc-300">
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-violet-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-violet-500" />
          </span>
          <span className="text-violet-300 font-medium text-sm">OPRA AI</span>
          <span className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 dot-1" />
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 dot-2" />
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 dot-3" />
          </span>
        </div>
      )}

      <div ref={bottomRef} />

      <div className="fixed bottom-0 left-0 right-0 z-20 pointer-events-none bg-gradient-to-t from-[#09090b] via-[#09090b]/95 to-transparent pt-6 pb-4">
               <form onSubmit={handleSubmit} className="pointer-events-auto mx-auto max-w-2xl px-5 space-y-2.5">
          {runs.length === 0 && !input.trim() && (
            <div className="animate-msg-in flex items-center justify-center gap-2 flex-wrap">
              {QUICK_PROMPTS.map(qp => (
                <button
                  key={qp.id}
                  type="button"
                  disabled={busy}
                  onClick={() => sendMessage(qp.query)}
                  className="flex items-center gap-2 text-xs text-zinc-300 hover:text-white bg-zinc-900/80 hover:bg-zinc-800/90 backdrop-blur-md border border-white/[0.08] hover:border-violet-500/35 px-3.5 py-1.5 rounded-xl transition-all active:scale-95"
                >
                  {qp.id === "sales" ? (
                    <svg className="w-3.5 h-3.5 text-zinc-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 3v16a2 2 0 0 0 2 2h16" />
                      <path d="M18 17V9" />
                      <path d="M13 17V5" />
                      <path d="M8 17v-3" />
                    </svg>
                  ) : (
                    <svg className="w-3.5 h-3.5 text-zinc-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" />
                      <path d="M12 22V12" />
                      <path d="m3.3 7 7.703 4.734a2 2 0 0 0 1.994 0L20.7 7" />
                      <path d="m7.5 4.27 9 5.15" />
                    </svg>
                  )}
                  <span>{qp.label}</span>
                </button>
              ))}
            </div>
          )}

          {input.includes("\n") || input.length > 34 ? (
            <div className="opra-capsule rounded-[26px] px-4 py-3 flex flex-col gap-2">
              <textarea
                ref={textareaRef}
                name="message"
                dir="auto"
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                rows={2}
                maxLength={2000}
                required
                aria-label="Message"
                placeholder="Ask OPRA AI anything..."
                className="opra-clean-input w-full bg-transparent text-zinc-100 placeholder-zinc-400 text-[16px] leading-6 resize-none"
              />
              <div className="flex items-center justify-between pt-1">
                <span className="text-violet-400 flex items-center">
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
                  </svg>
                </span>
                <button
                  type="submit"
                  disabled={busy || !input.trim()}
                  aria-label="Send"
                  className="w-8 h-8 rounded-full bg-violet-600 hover:bg-violet-500 disabled:bg-violet-600/35 disabled:text-white/40 text-white flex items-center justify-center shrink-0 transition-all active:scale-90 shadow-md shadow-violet-600/25"
                >
                  {busy ? (
                    <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m5 12 7-7 7 7" />
                      <path d="M12 19V5" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="opra-capsule rounded-full pl-4 pr-2 py-2 flex items-center gap-2.5">
              <svg className="w-4 h-4 text-violet-400 shrink-0 ml-1" viewBox="0 0 24 24" fill="currentColor">
                <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
              </svg>
              <textarea
                ref={textareaRef}
                name="message"
                dir="auto"
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                rows={1}
                maxLength={2000}
                required
                aria-label="Message"
                placeholder="Ask OPRA AI anything..."
                className="opra-clean-input w-full bg-transparent text-zinc-100 placeholder-zinc-400 text-[16px] leading-6 resize-none py-1"
              />
              <button
                type="submit"
                disabled={busy || !input.trim()}
                aria-label="Send"
                className="w-9 h-9 rounded-full bg-violet-600 hover:bg-violet-500 disabled:bg-violet-600/35 disabled:text-white/40 text-white flex items-center justify-center shrink-0 transition-all active:scale-90 shadow-md shadow-violet-600/25"
              >
                {busy ? (
                  <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m5 12 7-7 7 7" />
                    <path d="M12 19V5" />
                  </svg>
                )}
              </button>
            </div>
          )}
        </form>
       </div>
    </div>
  );
}

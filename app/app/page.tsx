"use client";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import Assistant from "@/components/assistant";

const tabs = ["Overview", "Customers", "Products", "Orders", "Assistant"] as const;
const CURRENCIES = [
  { code: "USD", label: "USD ($)", symbol: "$" },
  { code: "AFN", label: "AFN (؋)", symbol: "AFN" },
  { code: "EUR", label: "EUR (€)", symbol: "€" },
  { code: "GBP", label: "GBP (£)", symbol: "£" },
] as const;

type Row = Record<string, any>;

function money(cents: number, currency = "USD") {
  const val = (cents ?? 0) / 100;
  const code = (currency || "USD").toUpperCase();
  if (code === "AFN") {
    return `${val.toLocaleString("en-US", { maximumFractionDigits: 0 })} AFN`;
  }
  const sym = CURRENCIES.find(c => c.code === code)?.symbol ?? "$";
  const formatted = val.toLocaleString("en-US", {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${sym}${formatted}`;
}

function formatWithCommas(raw: string) {
  const cleaned = raw.replace(/[^\d.]/g, "");
  const parts = cleaned.split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (parts.length > 2) return `${parts[0]}.${parts[1]}`;
  return parts.length === 2 ? `${parts[0]}.${parts[1].slice(0, 2)}` : parts[0];
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [org, setOrg] = useState<Row | null>(null);
  const [tab, setTab] = useState<(typeof tabs)[number]>("Assistant");
  const [data, setData] = useState({ customers: [] as Row[], products: [] as Row[], orders: [] as Row[] });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [currency, setCurrency] = useState("USD");
  const [currOpen, setCurrOpen] = useState(false);
  const [priceText, setPriceText] = useState("");

  const currRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pillStyle, setPillStyle] = useState<{ left: number; width: number; opacity: number }>({
    left: 0,
    width: 0,
    opacity: 0,
  });

  const updatePill = useCallback(() => {
    const activeBtn = tabRefs.current[tab];
    if (activeBtn) {
      setPillStyle({
        left: activeBtn.offsetLeft,
        width: activeBtn.offsetWidth,
        opacity: 1,
      });
      activeBtn.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
  }, [tab]);

  useEffect(() => {
    updatePill();
    window.addEventListener("resize", updatePill);
    return () => window.removeEventListener("resize", updatePill);
  }, [updatePill, org, loading]);

  useEffect(() => {
    function onOutside(e: MouseEvent) {
      if (currRef.current && !currRef.current.contains(e.target as Node)) setCurrOpen(false);
    }
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (!data.session) setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const load = useCallback(async () => {
    if (!supabase || !session) return;
    const o = await supabase.from("organizations").select("*").limit(1).maybeSingle();
    if (o.error) setMsg(o.error.message);
    setOrg(o.data);
    if (o.data) {
      const q = (t: string, cols = "*") =>
        supabase!.from(t).select(cols).eq("org_id", o.data.id).order("created_at", { ascending: false });
      const [c, p, r] = await Promise.all([
        q("customers"),
        q("products"),
        q("orders", "*, customers(name), order_items(quantity, products(name))"),
      ]);
      const err = c.error || p.error || r.error;
      if (err) setMsg(err.message);
      setData({ customers: (c.data ?? []) as Row[], products: (p.data ?? []) as Row[], orders: (r.data ?? []) as Row[] });
    }
    setLoading(false);
  }, [session?.user.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(
    e: FormEvent<HTMLFormElement>,
    action: (f: Record<string, string>) => PromiseLike<{ error: { message: string } | null }>
  ) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setMsg("");
    const { error } = await action(Object.fromEntries(new FormData(form)) as Record<string, string>);
    setBusy(false);
    if (error) return setMsg(error.message);
    form.reset();
    setPriceText("");
    setMsg("Saved successfully.");
    load();
  }

  const shell = (children: React.ReactNode) => (
    <main
      className="mx-auto max-w-2xl space-y-5 px-5 pt-6 pb-10 min-h-dvh text-zinc-100"
      style={{ fontFamily: "'Vazirmatn', system-ui, -apple-system, sans-serif" }}
    >
      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        .opra-no-ring,
        .opra-no-ring:focus,
        .opra-no-ring:focus-visible,
        .opra-no-ring:active {
          outline: none !important;
          box-shadow: none !important;
          -webkit-tap-highlight-color: transparent !important;
        }
        .opra-glass {
          background: rgba(20, 20, 26, 0.65);
          backdrop-filter: blur(16px);
          -webkit-backdrop-filter: blur(16px);
          border: 1px solid rgba(255, 255, 255, 0.07);
        }
        .opra-input {
          width: 100%;
          background: rgba(12, 12, 16, 0.85);
          border: 1px solid rgba(255, 255, 255, 0.08);
          border-radius: 14px;
          padding: 10px 14px;
          font-size: 14px;
          color: #f4f4f5;
          outline: none;
          transition: border-color 0.2s ease, box-shadow 0.2s ease;
        }
        .opra-input:focus {
          border-color: rgba(139, 92, 246, 0.6);
          box-shadow: 0 0 0 3px rgba(139, 92, 246, 0.12);
        }
        .opra-price-wrap {
          display: flex;
          align-items: center;
          background: rgba(12, 12, 16, 0.85);
          border: 1px solid rgba(255, 255, 255, 0.08);
          border-radius: 14px;
          transition: border-color 0.2s ease, box-shadow 0.2s ease;
        }
        .opra-price-wrap:focus-within {
          border-color: rgba(139, 92, 246, 0.6);
          box-shadow: 0 0 0 3px rgba(139, 92, 246, 0.12);
        }
        .opra-btn {
          background: linear-gradient(135deg, #7c3aed 0%, #6d28d9 100%);
          color: white;
          font-size: 13px;
          font-weight: 500;
          padding: 10px 18px;
          border-radius: 14px;
          box-shadow: 0 4px 16px rgba(124, 58, 237, 0.28);
          transition: all 0.2s ease;
        }
        .opra-btn:hover:not(:disabled) {
          background: linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%);
          transform: translateY(-1px);
        }
        .opra-btn:active:not(:disabled) { transform: scale(0.97); }
        .opra-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      `}</style>

      <header className="flex items-center justify-between">
        <div className="space-y-1">
          <h1 className="text-xl font-bold tracking-tight text-white">{org?.name ?? "OPRA AI"}</h1>
          <div className="flex items-center gap-2 text-[10px] font-medium tracking-[0.18em] text-zinc-400 uppercase">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
            </span>
            <span>OPRA OS</span>
            <span className="text-zinc-600">•</span>
            <span className="text-zinc-300">LIVE</span>
          </div>
        </div>

        {session && (
          <button
            type="button"
            onClick={async () => {
              await supabase!.auth.signOut();
              location.reload();
            }}
            className="opra-no-ring text-xs text-zinc-500 hover:text-zinc-200 px-3 py-1.5 rounded-xl border border-transparent hover:border-white/[0.07] hover:bg-zinc-900/60 transition-all"
          >
            Sign out
          </button>
        )}
      </header>

      {msg && (
        <div role="status" className="opra-glass border-l-2 border-l-violet-500 rounded-xl px-4 py-2.5 text-xs text-zinc-200">
          {msg}
        </div>
      )}

      {children}
    </main>
  );
  const input = (name: string, label: string, props: object = {}) => (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-zinc-400">{label}</span>
      <input name={name} className="opra-input" required {...props} />
    </label>
  );

  const save = (label = "Save") => (
    <button className="opra-btn opra-no-ring w-full sm:w-auto" disabled={busy}>
      {busy ? "Saving…" : label}
    </button>
  );

  const list = (items: Row[], empty: string, renderItem: (r: Row) => React.ReactNode) =>
    items.length ? (
      <div className="opra-glass rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
        {items.map(r => (
          <div key={r.id} className="px-4 py-3.5 text-sm hover:bg-white/[0.02] transition-colors">
            {renderItem(r)}
          </div>
        ))}
      </div>
    ) : (
      <p className="text-center text-xs text-zinc-500 py-8">{empty}</p>
    );

  if (!supabase) return shell(<p className="text-sm text-zinc-400">Configuration required in Vercel.</p>);
  if (loading)
    return shell(
      <div className="flex items-center gap-2 text-xs text-zinc-400 py-12 justify-center">
        <span className="w-2 h-2 rounded-full bg-violet-500 animate-ping" />
        <span>Initializing OPRA OS…</span>
      </div>
    );

  if (!session)
    return shell(
      <form
        className="opra-glass rounded-3xl p-6 space-y-4 mt-6"
        onSubmit={e =>
          run(e, async f => {
            const signup = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "up";
            const creds = { email: f.email, password: f.password };
            const res = signup ? await supabase!.auth.signUp(creds) : await supabase!.auth.signInWithPassword(creds);
            return {
              error:
                res.error ??
                (signup && !res.data.session
                  ? { message: "Check your email to confirm your account, then sign in." }
                  : null),
            };
          })
        }
      >
        {input("email", "Email", { type: "email", placeholder: "Email" })}
        {input("password", "Password", { type: "password", minLength: 8, placeholder: "Password" })}
        <div className="flex gap-3 pt-2">
          <button className="opra-btn opra-no-ring flex-1" value="in" disabled={busy}>
            Sign in
          </button>
          <button
            className="opra-no-ring flex-1 rounded-[14px] border border-white/[0.08] bg-zinc-900/70 hover:bg-zinc-800/80 text-xs font-medium text-zinc-300 transition-all"
            value="up"
            disabled={busy}
          >
            Create account
          </button>
        </div>
      </form>
    );

  if (!org)
    return shell(
      <form
        className="opra-glass rounded-3xl p-6 space-y-4 mt-6"
        onSubmit={e => run(e, f => supabase!.rpc("create_org", { org_name: f.name }))}
      >
        {input("name", "Business name", { placeholder: "Business name" })}
        {save("Launch Workspace")}
      </form>
    );

  return shell(
    <>
      <div className="sticky top-0 z-30 -mx-5 px-5 pt-2 pb-3 bg-[#09090b]/85 backdrop-blur-xl border-b border-white/[0.04]">
        <div className="relative rounded-2xl bg-[#16151d]/90 border border-white/[0.07] p-1 shadow-lg shadow-black/40">
          <nav
            ref={navRef}
            className="relative flex items-center justify-between gap-1 overflow-x-auto no-scrollbar"
          >
            <div
              aria-hidden="true"
              style={{
                transform: `translateX(${pillStyle.left}px)`,
                width: `${pillStyle.width}px`,
                opacity: pillStyle.opacity,
              }}
              className="pointer-events-none absolute top-0 bottom-0 left-0 rounded-xl bg-[#252331] border border-white/[0.08] shadow-sm transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            >
              <span className="absolute bottom-0 left-2.5 right-2.5 h-[2px] rounded-full bg-violet-500 shadow-[0_0_10px_rgba(139,92,246,0.9)]" />
            </div>

            {tabs.map(t => {
              const active = tab === t;
              return (
                <button
                  key={t}
                  ref={el => {
                    tabRefs.current[t] = el;
                  }}
                  type="button"
                  onClick={() => {
                    setTab(t);
                    setMsg("");
                  }}
                  aria-current={active}
                  className={`opra-no-ring relative z-10 flex-1 whitespace-nowrap rounded-xl px-3 py-2 text-[13px] font-medium transition-colors duration-200 ${
                    active ? "text-white" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {t}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {tab === "Overview" && (
        <dl className="grid grid-cols-2 gap-3.5">
          {[
            ["Customers", data.customers.length],
            ["Products", data.products.length],
            ["Orders", data.orders.length],
            ["Low Stock", data.products.filter(p => p.stock <= 5).length],
          ].map(([k, v]) => (
            <div key={k} className="opra-glass rounded-2xl p-4 space-y-1.5">
              <dt className="text-xs font-medium text-zinc-400">{k}</dt>
              <dd className="text-3xl font-semibold tracking-tight text-white">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {tab === "Customers" && (
        <div className="space-y-4">
          <form
            className="opra-glass rounded-2xl p-4 space-y-3.5"
            onSubmit={e =>
              run(e, f => supabase!.from("customers").insert({ org_id: org.id, name: f.name, phone: f.phone || null }))
            }
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {input("name", "Customer Name", { placeholder: "Name" })}
              {input("phone", "Phone (optional)", { required: false, type: "tel", placeholder: "Phone number" })}
            </div>
            {save("Add Customer")}
          </form>
          {list(data.customers, "No customers yet.", c => (
            <div className="flex items-center justify-between">
              <span className="font-medium text-zinc-100">{c.name}</span>
              <span className="text-xs text-zinc-400 font-mono">{c.phone ?? "—"}</span>
            </div>
          ))}
        </div>
      )}

      {tab === "Products" && (
        <div className="space-y-4">
          <form
            className="opra-glass rounded-2xl p-4 space-y-3.5"
            onSubmit={e =>
              run(e, f => {
                const numericPrice = Number(String(f.price || "0").replace(/,/g, ""));
                return supabase!.from("products").insert({
                  org_id: org.id,
                  name: f.name,
                  price_cents: Math.round(numericPrice * 100),
                  currency: f.currency || "USD",
                  stock: Number(f.stock),
                });
              })
            }
          >
            {input("name", "Product Name", { placeholder: "Product name" })}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div ref={currRef} className="relative sm:col-span-2 space-y-1.5">
                <span className="text-xs font-medium text-zinc-400 block">Price & Currency</span>
                <input type="hidden" name="currency" value={currency} />
                <div className="opra-price-wrap">
                  <input
                    name="price"
                    type="text"
                    inputMode="decimal"
                    value={priceText}
                    onChange={e => setPriceText(formatWithCommas(e.target.value))}
                    placeholder="0.00"
                    required
                    className="opra-no-ring w-full bg-transparent px-3.5 py-2.5 text-sm text-zinc-100"
                  />
                  <div className="h-5 w-[1px] bg-white/[0.08]" />
                  <button
                    type="button"
                    onClick={() => setCurrOpen(v => !v)}
                    className="opra-no-ring flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-violet-300 hover:text-white transition-colors shrink-0"
                  >
                    <svg
                      className="w-3.5 h-3.5 text-violet-400"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="8" cy="8" r="6" />
                      <path d="M18.09 10.37A6 6 0 1 1 10.34 18" />
                      <path d="M7 6h1v4" />
                      <path d="m16.71 13.88.7.71-2.82 2.82" />
                    </svg>
                    <span>{currency}</span>
                    <svg
                      className={`w-3.5 h-3.5 text-zinc-500 transition-transform duration-200 ${currOpen ? "rotate-180 text-violet-400" : ""}`}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                </div>

                {currOpen && (
                  <div className="absolute right-0 z-40 mt-1.5 w-40 rounded-2xl bg-[#14141a]/95 backdrop-blur-xl border border-white/[0.08] p-1 shadow-2xl shadow-black/80 divide-y divide-white/[0.04]">
                    {CURRENCIES.map(c => {
                      const active = currency === c.code;
                      return (
                        <button
                          key={c.code}
                          type="button"
                          onClick={() => {
                            setCurrency(c.code);
                            setCurrOpen(false);
                          }}
                          className={`opra-no-ring w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors ${
                            active
                              ? "bg-violet-600/15 text-white font-semibold"
                              : "text-zinc-300 hover:bg-white/[0.04]"
                          }`}
                        >
                          <span>{c.label}</span>
                          {active && <span className="text-violet-400 font-bold">✓</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              {input("stock", "Stock", { type: "number", min: 0, placeholder: "0" })}
            </div>
            {save("Add Product")}
          </form>
          {list(data.products, "No products yet.", p => (
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-zinc-100 truncate">{p.name}</span>
              <div className="flex items-center gap-2.5 shrink-0">
                <span className="text-xs font-medium text-violet-300">{money(p.price_cents, p.currency)}</span>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-md border ${
                    p.stock <= 5
                      ? "bg-amber-500/10 text-amber-300 border-amber-500/20"
                      : "bg-zinc-800/80 text-zinc-400 border-white/[0.06]"
                  }`}
                >
                  {p.stock} left
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "Orders" && (
        <div className="space-y-4">
          <form
            className="opra-glass rounded-2xl p-4 space-y-3.5"
            onSubmit={e =>
              run(e, f =>
                supabase!.rpc("place_order", {
                  p_org: org.id,
                  p_customer: f.customer,
                  p_product: f.product,
                  p_qty: Number(f.qty),
                })
              )
            }
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  ["customer", "Customer", data.customers],
                  ["product", "Product", data.products],
                ] as const
              ).map(([name, label, rows]) => (
                <label key={name} className="block space-y-1.5">
                  <span className="text-xs font-medium text-zinc-400">{label}</span>
                  <select name={name} className="opra-input" required>
                    <option value="">Select {label.toLowerCase()}</option>
                    {rows.map(r => (
                      <option key={r.id} value={r.id}>
                        {r.name} {name === "product" ? `(${money(r.price_cents, r.currency)})` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            {input("qty", "Quantity", { type: "number", min: 1, placeholder: "1" })}
            <label className="flex items-center gap-2.5 text-xs text-zinc-400 cursor-pointer pt-1">
              <input type="checkbox" required className="accent-violet-600 rounded" />
              <span>The customer confirmed this order</span>
            </label>
            {save("Create Order")}
          </form>
          {list(data.orders, "No orders yet.", o => (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-medium text-zinc-100 truncate">{o.customers.name}</div>
                <div className="text-xs text-zinc-400 truncate mt-0.5">
                  {o.order_items.map((i: Row) => `${i.quantity}× ${i.products.name}`).join(", ")}
                </div>
              </div>
              <div className="text-right shrink-0 space-y-1">
                <div className="text-xs font-semibold text-white">{money(o.total_cents, o.currency)}</div>
                <span
                  className={`inline-block text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-md ${
                    o.status === "cancelled" ? "bg-red-500/10 text-red-400" : "bg-zinc-800 text-zinc-400"
                  }`}
                >
                  {o.status === "cancelled" ? "Cancelled" : "Unpaid"}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "Assistant" && <Assistant orgId={org.id} onChange={load} />}
    </>
  );
}

"use client";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import Assistant from "@/components/assistant";

const tabs = ["Overview", "Customers", "Products", "Orders", "Assistant"] as const;
type Row = Record<string, any>;
const money = (cents: number) => (cents / 100).toFixed(2);

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [org, setOrg] = useState<Row | null>(null);
  const [tab, setTab] = useState<(typeof tabs)[number]>("Overview");
  const [data, setData] = useState({ customers: [] as Row[], products: [] as Row[], orders: [] as Row[] });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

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
    }
  }, [tab]);

  useEffect(() => {
    updatePill();
    window.addEventListener("resize", updatePill);
    return () => window.removeEventListener("resize", updatePill);
  }, [updatePill, org, loading]);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); if (!data.session) setLoading(false); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const load = useCallback(async () => {
    if (!supabase || !session) return;
    const o = await supabase.from("organizations").select("*").limit(1).maybeSingle();
    if (o.error) setMsg(o.error.message);
    setOrg(o.data);
    if (o.data) {
      const q = (t: string, cols = "*") => supabase!.from(t).select(cols).eq("org_id", o.data.id).order("created_at", { ascending: false });
      const [c, p, r] = await Promise.all([q("customers"), q("products"), q("orders", "*, customers(name), order_items(quantity, products(name))")]);
      const err = c.error || p.error || r.error;
      if (err) setMsg(err.message);
      setData({ customers: (c.data ?? []) as Row[], products: (p.data ?? []) as Row[], orders: (r.data ?? []) as Row[] });
    }
    setLoading(false);
  }, [session?.user.id]);
  useEffect(() => { load(); }, [load]);

  async function run(e: FormEvent<HTMLFormElement>, action: (f: Record<string, string>) => PromiseLike<{ error: { message: string } | null }>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true); setMsg("");
    const { error } = await action(Object.fromEntries(new FormData(form)) as Record<string, string>);
    setBusy(false);
    if (error) return setMsg(error.message);
    form.reset(); setMsg("Saved."); load();
  }

  const shell = (children: React.ReactNode) => (
    <main className="mx-auto max-w-2xl space-y-5 px-5 py-8">
      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
      <header className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-white">{org?.name ?? "OPRA AI"}</h1>
        <div className="flex items-center gap-2 text-[11px] font-medium tracking-[0.16em] text-zinc-400 uppercase">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
          </span>
          <span>OPRA OS</span>
          <span className="text-zinc-600">•</span>
          <span className="text-zinc-300">LIVE</span>
        </div>
      </header>
      {msg && <p role="status" className="border-l-2 border-violet-500 pl-3">{msg}</p>}
      {children}
    </main>
  );
  const input = (name: string, label: string, props: object = {}) => (
    <label className="block text-sm">{label}<input name={name} className="field mt-1" required {...props} /></label>
  );
  const save = <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save"}</button>;
  const list = (items: Row[], empty: string, line: (r: Row) => string) =>
    items.length ? <ul className="divide-y divide-zinc-800">{items.map(r => <li key={r.id} className="py-3">{line(r)}</li>)}</ul> : <p className="text-zinc-400">{empty}</p>;

  if (!supabase) return shell(<p>NOT CONNECTED — CONFIGURATION REQUIRED. Add the two Supabase variables in Vercel, then redeploy.</p>);
  if (loading) return shell(<p>Loading…</p>);
  if (!session) return shell(
    <form className="space-y-3" onSubmit={e => run(e, async f => {
      const signup = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "up";
      const creds = { email: f.email, password: f.password };
      const res = signup ? await supabase!.auth.signUp(creds) : await supabase!.auth.signInWithPassword(creds);
      return { error: res.error ?? (signup && !res.data.session ? { message: "Check your email to confirm your account, then sign in." } : null) };
    })}>
      {input("email", "Email", { type: "email" })}
      {input("password", "Password", { type: "password", minLength: 8 })}
      <div className="flex gap-3"><button className="btn" value="in" disabled={busy}>Sign in</button><button className="btn" value="up" disabled={busy}>Create account</button></div>
    </form>
  );
  if (!org) return shell(
    <form className="space-y-3" onSubmit={e => run(e, f => supabase!.rpc("create_org", { org_name: f.name }))}>
      {input("name", "Business name")}{save}
    </form>
  );

  return shell(<>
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
              ref={el => { tabRefs.current[t] = el; }}
              type="button"
              onClick={() => { setTab(t); setMsg(""); }}
              aria-current={active}
              className={`relative z-10 flex-1 whitespace-nowrap rounded-xl px-3 py-2 text-[13px] font-medium transition-colors duration-200 ${
                active ? "text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {t}
            </button>
          );
        })}
      </nav>
    </div>

    {tab === "Overview" && <dl className="grid grid-cols-2 gap-5">
      {[["Customers", data.customers.length], ["Products", data.products.length], ["Orders", data.orders.length], ["Low stock (5 or fewer)", data.products.filter(p => p.stock <= 5).length]].map(([k, v]) =>
        <div key={k}><dt className="text-sm text-zinc-400">{k}</dt><dd className="text-3xl font-light text-white">{v}</dd></div>)}
    </dl>}
    {tab === "Customers" && <>
      <form className="space-y-3" onSubmit={e => run(e, f => supabase!.from("customers").insert({ org_id: org.id, name: f.name, phone: f.phone || null }))}>
        {input("name", "Name")}{input("phone", "Phone (optional)", { required: false, type: "tel" })}{save}
      </form>
      {list(data.customers, "Add your first customer above.", c => `${c.name} ${c.phone ?? ""}`)}
    </>}
    {tab === "Products" && <>
      <form className="space-y-3" onSubmit={e => run(e, f => supabase!.from("products").insert({ org_id: org.id, name: f.name, price_cents: Math.round(Number(f.price) * 100), stock: Number(f.stock) }))}>
        {input("name", "Product name")}{input("price", "Price", { type: "number", min: 0, step: "0.01" })}{input("stock", "Stock quantity", { type: "number", min: 0 })}{save}
      </form>
      {list(data.products, "Add your first product above.", p => `${p.name}: ${money(p.price_cents)}, ${p.stock} in stock`)}
    </>}
    {tab === "Orders" && <>
      <form className="space-y-3" onSubmit={e => run(e, f => supabase!.rpc("place_order", { p_org: org.id, p_customer: f.customer, p_product: f.product, p_qty: Number(f.qty) }))}>
        {([["customer", "Customer", data.customers], ["product", "Product", data.products]] as const).map(([name, label, rows]) =>
          <label key={name} className="block text-sm">{label}<select name={name} className="field mt-1" required><option value="">Choose one</option>{rows.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>)}
        {input("qty", "Quantity", { type: "number", min: 1 })}
        <label className="flex gap-2"><input type="checkbox" required />The customer confirmed this order</label>
        {save}
      </form>
      {list(data.orders, "No orders yet.", o => `${o.customers.name}: ${o.order_items.map((i: Row) => `${i.quantity} × ${i.products.name}`).join(", ")}, total ${money(o.total_cents)}, ${o.status === "cancelled" ? "cancelled" : "unpaid"}`)}
    </>}
    {tab === "Assistant" && <Assistant orgId={org.id} onChange={load} />}
    <button className="text-sm text-zinc-400 underline" onClick={async () => { await supabase!.auth.signOut(); location.reload(); }}>Sign out</button>
  </>);
}

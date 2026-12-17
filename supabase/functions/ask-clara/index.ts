// Caisse Claire — Clara, the cash-book assistant.
// POST { "structure_id": "<uuid>", "lang": "fr"|"lb"|"de"|"en", "messages": [{ "role": "user"|"assistant", "content": "..." }] }
// Reads the structure's book with the USER's token (row-level security applies), lets Claude call
// five read-only tools over it, and returns { "text": "..." }. Clara can never change data.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const MODEL = Deno.env.get("CLARA_MODEL") ?? "claude-sonnet-5-5";
const LANG: Record<string, string> = { fr: "French", lb: "Luxembourgish", de: "German", en: "English" };

type Tx = {
  id: string; type: string; date: string; person: string | null; activity: string | null; cat: string | null;
  amount: number | null; given: number | null; status: string | null; settle_date: string | null; spent: number | null;
  change_returned: number | null; reimb: number | null; gap: number | null; counted: number | null; expected: number | null;
  diff: number | null; adjust: boolean; receipt_no: string | null; receipt_id: string | null; note: string | null;
  voided: boolean; created_at: string; shift_id?: string | null; card?: number | null; drops?: number | null; due_date?: string | null; method?: string | null;
};
type Pr = { id: string; name: string; barcode: string | null; unit: string | null; cost: number; price: number; min_qty: number; active: boolean };
type Mv = { product_id: string; date: string; kind: string; reason: string | null; qty: number; invoiced_qty: number | null; expiry: string | null; supplier: string | null; diff: number | null; voided: boolean; created_at: string };
type Rc = { id: string; date: string | null; total: number | null; vendor: string | null; person: string | null; receipt_no: string | null; ai_read: boolean; linked_tx: string | null; voided: boolean; uploaded_at: string };
type St = { id: string; name: string; stale_days: number; budget: number; cap: number; business_type?: string; modules?: string[]; cash_limit?: number; refund_limit?: number; short_tolerance?: number };
const BT: Record<string, string> = { childcare: "a Maison Relais (childcare structure)", shop: "a shop", supermarket: "a supermarket", logistics: "a logistics / transport company", office: "a business office" };

// ---------- ledger (same rules as the app) ----------
export const r2 = (n: number) => Math.round(n * 100) / 100;
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const hasRec = (x: Tx) => !!(x.receipt_id || x.receipt_no);
export function events(tx: Tx[]) {
  const ev: { d: string; t: Tx; k: string; inn: number; out: number; bal?: number }[] = [];
  for (const x of tx.filter((t) => !t.voided)) {
    if (x.type === "topup") ev.push({ d: x.date, t: x, k: "topup", inn: x.amount ?? 0, out: 0 });
    if (x.type === "advance") {
      ev.push({ d: x.date, t: x, k: "adv", inn: 0, out: x.given ?? 0 });
      if (x.status === "settled") ev.push({ d: x.settle_date ?? x.date, t: x, k: "set", inn: x.change_returned ?? 0, out: x.reimb ?? 0 });
    }
    if (x.type === "reimburse") ev.push({ d: x.date, t: x, k: "reimb", inn: 0, out: x.amount ?? 0 });
    const a = Number(x.amount ?? 0);
    if (x.type === "sale") ev.push({ d: x.date, t: x, k: "sale", inn: a, out: 0 });
    if (["expense", "refund", "deposit", "withdrawal"].includes(x.type)) ev.push({ d: x.date, t: x, k: x.type, inn: 0, out: a });
    if (x.type === "bill" && x.status === "settled" && x.method === "cash") ev.push({ d: x.settle_date ?? x.date, t: x, k: "bill", inn: 0, out: a });
    if (x.type === "cod" && x.status === "settled") ev.push({ d: x.settle_date ?? x.date, t: x, k: "cod", inn: Number(x.counted ?? 0), out: 0 });
    if (x.type === "shift" && x.status === "settled") { const net = r2(a + Number(x.diff ?? 0)); ev.push({ d: x.settle_date ?? x.date, t: x, k: "shift", inn: net > 0 ? net : 0, out: net < 0 ? -net : 0 }); }
    if (x.type === "count") ev.push({ d: x.date, t: x, k: "count", inn: x.adjust && (x.diff ?? 0) > 0 ? x.diff! : 0, out: x.adjust && (x.diff ?? 0) < 0 ? -x.diff! : 0 });
  }
  ev.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.t.created_at < b.t.created_at ? -1 : a.t.created_at > b.t.created_at ? 1 : Number(a.k === "set") - Number(b.k === "set"));
  let bal = 0;
  for (const e of ev) { bal = r2(bal + e.inn - e.out); e.bal = bal; }
  return ev;
}
export const balance = (tx: Tx[]) => { const e = events(tx); return e.length ? e[e.length - 1].bal! : 0; };
const live = (tx: Tx[]) => tx.filter((t) => !t.voided);
const openAdv = (tx: Tx[]) => live(tx).filter((x) => x.type === "advance" && x.status !== "settled");
export function monthStats(tx: Tx[], m: string) {
  const r = { spent: 0, gap: 0, byCategory: {} as Record<string, number>, byCode: {} as Record<string, number> };
  const add = (o: Record<string, number>, k: string, v: number) => (o[k] = r2((o[k] ?? 0) + v));
  for (const x of live(tx)) {
    if (x.type === "advance" && x.status === "settled" && x.settle_date?.startsWith(m)) {
      r.spent += x.spent ?? 0; if ((x.gap ?? 0) > 0.004) r.gap += x.gap!;
      add(r.byCategory, x.cat ?? "other", x.spent ?? 0); add(r.byCode, x.person ?? "?", x.spent ?? 0);
    }
    if (x.type === "reimburse" && x.date.startsWith(m)) {
      r.spent += x.amount ?? 0; add(r.byCategory, x.cat ?? "other", x.amount ?? 0); add(r.byCode, x.person ?? "?", x.amount ?? 0);
    }
  }
  r.spent = r2(r.spent); r.gap = r2(r.gap);
  return r;
}
export function alerts(tx: Tx[], rc: Rc[], st: St, today: string, m: string) {
  const A: string[] = [];
  for (const x of openAdv(tx)) { const a = days(x.date, today); if (a >= st.stale_days) A.push(`${x.person} has had ${x.given} EUR for ${a} days ("${x.activity ?? ""}") without settling`); }
  for (const x of live(tx)) {
    if (x.type === "advance" && st.cap > 0 && (x.given ?? 0) > st.cap && !x.note) A.push(`${x.person} received ${x.given} EUR, above the limit of ${st.cap} EUR per advance`);
    if (x.type === "advance" && x.status === "settled") {
      if ((x.gap ?? 0) > 0.004) A.push(`${x.gap} EUR missing from ${x.person}'s advance for "${x.activity ?? ""}" (${x.settle_date})`);
      else if ((x.gap ?? 0) < -0.004) A.push(`${x.person} returned ${-x.gap!} EUR more than expected for "${x.activity ?? ""}"`);
      if ((x.spent ?? 0) > 0 && !hasRec(x)) A.push(`No receipt for ${x.person}'s ${x.spent} EUR ("${x.activity ?? ""}")`);
    }
    if (x.type === "reimburse" && !hasRec(x)) A.push(`${x.amount} EUR paid back to ${x.person} without a receipt`);
  }
  const un = rc.filter((r) => !r.voided && !r.linked_tx).length;
  if (un) A.push(`${un} receipt photo(s) not linked to an entry`);
  const c = live(tx).filter((x) => x.type === "count").sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
  if (c && Math.abs(c.diff ?? 0) > 0.004) A.push(`Last cash count (${c.date}) was ${Math.abs(c.diff!)} EUR ${c.diff! < 0 ? "short" : "over"}`);
  if (live(tx).length) { if (!c) A.push("The cash box has never been counted"); else if (days(c.date, today) > 30) A.push(`No cash count for ${days(c.date, today)} days`); }
  const ms = monthStats(tx, m);
  if (st.budget > 0 && ms.spent > st.budget) A.push(`Spending in ${m} (${ms.spent} EUR) is above the monthly budget of ${st.budget} EUR`);
  return A;
}
export function teamTable(tx: Tx[], m: string) {
  const E: Record<string, { advanced: number; spent: number; changeReturned: number; paidBack: number; gap: number; open: number; missingReceipts: number }> = {};
  const g = (p: string) => E[p] ??= { advanced: 0, spent: 0, changeReturned: 0, paidBack: 0, gap: 0, open: 0, missingReceipts: 0 };
  for (const x of live(tx)) {
    const p = x.person ?? "?";
    if (x.type === "advance") {
      if (x.date.startsWith(m)) g(p).advanced += x.given ?? 0;
      if (x.status !== "settled") g(p).open++;
      if (x.status === "settled" && x.settle_date?.startsWith(m)) {
        const e = g(p); e.spent += x.spent ?? 0; e.changeReturned += x.change_returned ?? 0; e.paidBack += x.reimb ?? 0; e.gap += x.gap ?? 0;
        if ((x.spent ?? 0) > 0 && !hasRec(x)) e.missingReceipts++;
      }
    }
    if (x.type === "reimburse" && x.date.startsWith(m)) { const e = g(p); e.spent += x.amount ?? 0; e.paidBack += x.amount ?? 0; if (!hasRec(x)) e.missingReceipts++; }
  }
  for (const e of Object.values(E)) { e.advanced = r2(e.advanced); e.spent = r2(e.spent); e.changeReturned = r2(e.changeReturned); e.paidBack = r2(e.paidBack); e.gap = r2(e.gap); }
  return E;
}

// ---------- tools ----------
const TOOLS = [
  { name: "get_overview", description: "Cash-box balance, money out with educators, open advances with days open, this month's totals, limits, last count and the list of alerts.", input_schema: { type: "object", properties: { month: { type: "string", description: "YYYY-MM" } } } },
  { name: "list_entries", description: "Cash-book entries (max 120), optionally filtered by month (YYYY-MM), type (topup, advance, reimburse, count, sale, expense, refund, deposit, withdrawal, bill, cod, shift) or person code.", input_schema: { type: "object", properties: { month: { type: "string" }, type: { type: "string" }, code: { type: "string" } } } },
  { name: "list_receipts", description: "Uploaded receipt photos (max 100) with date, total, shop, educator code, receipt no. and whether they are linked to an entry.", input_schema: { type: "object", properties: {} } },
  { name: "business_summary", description: "For shops, supermarkets, logistics and offices, for a month (YYYY-MM): open tills, closed shifts per cashier (cash and card sales, over/short, refunds), cash on delivery still held by drivers and hand-in shortages, unpaid supplier invoices with due dates, deposits, and stock (products below minimum, expired or expiring goods, goods invoiced but not received, losses by reason, shrinkage %).", input_schema: { type: "object", properties: { month: { type: "string" } } } },
  { name: "team_summary", description: "Per educator code for a month (YYYY-MM): advanced, spent, change returned, paid back, gap, open advances, missing receipts.", input_schema: { type: "object", properties: { month: { type: "string" } }, required: ["month"] } },
];

function business(tx: Tx[], pr: Pr[], mv: Mv[], st: St, today: string, m: string) {
  const L = live(tx), tol = Math.max(Number(st.short_tolerance ?? 0), 0.004);
  const cashiers: Record<string, { shifts: number; cash: number; card: number; overShort: number; shortages: number; refunds: number; refundCount: number }> = {};
  const g = (p: string) => (cashiers[p] ??= { shifts: 0, cash: 0, card: 0, overShort: 0, shortages: 0, refunds: 0, refundCount: 0 });
  for (const x of L) {
    if (x.type === "shift" && x.status === "settled" && x.settle_date?.startsWith(m)) { const e = g(x.person ?? "?"); e.shifts++; e.cash = r2(e.cash + Number(x.amount ?? 0)); e.card = r2(e.card + Number(x.card ?? 0)); e.overShort = r2(e.overShort + Number(x.diff ?? 0)); if (Number(x.diff ?? 0) < -tol) e.shortages++; }
    if (x.type === "refund" && x.date.startsWith(m)) { const e = g(x.person ?? "?"); e.refunds = r2(e.refunds + Number(x.amount ?? 0)); e.refundCount++; }
  }
  const lv = mv.filter((x) => !x.voided);
  const qty = (id: string) => lv.filter((x) => x.product_id === id).reduce((a, x) => a + (x.kind === "in" ? Number(x.qty) : x.kind === "out" ? -Number(x.qty) : Number(x.diff ?? 0)), 0);
  const cost = (id: string) => Number(pr.find((p) => p.id === id)?.cost ?? 0);
  const losses: Record<string, number> = {}; let sold = 0;
  for (const x of lv.filter((y) => y.date.startsWith(m))) {
    if (x.kind === "out" && x.reason === "sale") sold += Number(x.qty) * cost(x.product_id);
    if (x.kind === "out" && ["waste", "damaged", "expired", "theft"].includes(x.reason ?? "")) losses[x.reason!] = r2((losses[x.reason!] ?? 0) + Number(x.qty) * cost(x.product_id));
    if (x.kind === "count" && Number(x.diff ?? 0) < 0) losses.countShortfall = r2((losses.countShortfall ?? 0) - Number(x.diff) * cost(x.product_id));
  }
  const lost = Object.values(losses).reduce((a, b) => a + b, 0);
  const products = pr.filter((p) => p.active !== false).map((p) => ({ name: p.name, qty: Math.round(qty(p.id) * 1000) / 1000, min: Number(p.min_qty), expiries: lv.filter((x) => x.product_id === p.id && x.kind === "in" && x.expiry).map((x) => x.expiry).slice(-3) }));
  return {
    businessType: st.business_type ?? "childcare", modules: st.modules, cashOnSiteLimit: st.cash_limit, refundLimit: st.refund_limit, tillTolerance: st.short_tolerance,
    openTills: L.filter((x) => x.type === "shift" && x.status === "open").map((x) => ({ till: x.activity, cashier: x.person, float: x.given, since: x.date })),
    cashiers,
    codHeldByDrivers: L.filter((x) => x.type === "cod" && x.status === "open").map((x) => ({ driver: x.person, ref: x.activity, amount: x.amount, since: x.date, days: days(x.date, today) })),
    codShortages: L.filter((x) => x.type === "cod" && x.status === "settled" && Number(x.diff ?? 0) < 0 && x.settle_date?.startsWith(m)).map((x) => ({ driver: x.person, ref: x.activity, short: -Number(x.diff), note: x.note })),
    unpaidInvoices: L.filter((x) => x.type === "bill" && x.status === "open").map((x) => ({ supplier: x.activity, no: x.receipt_no, amount: x.amount, due: x.due_date, daysLeft: x.due_date ? days(today, x.due_date) : null })),
    deposits: L.filter((x) => x.type === "deposit" && x.date.startsWith(m)).map((x) => ({ date: x.date, amount: x.amount, slip: x.receipt_no })),
    stock: {
      belowMinimum: products.filter((p) => p.min > 0 && p.qty <= p.min).map((p) => `${p.name}: ${p.qty} (min ${p.min})`),
      withExpiryDates: products.filter((p) => p.qty > 0 && p.expiries.length).map((p) => ({ name: p.name, qty: p.qty, expiries: p.expiries })),
      invoicedNotReceived: lv.filter((x) => x.kind === "in" && x.invoiced_qty != null && Number(x.invoiced_qty) > Number(x.qty) && days(x.date, today) <= 30).map((x) => ({ supplier: x.supplier, product: pr.find((p) => p.id === x.product_id)?.name, invoiced: x.invoiced_qty, received: x.qty, date: x.date })),
      lossesAtCost: losses, soldAtCost: r2(sold), shrinkagePct: sold + lost > 0 ? Math.round((lost / (sold + lost)) * 1000) / 10 : 0,
    },
  };
}

function runTool(name: string, input: Record<string, unknown>, tx: Tx[], rc: Rc[], st: St, today: string, pr: Pr[] = [], mv: Mv[] = []) {
  const m = typeof input.month === "string" && /^\d{4}-\d\d$/.test(input.month) ? input.month : today.slice(0, 7);
  const compact = (x: Tx) => ({ type: x.type, date: x.date, code: x.person, card: x.card, due: x.due_date, method: x.method, activity: x.activity, category: x.cat, given: x.given, amount: x.amount, status: x.status, settleDate: x.settle_date, receiptsTotal: x.spent, changeReturned: x.change_returned, paidBack: x.reimb, gap: x.gap, hasReceipt: hasRec(x), counted: x.counted, expected: x.expected, diff: x.diff, note: x.note });
  if (name === "get_overview") {
    const c = live(tx).filter((x) => x.type === "count").sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
    return { structure: st.name, today, balance: balance(tx), outWithEducators: r2(openAdv(tx).reduce((s, x) => s + (x.given ?? 0), 0)), openAdvances: openAdv(tx).map((x) => ({ code: x.person, activity: x.activity, given: x.given, date: x.date, daysOpen: days(x.date, today) })), month: m, monthTotals: monthStats(tx, m), monthlyBudget: st.budget, limitPerAdvance: st.cap, lastCount: c ? { date: c.date, diff: c.diff } : null, alerts: alerts(tx, rc, st, today, m) };
  }
  if (name === "list_entries") {
    const ty = typeof input.type === "string" ? input.type : "", code = typeof input.code === "string" ? input.code.toUpperCase() : "";
    return live(tx).filter((x) => (!input.month || x.date.startsWith(m) || x.settle_date?.startsWith(m)) && (!ty || x.type === ty) && (!code || x.person === code)).slice(-120).map(compact);
  }
  if (name === "list_receipts") return rc.filter((r) => !r.voided).slice(-100).map((r) => ({ uploaded: r.uploaded_at.slice(0, 10), date: r.date, total: r.total, shop: r.vendor, code: r.person, receiptNo: r.receipt_no, readByAI: r.ai_read, linked: !!r.linked_tx }));
  if (name === "team_summary") return teamTable(tx, m);
  if (name === "business_summary") return business(tx, pr, mv, st, today, m);
  throw new Error("unknown tool");
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "not_signed_in" }, 401);
  if (!KEY) return json({ error: "ai_not_configured" }, 503);
  let body: { structure_id?: string; lang?: string; messages?: { role: string; content: string }[]; today?: string };
  try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }
  const sid = String(body.structure_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(sid)) return json({ error: "bad_structure_id" }, 400);
  const lang = LANG[body.lang ?? "fr"] ?? "French";
  const msgs = (body.messages ?? []).filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim()).slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return json({ error: "no_question" }, 400);

  const h = { apikey: ANON, Authorization: auth };
  const get = (q: string) => fetch(`${SUPABASE_URL}/rest/v1/${q}`, { headers: h }).then((r) => r.json());
  const [sts, tx, rc, prRaw, mvRaw] = await Promise.all([
    get(`structures?id=eq.${sid}&select=id,name,stale_days,budget,cap,business_type,modules,cash_limit,refund_limit,short_tolerance`),
    get(`transactions?structure_id=eq.${sid}&select=*&order=created_at.asc&limit=5000`),
    get(`receipts?structure_id=eq.${sid}&select=id,date,total,vendor,person,receipt_no,ai_read,linked_tx,voided,uploaded_at&limit=5000`),
    get(`products?structure_id=eq.${sid}&select=id,name,barcode,unit,cost,price,min_qty,active&limit=5000`),
    get(`stock_moves?structure_id=eq.${sid}&select=product_id,date,kind,reason,qty,invoiced_qty,expiry,supplier,diff,voided,created_at&order=created_at.asc&limit=20000`),
  ]);
  const pr: Pr[] = Array.isArray(prRaw) ? prRaw : [];
  const mv: Mv[] = Array.isArray(mvRaw) ? mvRaw : [];
  const st: St | undefined = Array.isArray(sts) ? sts[0] : undefined;
  if (!st || !Array.isArray(tx) || !Array.isArray(rc)) return json({ error: "not_found" }, 404);
  const today = typeof body.today === "string" && /^\d{4}-\d\d-\d\d$/.test(body.today) ? body.today : new Date().toISOString().slice(0, 10);

  const bt = st.business_type ?? "childcare";
  const about = bt === "childcare"
    ? `The adjoint(e) de responsable gives educators cash advances for activities; educators come back with receipts (factures) and any change, or are paid back for receipts they paid themselves. Gap = cash given − receipts − change returned; a positive gap is unexplained missing money.`
    : `The book records all cash in and out: till shifts (opened with a float, closed with the register's Z totals and a drawer count; over/short = counted + safe drops − (float + cash sales − refunds/paid-outs)), cash sales, paid-outs, customer refunds, bank deposits, owner withdrawals, supplier invoices (paid in cash or by bank; only cash moves the book), cash on delivery collected by drivers, staff advances, and stock (goods received vs invoiced, sales, losses, counts). Watch for: repeated shortages by one cashier, many or large refunds, cash on site above the limit, deposits not made, late invoices, drivers holding cash, goods invoiced but not delivered, expired goods and shrinkage.`;
  const system = `You are Clara, the friendly cash assistant inside "Caisse Claire", the cash book of ${st.name}, ${BT[bt] ?? BT.office} in Luxembourg. ${about}
Today is ${today}. Amounts are euros.
Language: the app is set to ${lang}. Answer in ${lang} unless the user clearly writes in another language (French, Luxembourgish, German, English or Portuguese); then answer in that language.
Rules: use the tools before stating any figure; never invent numbers. People are identified only by codes (e.g. SI, MA, D-02): never ask for, guess or write real names. You cannot change data: if asked to record something, say which button to use in the app, in the user's language. Be concise and warm: short paragraphs or "-" bullet lines, no tables, no markdown headings. When you spot a risk, give the concrete next step. Suspected theft is a possibility to check, never an accusation.`;

  // deno-lint-ignore no-explicit-any
  const convo: any[] = msgs;
  for (let round = 0; round < 6; round++) {
    const ai = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 1200, system, tools: TOOLS, messages: convo }),
    });
    if (ai.status === 429) return json({ error: "rate_limited" }, 429);
    if (!ai.ok) return json({ error: "ai_failed", status: ai.status }, 502);
    const out = await ai.json();
    convo.push({ role: "assistant", content: out.content });
    // deno-lint-ignore no-explicit-any
    const uses = (out.content ?? []).filter((c: any) => c.type === "tool_use");
    if (out.stop_reason !== "tool_use" || !uses.length) {
      // deno-lint-ignore no-explicit-any
      const text = (out.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n").trim();
      return json({ text: text || "…" });
    }
    // deno-lint-ignore no-explicit-any
    convo.push({ role: "user", content: uses.map((u: any) => {
      try { return { type: "tool_result", tool_use_id: u.id, content: JSON.stringify(runTool(u.name, u.input ?? {}, tx, rc, st, today, pr, mv)).slice(0, 30000) }; }
      catch (e) { return { type: "tool_result", tool_use_id: u.id, content: String(e), is_error: true }; }
    }) });
  }
  return json({ error: "too_many_rounds" }, 500);
});

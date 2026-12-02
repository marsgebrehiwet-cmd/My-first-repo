// Caisse Claire — Clara, the cash-book assistant.
// POST { "structure_id": "<uuid>", "lang": "fr"|"lb"|"de"|"en", "messages": [{ "role": "user"|"assistant", "content": "..." }] }
// Reads the structure's book with the USER's token (row-level security applies), lets Claude call
// four read-only tools over it, and returns { "text": "..." }. Clara can never change data.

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
  voided: boolean; created_at: string;
};
type Rc = { id: string; date: string | null; total: number | null; vendor: string | null; person: string | null; receipt_no: string | null; ai_read: boolean; linked_tx: string | null; voided: boolean; uploaded_at: string };
type St = { id: string; name: string; stale_days: number; budget: number; cap: number };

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
  { name: "list_entries", description: "Cash-book entries (max 120), optionally filtered by month (YYYY-MM), type (topup, advance, reimburse, count) or educator code.", input_schema: { type: "object", properties: { month: { type: "string" }, type: { type: "string" }, code: { type: "string" } } } },
  { name: "list_receipts", description: "Uploaded receipt photos (max 100) with date, total, shop, educator code, receipt no. and whether they are linked to an entry.", input_schema: { type: "object", properties: {} } },
  { name: "team_summary", description: "Per educator code for a month (YYYY-MM): advanced, spent, change returned, paid back, gap, open advances, missing receipts.", input_schema: { type: "object", properties: { month: { type: "string" } }, required: ["month"] } },
];

function runTool(name: string, input: Record<string, unknown>, tx: Tx[], rc: Rc[], st: St, today: string) {
  const m = typeof input.month === "string" && /^\d{4}-\d\d$/.test(input.month) ? input.month : today.slice(0, 7);
  const compact = (x: Tx) => ({ type: x.type, date: x.date, code: x.person, activity: x.activity, category: x.cat, given: x.given, amount: x.amount, status: x.status, settleDate: x.settle_date, receiptsTotal: x.spent, changeReturned: x.change_returned, paidBack: x.reimb, gap: x.gap, hasReceipt: hasRec(x), counted: x.counted, expected: x.expected, diff: x.diff, note: x.note });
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
  const [sts, tx, rc] = await Promise.all([
    get(`structures?id=eq.${sid}&select=id,name,stale_days,budget,cap`),
    get(`transactions?structure_id=eq.${sid}&select=*&order=created_at.asc&limit=5000`),
    get(`receipts?structure_id=eq.${sid}&select=id,date,total,vendor,person,receipt_no,ai_read,linked_tx,voided,uploaded_at&limit=5000`),
  ]);
  const st: St | undefined = Array.isArray(sts) ? sts[0] : undefined;
  if (!st || !Array.isArray(tx) || !Array.isArray(rc)) return json({ error: "not_found" }, 404);
  const today = typeof body.today === "string" && /^\d{4}-\d\d-\d\d$/.test(body.today) ? body.today : new Date().toISOString().slice(0, 10);

  const system = `You are Clara, the friendly cash-box assistant inside "Caisse Claire", the petty-cash book of ${st.name}, a Maison Relais (childcare structure) in Luxembourg. The adjoint(e) de responsable gives educators cash advances for activities; educators come back with receipts (factures) and any change, or are paid back for receipts they paid themselves. Gap = cash given − receipts − change returned; a positive gap is unexplained missing money.
Today is ${today}. Amounts are euros.
Language: the app is set to ${lang}. Answer in ${lang} unless the user clearly writes in another language (French, Luxembourgish, German, English or Portuguese); then answer in that language.
Rules: use the tools before stating any figure; never invent numbers. Educators are identified only by codes (e.g. SI, ED-04): never ask for, guess or write real names. You cannot change data: if asked to record something, say which button to use in the app (Scan a receipt, Give advance, Pay back a receipt, Top up cash, Count the cash, Settle on an open advance), in the user's language. Be concise and warm: short paragraphs or "-" bullet lines, no tables, no markdown headings. When you spot a risk, give the concrete next step.`;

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
      try { return { type: "tool_result", tool_use_id: u.id, content: JSON.stringify(runTool(u.name, u.input ?? {}, tx, rc, st, today)).slice(0, 30000) }; }
      catch (e) { return { type: "tool_result", tool_use_id: u.id, content: String(e), is_error: true }; }
    }) });
  }
  return json({ error: "too_many_rounds" }, 500);
});

import { BusinessType, Module, normModules, normType } from './business';
import { I18n, days, normCode, r2 } from './i18n';

// Rows exactly as the database returns them (snake_case), shared with the server and the iOS app.
export type Role = 'admin' | 'contributor' | 'viewer';
export type Structure = {
  id: string; name: string; stale_days: number; budget: number; cap: number;
  business_type?: BusinessType | null; modules?: Module[] | null; cash_limit?: number | null; refund_limit?: number | null; short_tolerance?: number | null;
};
export type TxType = 'topup' | 'advance' | 'reimburse' | 'count' | 'sale' | 'expense' | 'refund' | 'deposit' | 'withdrawal' | 'bill' | 'cod' | 'shift';
export type Tx = {
  id: string; structure_id: string; type: TxType; date: string;
  shift_id?: string | null; card?: number | null; drops?: number | null; due_date?: string | null; method?: 'cash' | 'bank' | null;
  person?: string | null; activity?: string | null; cat?: string | null; amount?: number | null; given?: number | null;
  status?: 'open' | 'settled' | null; settle_date?: string | null; spent?: number | null; change_returned?: number | null;
  reimb?: number | null; gap?: number | null; counted?: number | null; expected?: number | null; diff?: number | null;
  adjust?: boolean | null; receipt_no?: string | null; receipt_id?: string | null; note?: string | null;
  voided?: boolean | null; void_reason?: string | null; created_by?: string | null; created_at?: string | null; settled_by?: string | null;
};
export type Receipt = {
  id: string; structure_id: string; storage_path: string; content_type: string; name?: string | null; person?: string | null;
  date?: string | null; total?: number | null; vendor?: string | null; receipt_no?: string | null; items?: string[] | null;
  ai_read?: boolean | null; linked_tx?: string | null; voided?: boolean | null; uploaded_by?: string | null; uploaded_at?: string | null;
};

export type Kind = 'topup' | 'adv' | 'set' | 'reimb' | 'count' | 'sale' | 'exp' | 'refund' | 'dep' | 'wd' | 'bill' | 'cod' | 'shift';
export type Ev = { key: string; d: string; t: Tx; k: Kind; inn: number; out: number; bal: number };
export type CashAlert = { level: 'red' | 'amber'; text: string; tx?: Tx; goReceipts?: boolean; goCount?: boolean; goTab?: 'stock' | 'bills' | 'tills' | 'deliveries'; goDeposit?: boolean };

export const typeOf = (st: Structure) => normType(st.business_type);
export const modsOf = (st: Structure) => normModules(st.modules, typeOf(st));
export const has = (st: Structure, m: Module) => modsOf(st).includes(m);
/** Money that left through a till during a shift: refunds and paid-outs linked to it. */
export const shiftOuts = (tx: Tx[], shiftId: string) => r2(live(tx).filter((x) => x.shift_id === shiftId && (x.type === 'refund' || x.type === 'expense')).reduce((a, x) => a + (x.amount ?? 0), 0));
/** The same closing rule the database trigger applies. Expected cash in the drawer = float + cash sales − refunds/paid-outs − safe drops. */
export function shiftMath(float: number, cashSales: number, outs: number, drops: number, counted: number) {
  const expected = r2(float + cashSales - outs - drops);
  return { expected, diff: r2(counted - expected) };
}
export type TeamRow = { code: string; advanced: number; spent: number; changeReturned: number; paidBack: number; gap: number; open: number; missing: number };

export const live = (tx: Tx[]) => tx.filter((x) => !x.voided);
export const liveReceipts = (rc: Receipt[]) => rc.filter((r) => !r.voided);
export const hasRec = (x: Tx) => !!(x.receipt_id || x.receipt_no);

export function events(tx: Tx[]): Ev[] {
  const ev: Ev[] = [];
  for (const x of live(tx)) {
    if (x.type === 'topup') ev.push({ key: x.id + 't', d: x.date, t: x, k: 'topup', inn: x.amount ?? 0, out: 0, bal: 0 });
    if (x.type === 'advance') {
      ev.push({ key: x.id + 'a', d: x.date, t: x, k: 'adv', inn: 0, out: x.given ?? 0, bal: 0 });
      if (x.status === 'settled') ev.push({ key: x.id + 's', d: x.settle_date ?? x.date, t: x, k: 'set', inn: x.change_returned ?? 0, out: x.reimb ?? 0, bal: 0 });
    }
    if (x.type === 'reimburse') ev.push({ key: x.id + 'r', d: x.date, t: x, k: 'reimb', inn: 0, out: x.amount ?? 0, bal: 0 });
    const amt = x.amount ?? 0;
    if (x.type === 'sale') ev.push({ key: x.id + 'S', d: x.date, t: x, k: 'sale', inn: amt, out: 0, bal: 0 });
    if (x.type === 'expense') ev.push({ key: x.id + 'E', d: x.date, t: x, k: 'exp', inn: 0, out: amt, bal: 0 });
    if (x.type === 'refund') ev.push({ key: x.id + 'R', d: x.date, t: x, k: 'refund', inn: 0, out: amt, bal: 0 });
    if (x.type === 'deposit') ev.push({ key: x.id + 'D', d: x.date, t: x, k: 'dep', inn: 0, out: amt, bal: 0 });
    if (x.type === 'withdrawal') ev.push({ key: x.id + 'W', d: x.date, t: x, k: 'wd', inn: 0, out: amt, bal: 0 });
    if (x.type === 'bill' && x.status === 'settled' && x.method === 'cash') ev.push({ key: x.id + 'B', d: x.settle_date ?? x.date, t: x, k: 'bill', inn: 0, out: amt, bal: 0 });
    if (x.type === 'cod' && x.status === 'settled') ev.push({ key: x.id + 'C', d: x.settle_date ?? x.date, t: x, k: 'cod', inn: x.counted ?? 0, out: 0, bal: 0 });
    if (x.type === 'shift' && x.status === 'settled') {
      const net = r2(amt + (x.diff ?? 0));
      ev.push({ key: x.id + 'Z', d: x.settle_date ?? x.date, t: x, k: 'shift', inn: net > 0 ? net : 0, out: net < 0 ? -net : 0, bal: 0 });
    }
    if (x.type === 'count') {
      const d = x.diff ?? 0, adj = !!x.adjust;
      ev.push({ key: x.id + 'c', d: x.date, t: x, k: 'count', inn: adj && d > 0 ? d : 0, out: adj && d < 0 ? -d : 0, bal: 0 });
    }
  }
  ev.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : (a.t.created_at ?? '') < (b.t.created_at ?? '') ? -1 : (a.t.created_at ?? '') > (b.t.created_at ?? '') ? 1 : Number(a.k === 'set') - Number(b.k === 'set')));
  let bal = 0;
  for (const e of ev) { bal = r2(bal + e.inn - e.out); e.bal = bal; }
  return ev;
}

export const balance = (tx: Tx[]) => { const e = events(tx); return e.length ? e[e.length - 1].bal : 0; };
export const openAdvances = (tx: Tx[]) => live(tx).filter((x) => x.type === 'advance' && x.status !== 'settled').sort((a, b) => (a.date < b.date ? -1 : 1));
export const outWithEducators = (tx: Tx[]) => r2(openAdvances(tx).reduce((s, x) => s + (x.given ?? 0), 0));
export const lastCount = (tx: Tx[]) => live(tx).filter((x) => x.type === 'count').sort((a, b) => ((a.created_at ?? '') < (b.created_at ?? '') ? 1 : -1))[0];
export const codes = (tx: Tx[]) => [...new Set(live(tx).map((x) => x.person).filter(Boolean) as string[])].sort();

export function monthStats(tx: Tx[], m: string) {
  const r = { spent: 0, gap: 0, income: 0, card: 0, refunds: 0, overShort: 0, deposits: 0, byCategory: {} as Record<string, number>, byCode: {} as Record<string, number> };
  const add = (o: Record<string, number>, k: string, v: number) => (o[k] = r2((o[k] ?? 0) + v));
  const spend = (x: Tx, v: number) => { r.spent += v; add(r.byCategory, x.cat ?? 'other', v); if (x.person) add(r.byCode, x.person, v); };
  for (const x of live(tx)) {
    if (x.type === 'advance' && x.status === 'settled' && x.settle_date?.startsWith(m)) {
      if ((x.gap ?? 0) > 0.004) r.gap += x.gap ?? 0;
      r.spent += x.spent ?? 0; add(r.byCategory, x.cat ?? 'other', x.spent ?? 0); add(r.byCode, x.person ?? '?', x.spent ?? 0);
    }
    if (x.type === 'reimburse' && x.date.startsWith(m)) { r.spent += x.amount ?? 0; add(r.byCategory, x.cat ?? 'other', x.amount ?? 0); add(r.byCode, x.person ?? '?', x.amount ?? 0); }
    if (x.type === 'expense' && x.date.startsWith(m)) spend(x, x.amount ?? 0);
    if (x.type === 'bill' && x.status === 'settled' && x.settle_date?.startsWith(m)) { r.spent += x.amount ?? 0; add(r.byCategory, x.cat ?? 'goods', x.amount ?? 0); }
    if (x.type === 'sale' && x.date.startsWith(m)) r.income += x.amount ?? 0;
    if (x.type === 'cod' && x.status === 'settled' && x.settle_date?.startsWith(m)) { r.income += x.counted ?? 0; if ((x.diff ?? 0) < -0.004) r.gap += -(x.diff ?? 0); }
    if (x.type === 'shift' && x.status === 'settled' && x.settle_date?.startsWith(m)) { r.income += x.amount ?? 0; r.card += x.card ?? 0; r.overShort += x.diff ?? 0; if ((x.diff ?? 0) < -0.004) r.gap += -(x.diff ?? 0); }
    if (x.type === 'refund' && x.date.startsWith(m)) r.refunds += x.amount ?? 0;
    if (x.type === 'deposit' && x.date.startsWith(m)) r.deposits += x.amount ?? 0;
  }
  r.spent = r2(r.spent); r.gap = r2(r.gap); r.income = r2(r.income); r.card = r2(r.card); r.refunds = r2(r.refunds); r.overShort = r2(r.overShort); r.deposits = r2(r.deposits);
  return r;
}

export type CashierRow = { code: string; shifts: number; sales: number; card: number; overShort: number; shorts: number; refunds: number; refundCount: number };
/** Per cashier for a month: closed shifts, cash and card sales, over/short, refunds. */
export function cashiers(tx: Tx[], m: string, tol = 0): CashierRow[] {
  const E: Record<string, CashierRow> = {};
  const g = (p: string) => (E[p] ??= { code: p, shifts: 0, sales: 0, card: 0, overShort: 0, shorts: 0, refunds: 0, refundCount: 0 });
  for (const x of live(tx)) {
    const p = x.person ?? '?';
    if (x.type === 'shift' && x.status === 'settled' && x.settle_date?.startsWith(m)) {
      const e = g(p); e.shifts++; e.sales += x.amount ?? 0; e.card += x.card ?? 0; e.overShort += x.diff ?? 0; if ((x.diff ?? 0) < -Math.max(tol, 0.004)) e.shorts++;
    }
    if (x.type === 'refund' && x.date.startsWith(m)) { const e = g(p); e.refunds += x.amount ?? 0; e.refundCount++; }
  }
  return Object.values(E).map((e) => ({ ...e, sales: r2(e.sales), card: r2(e.card), overShort: r2(e.overShort), refunds: r2(e.refunds) })).sort((a, b) => a.code.localeCompare(b.code));
}

export type DriverRow = { code: string; open: number; openAmount: number; collected: number; short: number };
export function drivers(tx: Tx[], m: string): DriverRow[] {
  const E: Record<string, DriverRow> = {};
  const g = (p: string) => (E[p] ??= { code: p, open: 0, openAmount: 0, collected: 0, short: 0 });
  for (const x of live(tx)) {
    if (x.type !== 'cod') continue;
    const e = g(x.person ?? '?');
    if (x.status !== 'settled') { e.open++; e.openAmount += x.amount ?? 0; }
    else if (x.settle_date?.startsWith(m)) { e.collected += x.counted ?? 0; if ((x.diff ?? 0) < 0) e.short += -(x.diff ?? 0); }
  }
  return Object.values(E).map((e) => ({ ...e, openAmount: r2(e.openAmount), collected: r2(e.collected), short: r2(e.short) })).sort((a, b) => a.code.localeCompare(b.code));
}

export const openShifts = (tx: Tx[]) => live(tx).filter((x) => x.type === 'shift' && x.status !== 'settled').sort((a, b) => (a.date < b.date ? -1 : 1));
export const openCod = (tx: Tx[]) => live(tx).filter((x) => x.type === 'cod' && x.status !== 'settled').sort((a, b) => (a.date < b.date ? -1 : 1));
export const openBills = (tx: Tx[]) => live(tx).filter((x) => x.type === 'bill' && x.status !== 'settled').sort((a, b) => ((a.due_date ?? a.date) < (b.due_date ?? b.date) ? -1 : 1));
export const lastDeposit = (tx: Tx[]) => live(tx).filter((x) => x.type === 'deposit').sort((a, b) => (a.date < b.date ? 1 : -1))[0];

/** One day's till summary (a "Z report" for the whole structure). */
export function dayReport(tx: Tx[], d: string) {
  const r = { shifts: [] as Tx[], cashSales: 0, card: 0, otherSales: 0, refunds: 0, paidOuts: 0, overShort: 0, deposits: 0, cod: 0 };
  for (const x of live(tx)) {
    if (x.type === 'shift' && x.status === 'settled' && x.settle_date === d) { r.shifts.push(x); r.cashSales += x.amount ?? 0; r.card += x.card ?? 0; r.overShort += x.diff ?? 0; }
    if (x.date !== d) continue;
    if (x.type === 'sale') r.otherSales += x.amount ?? 0;
    if (x.type === 'refund') r.refunds += x.amount ?? 0;
    if (x.type === 'expense') r.paidOuts += x.amount ?? 0;
    if (x.type === 'deposit') r.deposits += x.amount ?? 0;
  }
  for (const x of live(tx)) if (x.type === 'cod' && x.status === 'settled' && x.settle_date === d) r.cod += x.counted ?? 0;
  for (const k of ['cashSales', 'card', 'otherSales', 'refunds', 'paidOuts', 'overShort', 'deposits', 'cod'] as const) r[k] = r2(r[k]);
  return r;
}

export function team(tx: Tx[], m: string): TeamRow[] {
  const E: Record<string, TeamRow> = {};
  const g = (p: string) => (E[p] ??= { code: p, advanced: 0, spent: 0, changeReturned: 0, paidBack: 0, gap: 0, open: 0, missing: 0 });
  for (const x of live(tx)) {
    const p = x.person ?? '?';
    if (x.type === 'advance') {
      if (x.date.startsWith(m)) g(p).advanced += x.given ?? 0;
      if (x.status !== 'settled') g(p).open++;
      if (x.status === 'settled' && x.settle_date?.startsWith(m)) {
        const e = g(p); e.spent += x.spent ?? 0; e.changeReturned += x.change_returned ?? 0; e.paidBack += x.reimb ?? 0; e.gap += x.gap ?? 0;
        if ((x.spent ?? 0) > 0 && !hasRec(x)) e.missing++;
      }
    }
    if (x.type === 'reimburse' && x.date.startsWith(m)) { const e = g(p); e.spent += x.amount ?? 0; e.paidBack += x.amount ?? 0; if (!hasRec(x)) e.missing++; }
  }
  return Object.values(E).map((e) => ({ ...e, advanced: r2(e.advanced), spent: r2(e.spent), changeReturned: r2(e.changeReturned), paidBack: r2(e.paidBack), gap: r2(e.gap) }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

export function alerts(tx: Tx[], rc: Receipt[], st: Structure, m: string, now: string, l: I18n): CashAlert[] {
  const A: CashAlert[] = [];
  const act = (x: Tx) => x.activity || l.t('act_default');
  for (const x of openAdvances(tx)) {
    const a = days(x.date, now);
    if (a >= st.stale_days) A.push({ level: 'red', tx: x, text: l.t('al_stale', { who: x.person ?? '?', amt: l.eur(x.given ?? 0), n: a, act: act(x) }) });
  }
  for (const x of live(tx)) {
    if (x.type === 'advance') {
      if (st.cap > 0 && (x.given ?? 0) > st.cap && !x.note) A.push({ level: 'amber', tx: x, text: l.t('al_cap', { who: x.person ?? '?', amt: l.eur(x.given ?? 0), cap: l.eur(st.cap) }) });
      if (x.status === 'settled') {
        const gp = x.gap ?? 0;
        if (gp > 0.004) A.push({ level: 'red', tx: x, text: l.t('al_gap', { amt: l.eur(gp), who: x.person ?? '?', act: act(x), d: l.day(x.settle_date) }) });
        else if (gp < -0.004) A.push({ level: 'amber', tx: x, text: l.t('al_over', { who: x.person ?? '?', amt: l.eur(-gp), act: act(x) }) });
        if ((x.spent ?? 0) > 0 && !hasRec(x)) A.push({ level: 'amber', tx: x, text: l.t('al_norec', { who: x.person ?? '?', amt: l.eur(x.spent ?? 0), act: act(x) }) });
      }
    }
    if (x.type === 'expense' && !hasRec(x) && days(x.date, now) <= 60) A.push({ level: 'amber', tx: x, text: l.t('al_exp_norec', { amt: l.eur(x.amount ?? 0), who: x.activity || x.person || '?' }) });
    if (x.type === 'reimburse' && !hasRec(x)) A.push({ level: 'amber', tx: x, text: l.t('al_reimb_norec', { amt: l.eur(x.amount ?? 0), who: x.person ?? '?' }) });
  }
  const un = liveReceipts(rc).filter((r) => !r.linked_tx).length;
  if (un) A.push({ level: 'amber', goReceipts: true, text: l.t('al_unlinked', { n: un }) });
  const c = lastCount(tx);
  if (c && Math.abs(c.diff ?? 0) > 0.004) A.push({ level: 'red', tx: c, text: l.t((c.diff ?? 0) < 0 ? 'al_count_short' : 'al_count_over', { d: l.day(c.date), amt: l.eur(Math.abs(c.diff ?? 0)) }) + (c.adjust ? l.t('al_adj') : '') });
  if (live(tx).length) {
    if (!c) A.push({ level: 'amber', goCount: true, text: l.t('al_nevercount') });
    else if (days(c.date, now) > 30) A.push({ level: 'amber', goCount: true, text: l.t('al_nocount', { n: days(c.date, now) }) });
  }
  const ms = monthStats(tx, m);
  if (st.budget > 0 && ms.spent > st.budget) A.push({ level: 'red', text: l.t('al_budget', { m: l.month(m), amt: l.eur(ms.spent), b: l.eur(st.budget) }) });
  A.push(...businessAlerts(tx, st, m, now, l));
  return A;
}

/** Problems shops, supermarkets, logistics and offices run into with cash. */
export function businessAlerts(tx: Tx[], st: Structure, m: string, now: string, l: I18n): CashAlert[] {
  const A: CashAlert[] = [];
  const tol = Math.max(st.short_tolerance ?? 0, 0.004);
  const L = live(tx);
  // Tills: shifts left open, shortages beyond tolerance, repeat shortages by the same cashier.
  for (const x of openShifts(tx)) {
    const a = days(x.date, now);
    if (a >= 1) A.push({ level: 'amber', tx: x, text: l.t('al_shift_open', { till: x.activity || l.t('till_default'), who: x.person ?? '?', n: a }) });
  }
  const recent = L.filter((x) => x.type === 'shift' && x.status === 'settled' && days(x.settle_date ?? x.date, now) <= 30);
  for (const x of recent) {
    const d = x.diff ?? 0;
    if (d < -tol) A.push({ level: 'red', tx: x, text: l.t('al_shift_short', { till: x.activity || l.t('till_default'), who: x.person ?? '?', amt: l.eur(-d), d: l.day(x.settle_date) }) });
    else if (d > tol) A.push({ level: 'amber', tx: x, text: l.t('al_shift_over', { till: x.activity || l.t('till_default'), who: x.person ?? '?', amt: l.eur(d), d: l.day(x.settle_date) }) });
  }
  const shortBy: Record<string, number[]> = {};
  for (const x of recent) if ((x.diff ?? 0) < -tol) (shortBy[x.person ?? '?'] ??= []).push(-(x.diff ?? 0));
  for (const [who, v] of Object.entries(shortBy)) if (v.length >= 2) A.push({ level: 'red', goTab: 'tills', text: l.t('al_repeat_short', { who, n: v.length, amt: l.eur(r2(v.reduce((a, b) => a + b, 0))) }) });
  // Refunds: above the limit, or a high share of one cashier's sales (a classic till fraud).
  const rl = st.refund_limit ?? 0;
  for (const x of L) if (x.type === 'refund' && rl > 0 && (x.amount ?? 0) > rl && days(x.date, now) <= 30) A.push({ level: 'amber', tx: x, text: l.t('al_refund_big', { who: x.person ?? '?', amt: l.eur(x.amount ?? 0), lim: l.eur(rl) }) });
  for (const c of cashiers(tx, m, st.short_tolerance ?? 0)) {
    if (c.refundCount >= 3 && c.sales > 0 && c.refunds / c.sales > 0.05) A.push({ level: 'amber', goTab: 'tills', text: l.t('al_refund_share', { who: c.code, n: c.refundCount, p: Math.round((c.refunds / c.sales) * 100) }) });
  }
  // Too much cash on site, or no bank deposit for a week while money comes in.
  const bal = balance(tx), lim = st.cash_limit ?? 0;
  if (lim > 0 && bal > lim) A.push({ level: 'amber', goDeposit: true, text: l.t('al_cash_high', { amt: l.eur(bal), lim: l.eur(lim) }) });
  const takes = L.some((x) => (x.type === 'sale' || x.type === 'shift' || x.type === 'cod') && days(x.settle_date ?? x.date, now) <= 7);
  const dep = lastDeposit(tx);
  if (takes && lim > 0 && bal > lim / 2 && (!dep || days(dep.date, now) > 7)) A.push({ level: 'amber', goDeposit: true, text: dep ? l.t('al_no_deposit', { n: days(dep.date, now) }) : l.t('al_never_deposit') });
  // Supplier invoices due or overdue.
  for (const x of openBills(tx)) {
    if (!x.due_date) continue;
    const left = days(now, x.due_date);
    if (left < 0) A.push({ level: 'red', tx: x, text: l.t('al_bill_late', { who: x.activity ?? '?', amt: l.eur(x.amount ?? 0), n: -left }) });
    else if (left <= 3) A.push({ level: 'amber', tx: x, text: l.t('al_bill_due', { who: x.activity ?? '?', amt: l.eur(x.amount ?? 0), d: l.day(x.due_date) }) });
  }
  // Cash on delivery: drivers holding money too long, or handing in less than collected.
  for (const x of openCod(tx)) {
    const a = days(x.date, now);
    if (a >= Math.min(st.stale_days, 2)) A.push({ level: 'red', tx: x, text: l.t('al_cod_open', { who: x.person ?? '?', amt: l.eur(x.amount ?? 0), n: a, ref: x.activity || x.receipt_no || '' }) });
  }
  for (const x of L) if (x.type === 'cod' && x.status === 'settled' && (x.diff ?? 0) < -0.004 && days(x.settle_date ?? x.date, now) <= 30) A.push({ level: 'red', tx: x, text: l.t('al_cod_short', { who: x.person ?? '?', amt: l.eur(-(x.diff ?? 0)), ref: x.activity || x.receipt_no || '' }) });
  // Many cancelled entries in a month is a warning sign on its own.
  const voids = tx.filter((x) => x.voided && (x.date.startsWith(m))).length;
  if (voids >= 5) A.push({ level: 'amber', text: l.t('al_voids', { n: voids, m: l.month(m) }) });
  return A;
}

/** Entries a receipt may belong to, best first. A score ≥ 4 means the amount matches. */
export function candidates(tx: Tx[], r: Pick<Receipt, 'total' | 'person' | 'date'>) {
  return live(tx).filter((x) => ['advance', 'reimburse', 'expense', 'bill', 'refund'].includes(x.type)).map((x) => {
    let s = 0;
    const a = x.type !== 'advance' ? x.amount ?? 0 : x.status === 'settled' ? x.spent ?? 0 : x.given ?? 0;
    if (r.total != null && Math.abs(a - r.total) < 0.011) s += 4;
    if (r.person && x.person === normCode(r.person)) s += 2;
    if (!hasRec(x)) s += 1;
    if ((x.type === 'advance' || x.type === 'bill') && x.status !== 'settled') s += 1;
    if (r.date && Math.abs(days(r.date, x.settle_date ?? x.date)) <= 3) s += 1;
    return { tx: x, score: s };
  }).sort((a, b) => b.score - a.score || (a.tx.date < b.tx.date ? 1 : -1)).slice(0, 60);
}

export function movement(e: Ev, l: I18n) {
  if (e.k === 'count') return l.t(e.t.adjust && e.t.diff ? 'mv_countadj' : 'mv_count');
  return l.t({ topup: 'mv_topup', adv: 'mv_adv', set: 'mv_set', reimb: 'mv_reimb', sale: 'mv_sale', exp: 'mv_exp', refund: 'mv_refund', dep: 'mv_dep', wd: 'mv_wd', bill: 'mv_bill', cod: 'mv_cod', shift: 'mv_shift' }[e.k]);
}

export function entryLabel(x: Tx, l: I18n) {
  const when = l.day(x.type === 'advance' && x.status === 'settled' ? x.settle_date : x.date);
  const what = x.type === 'advance'
    ? x.status === 'settled' ? l.t('tl_adv_set', { amt: l.eur(x.spent ?? 0) }) : l.t('tl_adv_open', { amt: l.eur(x.given ?? 0) })
    : x.type === 'reimburse' ? l.t('tl_reimb', { amt: l.eur(x.amount ?? 0) }) : `${l.t('ty_' + x.type)} ${l.eur(x.amount ?? 0)}`;
  return [when, x.person, what, x.activity].filter(Boolean).join(' · ') + (hasRec(x) ? ' ✓' : '');
}

/** The same settlement rule the database trigger applies. */
export function settleMath(given: number, spent: number, change: number) {
  if (spent > given) return { change_returned: 0, reimb: r2(spent - given), gap: 0 };
  return { change_returned: change, reimb: 0, gap: r2(given - spent - change) };
}

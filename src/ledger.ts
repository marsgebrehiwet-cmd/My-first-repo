import { I18n, days, normCode, r2 } from './i18n';

// Rows exactly as the database returns them (snake_case), shared with the server and the iOS app.
export type Role = 'admin' | 'contributor' | 'viewer';
export type Structure = { id: string; name: string; stale_days: number; budget: number; cap: number };
export type Tx = {
  id: string; structure_id: string; type: 'topup' | 'advance' | 'reimburse' | 'count'; date: string;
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

export type Kind = 'topup' | 'adv' | 'set' | 'reimb' | 'count';
export type Ev = { key: string; d: string; t: Tx; k: Kind; inn: number; out: number; bal: number };
export type CashAlert = { level: 'red' | 'amber'; text: string; tx?: Tx; goReceipts?: boolean; goCount?: boolean };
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
  const r = { spent: 0, gap: 0, byCategory: {} as Record<string, number>, byCode: {} as Record<string, number> };
  const add = (o: Record<string, number>, k: string, v: number) => (o[k] = r2((o[k] ?? 0) + v));
  for (const x of live(tx)) {
    if (x.type === 'advance' && x.status === 'settled' && x.settle_date?.startsWith(m)) {
      r.spent += x.spent ?? 0; if ((x.gap ?? 0) > 0.004) r.gap += x.gap ?? 0;
      add(r.byCategory, x.cat ?? 'other', x.spent ?? 0); add(r.byCode, x.person ?? '?', x.spent ?? 0);
    }
    if (x.type === 'reimburse' && x.date.startsWith(m)) {
      r.spent += x.amount ?? 0; add(r.byCategory, x.cat ?? 'other', x.amount ?? 0); add(r.byCode, x.person ?? '?', x.amount ?? 0);
    }
  }
  r.spent = r2(r.spent); r.gap = r2(r.gap);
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
  return A;
}

/** Entries a receipt may belong to, best first. A score ≥ 4 means the amount matches. */
export function candidates(tx: Tx[], r: Pick<Receipt, 'total' | 'person' | 'date'>) {
  return live(tx).filter((x) => x.type === 'advance' || x.type === 'reimburse').map((x) => {
    let s = 0;
    const a = x.type === 'reimburse' ? x.amount ?? 0 : x.status === 'settled' ? x.spent ?? 0 : x.given ?? 0;
    if (r.total != null && Math.abs(a - r.total) < 0.011) s += 4;
    if (r.person && x.person === normCode(r.person)) s += 2;
    if (!hasRec(x)) s += 1;
    if (x.type === 'advance' && x.status !== 'settled') s += 1;
    if (r.date && Math.abs(days(r.date, x.settle_date ?? x.date)) <= 3) s += 1;
    return { tx: x, score: s };
  }).sort((a, b) => b.score - a.score || (a.tx.date < b.tx.date ? 1 : -1)).slice(0, 60);
}

export function movement(e: Ev, l: I18n) {
  if (e.k === 'count') return l.t(e.t.adjust && e.t.diff ? 'mv_countadj' : 'mv_count');
  return l.t({ topup: 'mv_topup', adv: 'mv_adv', set: 'mv_set', reimb: 'mv_reimb' }[e.k]);
}

export function entryLabel(x: Tx, l: I18n) {
  const when = l.day(x.type === 'advance' && x.status === 'settled' ? x.settle_date : x.date);
  const what = x.type === 'advance'
    ? x.status === 'settled' ? l.t('tl_adv_set', { amt: l.eur(x.spent ?? 0) }) : l.t('tl_adv_open', { amt: l.eur(x.given ?? 0) })
    : l.t('tl_reimb', { amt: l.eur(x.amount ?? 0) });
  return `${when} · ${x.person ?? '?'} · ${what} · ${x.activity ?? ''}${hasRec(x) ? ' ✓' : ''}`;
}

/** The same settlement rule the database trigger applies. */
export function settleMath(given: number, spent: number, change: number) {
  if (spent > given) return { change_returned: 0, reimb: r2(spent - given), gap: 0 };
  return { change_returned: change, reimb: 0, gap: r2(given - spent - change) };
}

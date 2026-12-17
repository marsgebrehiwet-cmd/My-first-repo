import { LOSS_REASONS } from './business';
import { I18n, days, r2 } from './i18n';
import type { CashAlert } from './ledger';

// Goods in and out: products, deliveries received, sales/losses, stock counts and shrinkage.
export type Product = {
  id: string; structure_id: string; name: string; sku?: string | null; barcode?: string | null; unit?: string | null;
  cost: number; price: number; min_qty: number; active?: boolean | null; created_at?: string | null;
};
export type StockMove = {
  id: string; structure_id: string; product_id: string; date: string; kind: 'in' | 'out' | 'count';
  reason?: string | null; qty: number; invoiced_qty?: number | null; unit_cost?: number | null; expiry?: string | null;
  supplier?: string | null; receipt_no?: string | null; person?: string | null; counted?: number | null; expected?: number | null; diff?: number | null;
  note?: string | null; voided?: boolean | null; void_reason?: string | null; created_by?: string | null; created_at?: string | null;
};

export const liveMoves = (mv: StockMove[]) => mv.filter((m) => !m.voided);
const byTime = (a: StockMove, b: StockMove) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.created_at ?? '') < (b.created_at ?? '') ? -1 : 1);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Quantity on hand: received − taken out, corrected by every count (the database computes the same). */
export function qtyOf(mv: StockMove[], productId: string): number {
  let q = 0;
  for (const m of liveMoves(mv).filter((x) => x.product_id === productId).sort(byTime)) {
    if (m.kind === 'in') q += m.qty; else if (m.kind === 'out') q -= m.qty; else q += m.diff ?? 0;
  }
  return r3(q);
}

/** Earliest expiry date of the goods still on the shelf, assuming first in, first out. */
export function nextExpiry(mv: StockMove[], productId: string): string | null {
  let left = qtyOf(mv, productId);
  if (left <= 0) return null;
  let soonest: string | null = null;
  const ins = liveMoves(mv).filter((x) => x.product_id === productId && x.kind === 'in').sort(byTime).reverse();
  for (const m of ins) {
    if (left <= 0) break;
    if (m.expiry && (!soonest || m.expiry < soonest)) soonest = m.expiry;
    left -= m.qty;
  }
  return soonest;
}

export type StockRow = { p: Product; qty: number; value: number; low: boolean; expiry: string | null };
export function stockRows(products: Product[], mv: StockMove[]): StockRow[] {
  return products.filter((p) => p.active !== false).map((p) => {
    const qty = qtyOf(mv, p.id);
    return { p, qty, value: r2(Math.max(qty, 0) * p.cost), low: p.min_qty > 0 && qty <= p.min_qty, expiry: nextExpiry(mv, p.id) };
  }).sort((a, b) => a.p.name.localeCompare(b.p.name));
}

/** Month summary: received, sold, lost (waste, damage, expiry, theft, count shortfalls) and the shrinkage rate, all at cost. */
export function stockMonth(products: Product[], mv: StockMove[], m: string) {
  const cost = (id: string) => products.find((p) => p.id === id)?.cost ?? 0;
  const r = { received: 0, sold: 0, lost: 0, gained: 0, byReason: {} as Record<string, number>, shrinkPct: 0 };
  for (const x of liveMoves(mv)) {
    if (!x.date.startsWith(m)) continue;
    const c = x.unit_cost ?? cost(x.product_id);
    if (x.kind === 'in') r.received += x.qty * c;
    if (x.kind === 'out' && x.reason === 'sale') r.sold += x.qty * cost(x.product_id);
    if (x.kind === 'out' && LOSS_REASONS.includes(x.reason ?? '')) { const v = x.qty * cost(x.product_id); r.lost += v; r.byReason[x.reason!] = r2((r.byReason[x.reason!] ?? 0) + v); }
    if (x.kind === 'count' && (x.diff ?? 0) < 0) { const v = -(x.diff ?? 0) * cost(x.product_id); r.lost += v; r.byReason.count = r2((r.byReason.count ?? 0) + v); }
    if (x.kind === 'count' && (x.diff ?? 0) > 0) r.gained += (x.diff ?? 0) * cost(x.product_id);
  }
  r.received = r2(r.received); r.sold = r2(r.sold); r.lost = r2(r.lost); r.gained = r2(r.gained);
  const base = r.sold + r.lost;
  r.shrinkPct = base > 0 ? Math.round((r.lost / base) * 1000) / 10 : 0;
  return r;
}

export function findByCode(products: Product[], code: string): Product | undefined {
  const c = code.trim();
  if (!c) return undefined;
  return products.find((p) => p.active !== false && (p.barcode === c || (p.sku ?? '').toLowerCase() === c.toLowerCase()));
}

export function stockAlerts(products: Product[], mv: StockMove[], m: string, now: string, l: I18n): CashAlert[] {
  const A: CashAlert[] = [];
  const rows = stockRows(products, mv);
  const low = rows.filter((r) => r.low);
  if (low.length) A.push({ level: 'amber', goTab: 'stock', text: l.t('al_low', { n: low.length, list: low.slice(0, 3).map((r) => `${r.p.name} (${r.qty})`).join(', ') }) });
  const expired = rows.filter((r) => r.expiry && r.expiry < now && r.qty > 0);
  if (expired.length) A.push({ level: 'red', goTab: 'stock', text: l.t('al_expired', { n: expired.length, list: expired.slice(0, 3).map((r) => r.p.name).join(', ') }) });
  const soon = rows.filter((r) => r.expiry && r.expiry >= now && days(now, r.expiry) <= 7 && r.qty > 0);
  if (soon.length) A.push({ level: 'amber', goTab: 'stock', text: l.t('al_expiring', { n: soon.length, list: soon.slice(0, 3).map((r) => `${r.p.name} ${l.day(r.expiry)}`).join(', ') }) });
  for (const x of liveMoves(mv)) {
    if (x.kind === 'in' && x.invoiced_qty != null && x.invoiced_qty - x.qty > 0.0005 && days(x.date, now) <= 30) {
      const p = products.find((y) => y.id === x.product_id);
      const missing = r3(x.invoiced_qty - x.qty);
      A.push({ level: 'red', goTab: 'stock', text: l.t('al_receive_gap', { who: x.supplier || '?', p: p?.name ?? '?', inv: x.invoiced_qty, got: x.qty, amt: l.eur(missing * (x.unit_cost ?? p?.cost ?? 0)) }) });
    }
  }
  const sm = stockMonth(products, mv, m);
  if (sm.lost > 0 && sm.shrinkPct >= 2) A.push({ level: sm.shrinkPct >= 5 ? 'red' : 'amber', goTab: 'stock', text: l.t('al_shrink', { p: String(sm.shrinkPct).replace('.', l.lang === 'en' ? '.' : ','), amt: l.eur(sm.lost), m: l.month(m) }) });
  return A;
}

import assert from 'node:assert/strict';
import { tabsFor, moreFor, DEFAULT_MODULES } from '../src/business';
import { demoBooks } from '../src/demo';
import { I18n } from '../src/i18n';
import { Structure, Tx, alerts, balance, businessAlerts, cashiers, dayReport, drivers, events, monthStats, shiftMath, shiftOuts } from '../src/ledger';
import { Product, StockMove, nextExpiry, qtyOf, stockAlerts, stockMonth, stockRows } from '../src/stock';

let n = 0; const ok = (name: string, f: () => void) => { f(); n++; console.log('ok', name); };
const base = { structure_id: 's', voided: false } as const;
const fr = new I18n('fr');
const shop: Structure = { id: 's', name: 'Shop', stale_days: 7, budget: 1000, cap: 200, business_type: 'shop', modules: DEFAULT_MODULES.shop, cash_limit: 500, refund_limit: 50, short_tolerance: 2 };

// A till day: float 150 (internal), cash sales 600, a 20 € refund through the till, 300 dropped in the safe, 429 counted.
// Expected in drawer = 150 + 600 − 20 − 300 = 430 → 1 € short. Book change = 600 − 1 − 20 = 579.
const tx: Tx[] = [
  { ...base, id: 't', type: 'topup', date: '2026-12-01', amount: 300, created_at: '1' },
  { ...base, id: 'sh', type: 'shift', date: '2026-12-02', person: 'MA', activity: 'Caisse 1', given: 150, status: 'settled', settle_date: '2026-12-02', amount: 600, card: 900, drops: 300, counted: 429, expected: 430, diff: -1, created_at: '2' },
  { ...base, id: 'rf', type: 'refund', date: '2026-12-02', person: 'MA', amount: 20, note: 'défaut', shift_id: 'sh', created_at: '3' },
  { ...base, id: 'ex', type: 'expense', date: '2026-12-03', amount: 30, cat: 'cleaning', created_at: '4' },
  { ...base, id: 'dp', type: 'deposit', date: '2026-12-03', amount: 500, receipt_no: 'B-1', created_at: '5' },
  { ...base, id: 'b1', type: 'bill', date: '2026-12-01', activity: 'Grossiste', amount: 200, due_date: '2026-12-10', status: 'settled', settle_date: '2026-12-04', method: 'cash', created_at: '6' },
  { ...base, id: 'b2', type: 'bill', date: '2026-12-01', activity: 'Laiterie', amount: 90, due_date: '2026-12-02', status: 'open', created_at: '7' },
  { ...base, id: 'b3', type: 'bill', date: '2026-12-01', activity: 'Banque', amount: 1000, status: 'settled', settle_date: '2026-12-04', method: 'bank', created_at: '8' },
  { ...base, id: 'c1', type: 'cod', date: '2026-12-01', person: 'D-01', activity: 'LIV-1', amount: 100, status: 'settled', settle_date: '2026-12-02', counted: 95, expected: 100, diff: -5, note: 'litige', created_at: '9' },
  { ...base, id: 'c2', type: 'cod', date: '2026-12-01', person: 'D-02', activity: 'LIV-2', amount: 60, status: 'open', created_at: '10' },
  { ...base, id: 'sa', type: 'sale', date: '2026-12-04', amount: 15, created_at: '11' },
];

ok('shift math: float + cash sales − paid-outs − drops', () => assert.deepEqual(shiftMath(150, 600, 20, 300, 429), { expected: 430, diff: -1 }));
ok('shift outs = refunds/expenses linked to the shift', () => assert.equal(shiftOuts(tx, 'sh'), 20));
ok('balance: 300 + 599 − 20 − 30 − 500 − 200 (cash bill) + 95 + 15 (bank bill and open COD ignored)', () => assert.equal(balance(tx), 259));
ok('ledger events carry the right sign', () => {
  const e = events(tx);
  assert.equal(e.find((x) => x.k === 'shift')!.inn, 599);
  assert.equal(e.find((x) => x.k === 'cod')!.inn, 95);
  assert.equal(e.filter((x) => x.k === 'bill').length, 1);
});
ok('month stats: income, card, refunds, shortages', () => {
  const m = monthStats(tx, '2026-12');
  assert.equal(m.income, 600 + 95 + 15); assert.equal(m.card, 900); assert.equal(m.refunds, 20); assert.equal(m.overShort, -1);
  assert.equal(m.gap, 6); assert.equal(m.spent, 30 + 200 + 1000); assert.equal(m.deposits, 500);
});
ok('cashier and driver tables', () => {
  const c = cashiers(tx, '2026-12', 0)[0];
  assert.equal(c.code, 'MA'); assert.equal(c.shifts, 1); assert.equal(c.refundCount, 1); assert.equal(c.shorts, 1);
  const d = drivers(tx, '2026-12');
  assert.equal(d.find((x) => x.code === 'D-01')!.short, 5); assert.equal(d.find((x) => x.code === 'D-02')!.openAmount, 60);
});
ok('day report (Z)', () => { const r = dayReport(tx, '2026-12-02'); assert.equal(r.cashSales, 600); assert.equal(r.card, 900); assert.equal(r.refunds, 20); assert.equal(r.cod, 95); assert.equal(r.overShort, -1); });
ok('business alerts: late bill, COD open and short; 1 € shortage within tolerance is quiet', () => {
  const A = businessAlerts(tx, shop, '2026-12', '2026-12-05', fr).map((a) => a.text);
  assert.ok(A.some((a) => a.includes('Laiterie') && a.includes('retard de 3 jours')), A.join('\n'));
  assert.ok(A.some((a) => a.startsWith('D-02 n\'a pas remis 60,00 €')), A.join('\n'));
  assert.ok(A.some((a) => a.startsWith('D-01 a remis 5,00 € de moins')));
  assert.ok(!A.some((a) => a.includes('il manque 1,00 €')));
});
ok('business alerts: repeat shortages, refund above limit, cash above limit', () => {
  const more: Tx[] = [...tx,
    { ...base, id: 's2', type: 'shift', date: '2026-12-03', person: 'MA', activity: 'Caisse 1', given: 150, status: 'settled', settle_date: '2026-12-03', amount: 100, counted: 240, expected: 250, diff: -10, note: '?', created_at: '12' },
    { ...base, id: 's3', type: 'shift', date: '2026-12-04', person: 'MA', activity: 'Caisse 1', given: 150, status: 'settled', settle_date: '2026-12-04', amount: 100, counted: 245, expected: 250, diff: -5, note: '?', created_at: '13' },
    { ...base, id: 'r2', type: 'refund', date: '2026-12-04', person: 'JL', amount: 80, note: 'retour', created_at: '14' },
    { ...base, id: 't2', type: 'topup', date: '2026-12-04', amount: 1000, created_at: '15' }];
  const A = businessAlerts(more, shop, '2026-12', '2026-12-05', fr).map((a) => a.text);
  assert.ok(A.some((a) => a.startsWith('MA a eu 2 manques de caisse')), A.join('\n'));
  assert.ok(A.some((a) => a.includes('Remboursement de 80,00 € par JL')));
  assert.ok(A.some((a) => a.includes('plus que le plafond de 500,00 €')));
  assert.ok(A.some((a) => a.startsWith('Caisse 1 : il manque 10,00 €')));
});
ok('childcare structures get no business noise', () => {
  const mr: Structure = { id: 's', name: 'MR', stale_days: 7, budget: 600, cap: 150 };
  const A = alerts([{ ...base, id: 'x', type: 'topup', date: '2026-12-01', amount: 100, created_at: '1' }], [], mr, '2026-12', '2026-12-02', fr);
  assert.ok(A.every((a) => !a.goDeposit && !a.goTab));
});

// Stock
const p: Product = { id: 'p', structure_id: 's', name: 'Lait', cost: 1, price: 1.5, min_qty: 12 };
const mv: StockMove[] = [
  { id: '1', structure_id: 's', product_id: 'p', date: '2026-12-01', kind: 'in', qty: 24, invoiced_qty: 30, unit_cost: 1, supplier: 'Laiterie', expiry: '2026-12-04', created_at: '1' },
  { id: '2', structure_id: 's', product_id: 'p', date: '2026-12-02', kind: 'in', qty: 12, invoiced_qty: 12, unit_cost: 1, expiry: '2026-12-20', created_at: '2' },
  { id: '3', structure_id: 's', product_id: 'p', date: '2026-12-03', kind: 'out', reason: 'sale', qty: 20, created_at: '3' },
  { id: '4', structure_id: 's', product_id: 'p', date: '2026-12-03', kind: 'out', reason: 'damaged', qty: 2, created_at: '4' },
  { id: '5', structure_id: 's', product_id: 'p', date: '2026-12-04', kind: 'count', qty: 11, counted: 11, expected: 14, diff: -3, note: 'vol ?', created_at: '5' },
  { id: '6', structure_id: 's', product_id: 'p', date: '2026-12-04', kind: 'out', reason: 'sale', qty: 99, voided: true, created_at: '6' },
];
ok('quantity on hand: 24 + 12 − 20 − 2, count corrects to 11 (voided ignored)', () => assert.equal(qtyOf(mv, 'p'), 11));
ok('FIFO expiry: the 11 left come from the newest delivery', () => assert.equal(nextExpiry(mv, 'p'), '2026-12-20'));
ok('stock rows: value and low flag', () => { const r = stockRows([p], mv)[0]; assert.equal(r.value, 11); assert.equal(r.low, true); });
ok('shrinkage: damaged 2 + count −3 = 5 lost of 25 → 20 %', () => { const m = stockMonth([p], mv, '2026-12'); assert.equal(m.lost, 5); assert.equal(m.sold, 20); assert.equal(m.shrinkPct, 20); });
ok('stock alerts: low, receiving gap, shrinkage', () => {
  const A = stockAlerts([p], mv, '2026-12', '2026-12-05', fr).map((a) => a.text);
  assert.ok(A.some((a) => a.startsWith('1 produit(s) sous le stock minimum')), A.join('\n'));
  assert.ok(A.some((a) => a.includes('Laiterie a facturé 30 × Lait mais 24 sont arrivés (6,00 €)')));
  assert.ok(A.some((a) => a.startsWith('Démarque de 20 %')));
});

// Tabs and demo data
ok('tabs per business type', () => {
  assert.deepEqual(tabsFor(DEFAULT_MODULES.childcare), ['overview', 'receipts', 'ledger', 'team', 'clara']);
  assert.deepEqual(tabsFor(DEFAULT_MODULES.shop), ['overview', 'tills', 'stock', 'ledger', 'more']);
  assert.deepEqual(tabsFor(DEFAULT_MODULES.logistics), ['overview', 'deliveries', 'stock', 'ledger', 'more']);
  assert.deepEqual(tabsFor(DEFAULT_MODULES.office), ['overview', 'bills', 'receipts', 'ledger', 'more']);
  assert.deepEqual(moreFor(DEFAULT_MODULES.shop), ['bills', 'receipts', 'team', 'clara']);
});
ok('demo books add up and raise the problems they are meant to show', () => {
  let id = 0; const books = demoBooks(() => String(++id).padStart(6, '0'), () => 'id' + ++id);
  assert.equal(books.length, 4);
  const today = new Date().toISOString().slice(0, 10), m = today.slice(0, 7);
  for (const b of books) {
    assert.ok(Number.isFinite(balance(b.tx)));
    for (const x of b.tx.filter((y) => y.type === 'shift' && y.status === 'settled')) assert.equal(Math.round((x.counted! - x.expected!) * 100) / 100, x.diff);
    for (const p of b.products) assert.ok(qtyOf(b.moves, p.id) >= 0, `${b.structure.name}: ${p.name}`);
  }
  const shopA = businessAlerts(books[1].tx, books[1].structure, m, today, fr).map((a) => a.text);
  assert.ok(shopA.some((a) => a.startsWith('MA a eu')), shopA.join('\n'));
  const supA = businessAlerts(books[2].tx, books[2].structure, m, today, fr).map((a) => a.text);
  assert.ok(supA.some((a) => a.startsWith('EF a eu')), supA.join('\n'));
  const lgA = businessAlerts(books[3].tx, books[3].structure, m, today, fr).map((a) => a.text);
  assert.ok(lgA.some((a) => a.startsWith('D-02 n\'a pas remis')), lgA.join('\n'));
  assert.ok(stockAlerts(books[1].products, books[1].moves, m, today, fr).some((a) => a.text.includes('Grossiste Lux a facturé 48')));
});
console.log(`\n${n} tests passed`);

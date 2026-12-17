// Sample data for the offline demo: one structure per business type, all codes, no names.
import { DEFAULT_LIMITS, DEFAULT_MODULES, BusinessType } from './business';
import { r2, today } from './i18n';
import { Receipt, Structure, Tx, shiftMath } from './ledger';
import { Product, StockMove } from './stock';

export type DemoBook = { structure: Structure; tx: Tx[]; receipts: Receipt[]; products: Product[]; moves: StockMove[] };

export function demoBooks(stamp: () => string, uuid: () => string): DemoBook[] {
  const t = today();
  const d = (n: number) => new Date(Date.parse(t) - n * 864e5).toISOString().slice(0, 10);
  const after = (n: number) => new Date(Date.parse(t) + n * 864e5).toISOString().slice(0, 10);

  function book(id: string, name: string, type: BusinessType): DemoBook {
    return { structure: { id, name, stale_days: 7, business_type: type, modules: DEFAULT_MODULES[type], ...DEFAULT_LIMITS[type] }, tx: [], receipts: [], products: [], moves: [] };
  }
  const tx = (b: DemoBook, x: Partial<Tx>) => { const row = { structure_id: b.structure.id, voided: false, id: uuid(), created_at: stamp(), ...x } as Tx; b.tx.push(row); return row; };
  /** A closed till shift: the drawer count is derived from the wanted over/short so the numbers add up. */
  const shift = (b: DemoBook, day: number, till: string, who: string, float: number, cash: number, card: number, overShort: number, note?: string, drops = 0) => {
    const s = tx(b, { type: 'shift', date: d(day), person: who, activity: till, given: float, status: 'open' });
    const exp = shiftMath(float, cash, 0, drops, 0).expected;
    const counted = r2(exp + overShort);
    Object.assign(s, { status: 'settled', settle_date: d(day), amount: cash, card, drops, counted, expected: exp, diff: r2(counted - exp), note: note ?? null });
    return s;
  };
  const product = (b: DemoBook, name: string, cost: number, price: number, min: number, barcode?: string, unit = 'pc') => {
    const p: Product = { id: uuid(), structure_id: b.structure.id, name, cost, price, min_qty: min, barcode: barcode ?? null, sku: null, unit, active: true, created_at: stamp() };
    b.products.push(p); return p;
  };
  const move = (b: DemoBook, p: Product, m: Partial<StockMove>) => { b.moves.push({ id: uuid(), structure_id: b.structure.id, product_id: p.id, date: t, kind: 'in', qty: 0, voided: false, created_at: stamp(), ...m } as StockMove); };
  const count = (b: DemoBook, p: Product, day: number, counted: number, note: string) => {
    let q = 0;
    for (const m of b.moves.filter((x) => x.product_id === p.id)) q += m.kind === 'in' ? m.qty : m.kind === 'out' ? -m.qty : m.diff ?? 0;
    move(b, p, { date: d(day), kind: 'count', qty: counted, counted, expected: q, diff: counted - q, note });
  };
  const sampleReceipt = (b: DemoBook, person: string | null, ai: Partial<Receipt>) => {
    b.receipts.push({ id: uuid(), structure_id: b.structure.id, storage_path: `demo/sample-${b.receipts.length}.jpg`, content_type: 'image/jpeg', name: 'demo', person, total: null, date: null, vendor: null, receipt_no: null, items: [], ai_read: false, linked_tx: null, voided: false, uploaded_at: stamp(), demo_ai: ai } as Receipt);
  };

  // ---------------- Maison Relais (childcare): the original example
  const mr = book('demo-structure', 'Maison Relais (démo)', 'childcare');
  tx(mr, { type: 'topup', date: d(20), amount: 500, note: 'Fonds de caisse' });
  tx(mr, { type: 'advance', date: d(14), person: 'SO', activity: 'Bricolage feuilles, groupe Lilas', cat: 'craft', given: 60, status: 'settled', settle_date: d(12), spent: 54.2, change_returned: 5.8, reimb: 0, gap: 0, receipt_no: 'ACT-4471' });
  tx(mr, { type: 'advance', date: d(10), person: 'KE', activity: 'Sortie zoo', cat: 'outing', given: 80, status: 'settled', settle_date: d(9), spent: 72.5, change_returned: 3, reimb: 0, gap: 4.5, receipt_no: 'ZOO-118', note: 'Pièces perdues dans le bus' });
  tx(mr, { type: 'reimburse', date: d(8), person: 'AN', activity: 'Fruits pour le goûter', cat: 'food', amount: 23.9 });
  tx(mr, { type: 'advance', date: d(9), person: 'TO', activity: 'Décorations de Noël', cat: 'craft', given: 100, status: 'open' });
  tx(mr, { type: 'advance', date: d(1), person: 'SI', activity: 'Cupcakes', cat: 'food', given: 50, status: 'open' });
  sampleReceipt(mr, 'AN', { total: 23.9, date: d(8), vendor: 'Delhaize', receipt_no: 'DLH-2210', items: ['Clémentines', 'Pommes', 'Bananes'] });

  // ---------------- Shop: one till, a few cashiers, stock and suppliers
  const sh = book('demo-shop', 'Épicerie du Coin (démo)', 'shop');
  tx(sh, { type: 'topup', date: d(15), amount: 400, note: 'Fonds de caisse + coffre' });
  shift(sh, 13, 'Caisse 1', 'MA', 150, 612.4, 980.1, 0);
  shift(sh, 12, 'Caisse 1', 'JL', 150, 455.3, 702.8, -1.2, 'Rendu monnaie');
  shift(sh, 9, 'Caisse 1', 'MA', 150, 701.85, 1105.4, -12.5, 'Inconnu, à vérifier');
  tx(sh, { type: 'deposit', date: d(8), amount: 1500, receipt_no: 'BCEE-88412', note: 'Dépôt banque' });
  shift(sh, 6, 'Caisse 1', 'JL', 150, 388.2, 640.0, 0);
  shift(sh, 4, 'Caisse 1', 'MA', 150, 820.6, 1312.75, -8.2, 'Billet de 10 manquant ?');
  shift(sh, 2, 'Caisse 1', 'LU', 150, 540.0, 893.4, 0.5);
  shift(sh, 1, 'Caisse 1', 'JL', 150, 610.3, 955.2, 0);
  tx(sh, { type: 'refund', date: d(6), person: 'JL', amount: 12.9, note: 'Produit défectueux', receipt_no: 'T-1022' });
  tx(sh, { type: 'refund', date: d(4), person: 'JL', amount: 18.5, note: 'Erreur de prix', receipt_no: 'T-1102' });
  tx(sh, { type: 'refund', date: d(1), person: 'JL', amount: 64.0, note: 'Client mécontent', receipt_no: 'T-1190' });
  tx(sh, { type: 'expense', date: d(5), person: 'MA', activity: 'Produits ménagers', cat: 'cleaning', amount: 18.9 });
  tx(sh, { type: 'expense', date: d(3), person: 'LU', activity: 'Ampoules', cat: 'maintenance', amount: 11.4, receipt_no: 'HORN-5512' });
  tx(sh, { type: 'bill', date: d(12), activity: 'Grossiste Lux', cat: 'goods', amount: 640, receipt_no: 'F-2026-118', due_date: after(2), status: 'open' });
  tx(sh, { type: 'bill', date: d(20), activity: 'Boulangerie Kayl', cat: 'goods', amount: 212.4, receipt_no: 'BK-771', due_date: d(5), status: 'open' });
  tx(sh, { type: 'bill', date: d(18), activity: 'Laiterie Centrale', cat: 'goods', amount: 318.75, receipt_no: 'LC-3301', due_date: d(4), status: 'settled', settle_date: d(6), method: 'bank' });
  tx(sh, { type: 'shift', date: t, person: 'LU', activity: 'Caisse 1', given: 150, status: 'open' });
  const milk = product(sh, 'Lait entier 1 L', 0.82, 1.29, 24, '5410000000013');
  const bread = product(sh, 'Pain gris 800 g', 1.6, 2.9, 10, '5410000000020');
  const water = product(sh, 'Eau plate 1,5 L', 0.31, 0.65, 36, '5410000000037');
  const coffee = product(sh, 'Café moulu 250 g', 2.95, 4.79, 8, '5410000000044');
  const yog = product(sh, 'Yaourt nature x4', 1.15, 2.19, 12, '5410000000051');
  const chips = product(sh, 'Chips sel 150 g', 0.9, 1.89, 15, '5410000000068');
  move(sh, milk, { date: d(10), kind: 'in', qty: 48, invoiced_qty: 48, unit_cost: 0.82, supplier: 'Laiterie Centrale', receipt_no: 'LC-3301', expiry: after(5) });
  move(sh, water, { date: d(10), kind: 'in', qty: 42, invoiced_qty: 48, unit_cost: 0.31, supplier: 'Grossiste Lux', receipt_no: 'F-2026-118' });
  move(sh, coffee, { date: d(10), kind: 'in', qty: 24, invoiced_qty: 24, unit_cost: 2.95, supplier: 'Grossiste Lux', receipt_no: 'F-2026-118' });
  move(sh, chips, { date: d(10), kind: 'in', qty: 40, invoiced_qty: 40, unit_cost: 0.9, supplier: 'Grossiste Lux', receipt_no: 'F-2026-118' });
  move(sh, yog, { date: d(7), kind: 'in', qty: 20, invoiced_qty: 20, unit_cost: 1.15, supplier: 'Laiterie Centrale', expiry: after(3) });
  move(sh, bread, { date: d(1), kind: 'in', qty: 20, invoiced_qty: 20, unit_cost: 1.6, supplier: 'Boulangerie Kayl', expiry: after(1) });
  move(sh, milk, { date: d(5), kind: 'out', reason: 'sale', qty: 31, person: 'MA' });
  move(sh, water, { date: d(5), kind: 'out', reason: 'sale', qty: 14 });
  move(sh, coffee, { date: d(4), kind: 'out', reason: 'sale', qty: 9 });
  move(sh, chips, { date: d(4), kind: 'out', reason: 'sale', qty: 18 });
  move(sh, yog, { date: d(2), kind: 'out', reason: 'sale', qty: 6 });
  move(sh, bread, { date: t, kind: 'out', reason: 'sale', qty: 9 });
  move(sh, milk, { date: d(3), kind: 'out', reason: 'damaged', qty: 3, note: 'Briques percées' });
  move(sh, chips, { date: d(2), kind: 'out', reason: 'waste', qty: 2 });
  count(sh, coffee, 1, 12, 'Inventaire du soir');
  sampleReceipt(sh, 'MA', { total: 18.9, date: d(5), vendor: 'Cactus', receipt_no: 'CAC-90311', items: ['Javel', 'Éponges', 'Sacs poubelle'] });

  // ---------------- Supermarket: three tills, more staff, two weeks of shifts generated
  const sm = book('demo-super', 'Supermarché Central (démo)', 'supermarket');
  tx(sm, { type: 'topup', date: d(16), amount: 2500, note: 'Coffre + fonds de caisse' });
  let seed = 7;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  const staff = ['AB', 'CD', 'EF', 'GH', 'IJ', 'KL'];
  let efShifts = 0;
  for (let day = 14; day >= 1; day--) {
    let takings = 0;
    ['Caisse 1', 'Caisse 2', 'Caisse 3'].forEach((till, i) => {
      const who = staff[(day + i) % staff.length];
      const cash = r2(900 + rnd() * 1400), card = r2(2200 + rnd() * 2600);
      let os = r2((rnd() - 0.5) * 3);
      if (who === 'EF' && efShifts++ % 2 === 1) os = -r2(15 + rnd() * 25);
      shift(sm, day, till, who, 200, cash, card, os, Math.abs(os) > 5 ? 'Écart à expliquer' : undefined, day % 2 ? 600 : 0);
      takings += cash + os;
    });
    // the cash-in-transit company takes the day's takings, except on Sunday (day 7) when the safe keeps them
    if (day !== 7 && day > 1) tx(sm, { type: 'deposit', date: d(day), amount: r2(Math.floor(takings / 100) * 100), receipt_no: `SPU-${3300 + day}`, note: 'Transport de fonds' });
  }
  for (let i = 0; i < 12; i++) tx(sm, { type: 'refund', date: d(1 + (i % 13)), person: 'EF', amount: r2(45 + rnd() * 30), note: 'Retour article', receipt_no: `T-${7000 + i}` });
  tx(sm, { type: 'refund', date: d(3), person: 'CD', amount: 140, note: 'Grille-pain retourné', receipt_no: 'T-7811' });
  tx(sm, { type: 'expense', date: d(2), person: 'AB', activity: 'Livreur pizza équipe', cat: 'food', amount: 46 });
  tx(sm, { type: 'bill', date: d(9), activity: 'Fruits & Légumes SA', cat: 'goods', amount: 2840, receipt_no: 'FL-9921', due_date: after(1), status: 'open' });
  tx(sm, { type: 'bill', date: d(25), activity: 'Nettoyage Pro', cat: 'cleaning', amount: 690, receipt_no: 'NP-118', due_date: d(3), status: 'open' });
  ['Caisse 1', 'Caisse 2'].forEach((till, i) => tx(sm, { type: 'shift', date: t, person: staff[i], activity: till, given: 200, status: 'open' }));
  const items: [string, number, number, number, string][] = [
    ['Bananes (kg)', 0.95, 1.79, 40, '2000000000015'], ['Lait demi-écrémé 1 L', 0.78, 1.19, 120, '2000000000022'], ['Riz basmati 1 kg', 1.7, 3.29, 30, '2000000000039'],
    ['Huile d\'olive 1 L', 5.9, 9.49, 20, '2000000000046'], ['Poulet fermier (kg)', 6.4, 10.9, 15, '2000000000053'], ['Lessive 3 L', 6.2, 11.99, 12, '2000000000060'],
    ['Œufs bio x10', 2.1, 3.69, 30, '2000000000077'], ['Pâtes 500 g', 0.55, 1.15, 60, '2000000000084'],
  ];
  items.forEach(([n, c, pr, min, bc], i) => {
    const p = product(sm, n, c, pr, min, bc, n.includes('(kg)') ? 'kg' : 'pc');
    move(sm, p, { date: d(12), kind: 'in', qty: min * 4, invoiced_qty: i === 4 ? min * 4 + 6 : min * 4, unit_cost: c, supplier: i < 5 ? 'Fruits & Légumes SA' : 'Centrale d\'achat', expiry: i === 4 ? after(2) : i === 6 ? d(1) : i === 1 ? after(9) : null });
    move(sm, p, { date: d(5), kind: 'out', reason: 'sale', qty: Math.round(min * (i === 2 ? 3.4 : 2.5)) });
    if (i === 0) move(sm, p, { date: d(3), kind: 'out', reason: 'waste', qty: 18, note: 'Trop mûres' });
    if (i === 5) count(sm, p, 2, min * 4 - Math.round(min * 2.5) - 5, 'Inventaire tournant');
    if (i === 3) move(sm, p, { date: d(4), kind: 'out', reason: 'theft', qty: 4, note: 'Vol constaté (caméra)' });
  });

  // ---------------- Logistics: drivers collect cash on delivery, fuel advances, warehouse stock
  const lg = book('demo-logistics', 'TransLux Logistique (démo)', 'logistics');
  tx(lg, { type: 'topup', date: d(20), amount: 800, note: 'Caisse dépôt' });
  tx(lg, { type: 'advance', date: d(6), person: 'D-01', activity: 'Gasoil tournée Nord', cat: 'fuel', given: 120, status: 'settled', settle_date: d(5), spent: 104.6, change_returned: 15.4, reimb: 0, gap: 0, receipt_no: 'ARAL-5521' });
  tx(lg, { type: 'advance', date: d(2), person: 'D-03', activity: 'Péage + gasoil France', cat: 'fuel', given: 150, status: 'open' });
  const codDone = (day: number, who: string, ref: string, amt: number, got: number, note?: string) => {
    const x = tx(lg, { type: 'cod', date: d(day), person: who, activity: ref, receipt_no: ref, amount: amt, status: 'open' });
    Object.assign(x, { status: 'settled', settle_date: d(day - 1 < 0 ? 0 : day - 1), counted: got, expected: amt, diff: r2(got - amt), note: note ?? null });
  };
  codDone(9, 'D-01', 'LIV-40012', 249.9, 249.9);
  codDone(8, 'D-02', 'LIV-40031', 89.5, 89.5);
  codDone(6, 'D-02', 'LIV-40077', 412.0, 392.0, 'Client a payé 20 € de moins, litige');
  codDone(3, 'D-01', 'LIV-40120', 155.0, 155.0);
  tx(lg, { type: 'cod', date: d(4), person: 'D-02', activity: 'LIV-40101', receipt_no: 'LIV-40101', amount: 318.4, status: 'open' });
  tx(lg, { type: 'cod', date: d(1), person: 'D-03', activity: 'LIV-40144', receipt_no: 'LIV-40144', amount: 76.0, status: 'open' });
  tx(lg, { type: 'cod', date: t, person: 'D-01', activity: 'LIV-40150', receipt_no: 'LIV-40150', amount: 129.9, status: 'open' });
  tx(lg, { type: 'deposit', date: d(5), amount: 900, receipt_no: 'BIL-2201' });
  tx(lg, { type: 'expense', date: d(4), person: 'D-02', activity: 'Lavage camion', cat: 'maintenance', amount: 25 });
  tx(lg, { type: 'bill', date: d(15), activity: 'Garage Diederich', cat: 'maintenance', amount: 486.2, receipt_no: 'GD-1902', due_date: after(3), status: 'open' });
  const pal = product(lg, 'Palettes Europe', 9.5, 0, 20, '4000000000011');
  const box = product(lg, 'Cartons 60x40', 0.85, 0, 100, '4000000000028');
  const film = product(lg, 'Film étirable', 14.0, 0, 6, '4000000000035', 'roll');
  move(lg, pal, { date: d(12), kind: 'in', qty: 60, invoiced_qty: 60, unit_cost: 9.5, supplier: 'PalTrade' });
  move(lg, box, { date: d(12), kind: 'in', qty: 400, invoiced_qty: 400, unit_cost: 0.85, supplier: 'Smurfit' });
  move(lg, film, { date: d(12), kind: 'in', qty: 12, invoiced_qty: 12, unit_cost: 14, supplier: 'Smurfit' });
  move(lg, pal, { date: d(4), kind: 'out', reason: 'use', qty: 34 });
  move(lg, box, { date: d(4), kind: 'out', reason: 'use', qty: 310 });
  move(lg, film, { date: d(3), kind: 'out', reason: 'use', qty: 7 });
  count(lg, pal, 1, 22, 'Comptage dépôt');
  sampleReceipt(lg, 'D-03', { total: 98.4, date: d(1), vendor: 'TotalEnergies', receipt_no: 'TE-77120', items: ['Gazole 58,2 L'] });

  return [mr, sh, sm, lg];
}

import assert from 'node:assert/strict';
import { I18n, looksLikeName, parseAmount, normCode } from '../src/i18n';
import { Tx, alerts, balance, candidates, events, monthStats, outWithEducators, settleMath, team } from '../src/ledger';

let n = 0; const ok = (name: string, f: () => void) => { f(); n++; console.log('ok', name); };
const base = { structure_id: 's', voided: false } as const;
const tx: Tx[] = [
  { ...base, id: '1', type: 'topup', date: '2026-12-01', amount: 400, created_at: '1' },
  { ...base, id: '2', type: 'advance', date: '2026-12-01', person: 'SI', given: 60, status: 'settled', settle_date: '2026-12-02', spent: 52.4, change_returned: 5, reimb: 0, gap: 2.6, note: 'pièces', activity: 'Cupcakes', cat: 'food', created_at: '2' },
  { ...base, id: '3', type: 'advance', date: '2026-11-20', person: 'TO', given: 100, status: 'open', activity: 'X-mass', created_at: '3' },
  { ...base, id: '4', type: 'reimburse', date: '2026-12-02', person: 'AN', amount: 15.2, receipt_no: 'T-1', cat: 'food', created_at: '4' },
  { ...base, id: '5', type: 'advance', date: '2026-12-02', person: 'MA', given: 40, status: 'settled', settle_date: '2026-12-02', spent: 46.8, change_returned: 0, reimb: 6.8, gap: 0, created_at: '5' },
  { ...base, id: '6', type: 'topup', date: '2026-12-02', amount: 999, voided: true, void_reason: 'double', created_at: '6' },
];
const st = { id: 's', name: 'MR', stale_days: 7, budget: 600, cap: 150 };

ok('balance = 400 − 60 + 5 − 100 − 15.20 − 40 − 6.80 = 183.00 (voided ignored)', () => assert.equal(balance(tx), 183));
ok('out with educators = open advances', () => assert.equal(outWithEducators(tx), 100));
ok('running balance, in date order (TO 20 Nov first)', () => assert.deepEqual(events(tx).map((e) => e.bal), [-100, 300, 240, 245, 229.8, 189.8, 183]));
ok('month stats December', () => { const m = monthStats(tx, '2026-12'); assert.equal(m.spent, 114.4); assert.equal(m.gap, 2.6); assert.equal(m.byCategory.food, 67.6); });
ok('settle math: change short → gap', () => assert.deepEqual(settleMath(60, 52.4, 5), { change_returned: 5, reimb: 0, gap: 2.6 }));
ok('settle math: overspend → pay back, no gap', () => assert.deepEqual(settleMath(40, 46.8, 3), { change_returned: 0, reimb: 6.8, gap: 0 }));
ok('team table', () => { const r = team(tx, '2026-12'); const si = r.find((x) => x.code === 'SI')!; assert.equal(si.gap, 2.6); assert.equal(si.missing, 1); assert.equal(r.find((x) => x.code === 'TO')!.open, 1); });
ok('alerts (fr)', () => {
  const A = alerts(tx, [], st, '2026-12', '2026-12-02', new I18n('fr')).map((a) => a.text);
  assert.ok(A.some((a) => a.startsWith('TO a 100,00 € depuis 12 jours')), A.join('\n'));
  assert.ok(A.some((a) => a.includes('Il manque 2,60 €')));
  assert.ok(A.some((a) => a.includes('jamais été comptée')));
});
ok('receipt matching: amount + code wins', () => { const c = candidates(tx, { total: 15.2, person: 'an', date: '2026-12-02' }); assert.equal(c[0].tx.id, '4'); assert.ok(c[0].score >= 4); });
ok('formats: fr / lb / de / en', () => {
  assert.equal(new I18n('fr').eur(1234.5), '1 234,50 €');
  assert.equal(new I18n('de').eur(1234.5), '1.234,50 €');
  assert.equal(new I18n('en').eur(1234.5), '€1,234.50');
  assert.equal(new I18n('lb').day('2026-12-01'), '1. Dez.');
  assert.equal(new I18n('fr').month('2026-12'), 'décembre 2026');
  assert.equal(new I18n('lb').t('a_scan'), 'Quittung scannen');
  assert.equal(new I18n('de').t('k_spent', { m: 'Dezember 2026' }), 'Ausgegeben im Dezember 2026');
});
ok('codes, not names', () => { assert.ok(looksLikeName('Simona Rossi')); assert.ok(!looksLikeName('si')); assert.ok(!looksLikeName('ED-04')); assert.equal(normCode(' ed 04 '), 'ED04'); });
ok('amounts typed with comma or dot', () => { assert.equal(parseAmount('12,5'), 12.5); assert.equal(parseAmount('12.50 €'), 12.5); assert.equal(parseAmount('abc'), null); });
console.log(`\n${n} tests passed`);

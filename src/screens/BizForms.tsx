import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { CATEGORIES } from '../business';
import { amountText, isDate, looksLikeName, normCode, parseAmount, today } from '../i18n';
import { Receipt, Tx, balance, dayReport, live, openShifts, shiftMath, shiftOuts } from '../ledger';
import { MoneyKind, useStore } from '../store';
import { Btn, C, Card, Field, Segmented, Select, Sheet, s } from '../ui';
import { CatSelect, CodeInput, Err, ReceiptPick, useSave } from './Forms';

const sign = (v: number) => (v > 0.004 ? '+' : v < -0.004 ? '−' : '');

/** Cash in or out that is not an advance: a sale, a paid-out expense, a customer refund, a bank deposit, an owner withdrawal. */
export function MoneyForm({ type, shift, preset }: { type: MoneyKind; shift?: Tx; preset?: Receipt }) {
  const st = useStore();
  const { t, l } = st;
  const { busy, error, run } = useSave();
  const [date, setDate] = useState(preset?.date ?? today());
  const [amount, setAmount] = useState(amountText(preset?.total));
  const [code, setCode] = useState(shift?.person ?? preset?.person ?? '');
  const [cat, setCat] = useState(type === 'sale' ? 'sales' : CATEGORIES[st.btype][0]);
  const [what, setWhat] = useState(preset?.vendor ?? '');
  const [receipt, setReceipt] = useState<Receipt | undefined>(preset);
  const [receiptNo, setReceiptNo] = useState(preset?.receipt_no ?? '');
  const [note, setNote] = useState('');
  const shifts = openShifts(st.tx);
  const [shiftId, setShiftId] = useState(shift?.id ?? '');
  const needsWho = type === 'refund';
  const out = type !== 'sale';
  return (
    <Sheet title={t('t_' + type)} onClose={() => st.setSheet(null)} action={{ label: t('ok_save'), busy, onPress: () => run(async () => {
      const a = parseAmount(amount);
      if (!isDate(date)) return t('e_date');
      if (!a || a <= 0) return t('e_amount_add');
      if (needsWho && !code.trim()) return st.tb('e_code');
      if (code.trim() && looksLikeName(code)) return t('e_name');
      if (type === 'refund' && !note.trim()) return t('e_reason');
      const rl = st.current?.refund_limit ?? 0;
      if (type === 'refund' && rl > 0 && a > rl && note.trim().length < 8) return t('e_refund_big', { lim: l.eur(rl) });
      if (out && !shiftId && a > balance(st.tx) + 0.004) return t('e_nocash', { amt: l.eur(balance(st.tx)) });
      if (type === 'deposit' && !receiptNo.trim()) return t('e_slip');
      if (type === 'withdrawal' && !note.trim()) return t('e_reason');
      await st.addTxWithReceipt({ type, date, amount: a, person: code.trim() ? normCode(code) : null, cat: type === 'expense' || type === 'sale' ? cat : null,
        activity: what.trim() || null, receipt_no: receiptNo.trim() || null, note: note.trim() || null, shift_id: shiftId || null }, receipt);
    }) }}>
      <Text style={[s.mut, { marginBottom: 10 }]}>{t('hint_' + type)}</Text>
      <Field label={t('f_date')} value={date} onChange={setDate} placeholder={t('date_ph')} />
      <Field label={t(type === 'deposit' ? 'f_deposited' : 'f_amount')} value={amount} onChange={setAmount} money />
      {(type === 'refund' || type === 'expense') && shifts.length ? (
        <Select label={t('f_shift')} value={shiftId} onChange={(v) => { setShiftId(v); const sh = shifts.find((x) => x.id === v); if (sh?.person && !code) setCode(sh.person); }}
          options={[{ value: '', label: t('f_shift_none') }, ...shifts.map((x) => ({ value: x.id, label: `${x.activity} · ${x.person} · ${l.day(x.date)}` }))]} />
      ) : null}
      {type !== 'deposit' && type !== 'withdrawal' ? <CodeInput value={code} onChange={setCode} label={type === 'refund' ? t('f_cashier') : st.tb('f_code_opt')} /> : null}
      {type === 'expense' ? <CatSelect value={cat} onChange={setCat} /> : null}
      {type === 'sale' || type === 'expense' ? <Field label={t(type === 'sale' ? 'f_sale_what' : 'f_vendor')} value={what} onChange={setWhat} /> : null}
      {type === 'expense' ? <ReceiptPick code={code} value={receipt} onChange={(r) => { setReceipt(r); if (r?.total != null) setAmount(amountText(r.total)); if (r?.vendor && !what) setWhat(r.vendor); if (r?.receipt_no) setReceiptNo(r.receipt_no); }} /> : null}
      <Field label={t(type === 'deposit' ? 'f_slip' : type === 'refund' ? 'f_ticket' : 'rec_no')} value={receiptNo} onChange={setReceiptNo} />
      <Field label={t(type === 'refund' || type === 'withdrawal' ? 'f_reason' : 'f_note')} value={note} onChange={setNote} multiline={type === 'refund'} />
      <Err text={error} />
    </Sheet>
  );
}

/** A supplier invoice to pay later (cash or bank). Only cash payments move the cash book. */
export function BillForm({ preset }: { preset?: Receipt }) {
  const st = useStore();
  const { t } = st;
  const { busy, error, run } = useSave();
  const [date, setDate] = useState(preset?.date ?? today());
  const [due, setDue] = useState(() => new Date(Date.parse(today()) + 14 * 864e5).toISOString().slice(0, 10));
  const [amount, setAmount] = useState(amountText(preset?.total));
  const [supplier, setSupplier] = useState(preset?.vendor ?? '');
  const [no, setNo] = useState(preset?.receipt_no ?? '');
  const [cat, setCat] = useState(CATEGORIES[st.btype][0]);
  const [receipt, setReceipt] = useState<Receipt | undefined>(preset);
  const [note, setNote] = useState('');
  return (
    <Sheet title={t('t_bill')} onClose={() => st.setSheet(null)} action={{ label: t('ok_save'), busy, onPress: () => run(async () => {
      const a = parseAmount(amount);
      if (!isDate(date) || !isDate(due)) return t('e_date');
      if (!supplier.trim()) return t('e_supplier');
      if (!a || a <= 0) return t('e_amount_add');
      if (live(st.tx).some((x) => x.type === 'bill' && x.receipt_no && x.receipt_no === no.trim() && x.activity?.toLowerCase() === supplier.trim().toLowerCase())) return t('e_bill_dup');
      await st.addTxWithReceipt({ type: 'bill', date, due_date: due, amount: a, activity: supplier.trim(), receipt_no: no.trim() || null, cat, note: note.trim() || null, status: 'open' }, receipt);
    }) }}>
      <Field label={t('f_supplier')} value={supplier} onChange={setSupplier} />
      <Field label={t('f_inv_no')} value={no} onChange={setNo} />
      <Field label={t('f_amount')} value={amount} onChange={setAmount} money />
      <Field label={t('f_inv_date')} value={date} onChange={setDate} placeholder={t('date_ph')} />
      <Field label={t('f_due')} value={due} onChange={setDue} placeholder={t('date_ph')} />
      <CatSelect value={cat} onChange={setCat} />
      <ReceiptPick code="" value={receipt} onChange={(r) => { setReceipt(r); if (r?.total != null) setAmount(amountText(r.total)); if (r?.vendor && !supplier) setSupplier(r.vendor); if (r?.receipt_no && !no) setNo(r.receipt_no); }} />
      <Field label={t('f_note')} value={note} onChange={setNote} />
      <Err text={error} />
    </Sheet>
  );
}

export function BillPayForm({ tx }: { tx: Tx }) {
  const st = useStore();
  const { t, l } = st;
  const { busy, error, run } = useSave();
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<'cash' | 'bank'>('bank');
  const [note, setNote] = useState('');
  return (
    <Sheet title={t('t_billpay')} onClose={() => st.setSheet(null)} action={{ label: t('ok_pay'), busy, onPress: () => run(async () => {
      if (!isDate(date)) return t('e_date');
      if (method === 'cash' && (tx.amount ?? 0) > balance(st.tx) + 0.004) return t('e_nocash', { amt: l.eur(balance(st.tx)) });
      await st.close(tx, { settle_date: date, method, note: note.trim() || tx.note || null });
    }) }}>
      <Card><Text>{t('bill_info', { who: tx.activity ?? '?', no: tx.receipt_no ?? '—', amt: l.eur(tx.amount ?? 0), d: l.day(tx.due_date) })}</Text></Card>
      <Text style={s.label}>{t('f_method')}</Text>
      <Segmented value={method} onChange={setMethod} options={[{ value: 'bank', label: t('m_bank') }, { value: 'cash', label: t('m_cash') }]} />
      <Text style={[s.mut, { marginBottom: 10 }]}>{t(method === 'cash' ? 'pay_cash_hint' : 'pay_bank_hint')}</Text>
      <Field label={t('f_paydate')} value={date} onChange={setDate} placeholder={t('date_ph')} />
      <Field label={t('f_note')} value={note} onChange={setNote} />
      <Err text={error} />
    </Sheet>
  );
}

/** A delivery the driver must collect cash for. */
export function CodForm() {
  const st = useStore();
  const { t } = st;
  const { busy, error, run } = useSave();
  const [date, setDate] = useState(today());
  const [code, setCode] = useState('');
  const [ref, setRef] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  return (
    <Sheet title={t('t_cod')} onClose={() => st.setSheet(null)} action={{ label: t('ok_save'), busy, onPress: () => run(async () => {
      const a = parseAmount(amount);
      if (!isDate(date)) return t('e_date');
      if (!code.trim()) return st.tb('e_code');
      if (looksLikeName(code)) return t('e_name');
      if (!ref.trim()) return t('e_ref');
      if (!a || a <= 0) return t('e_amount_add');
      await st.addTx({ type: 'cod', date, person: normCode(code), activity: ref.trim(), receipt_no: ref.trim(), amount: a, status: 'open', note: note.trim() || null });
    }) }}>
      <Text style={[s.mut, { marginBottom: 10 }]}>{t('hint_cod')}</Text>
      <Field label={t('f_date')} value={date} onChange={setDate} placeholder={t('date_ph')} />
      <CodeInput value={code} onChange={setCode} label={t('f_driver')} />
      <Field label={t('f_ref')} value={ref} onChange={setRef} placeholder="LIV-40150" />
      <Field label={t('f_to_collect')} value={amount} onChange={setAmount} money />
      <Field label={t('f_note')} value={note} onChange={setNote} />
      <Err text={error} />
    </Sheet>
  );
}

export function CodSettleForm({ tx }: { tx: Tx }) {
  const st = useStore();
  const { t, l } = st;
  const { busy, error, run } = useSave();
  const [date, setDate] = useState(today());
  const [got, setGot] = useState(amountText(tx.amount));
  const [note, setNote] = useState('');
  const g = parseAmount(got);
  const diff = g == null ? null : Math.round((g - (tx.amount ?? 0)) * 100) / 100;
  return (
    <Sheet title={t('t_codset')} onClose={() => st.setSheet(null)} action={{ label: t('ok_handin'), busy, onPress: () => run(async () => {
      if (!isDate(date)) return t('e_date');
      if (g == null || g < 0) return t('e_counted');
      if (Math.abs(diff!) > 0.004 && !note.trim()) return t('e_countnote');
      await st.close(tx, { settle_date: date, counted: g, note: note.trim() || null });
    }) }}>
      <Card><Text>{t('cod_info', { who: tx.person ?? '?', ref: tx.activity ?? '', amt: l.eur(tx.amount ?? 0), d: l.day(tx.date) })}</Text></Card>
      <Field label={t('f_retdate')} value={date} onChange={setDate} placeholder={t('date_ph')} />
      <Field label={t('f_handed')} value={got} onChange={setGot} money />
      {diff != null ? <Card><Text style={{ fontWeight: '700', color: Math.abs(diff) < 0.005 ? C.ok : C.red }}>{Math.abs(diff) < 0.005 ? t('count_match') : t(diff < 0 ? 'count_short' : 'count_over', { amt: l.eur(Math.abs(diff)) })}</Text></Card> : null}
      <Field label={t('f_note_count')} value={note} onChange={setNote} />
      <Err text={error} />
    </Sheet>
  );
}

/** Open a till: who works it and how much float is in the drawer. The float stays inside the business, so it does not move the book. */
export function ShiftOpenForm() {
  const st = useStore();
  const { t, l } = st;
  const { busy, error, run } = useSave();
  const known = [...new Set(live(st.tx).filter((x) => x.type === 'shift').map((x) => x.activity ?? ''))].filter(Boolean).sort();
  const open = openShifts(st.tx).map((x) => x.activity);
  const free = known.filter((k) => !open.includes(k));
  const [till, setTill] = useState(free[0] ?? `${t('till_default')} ${known.length + 1}`);
  const lastFloat = live(st.tx).filter((x) => x.type === 'shift').slice(-1)[0]?.given;
  const [float, setFloat] = useState(amountText(lastFloat ?? 150));
  const [code, setCode] = useState('');
  return (
    <Sheet title={t('t_shift_open')} onClose={() => st.setSheet(null)} action={{ label: t('ok_open_till'), busy, onPress: () => run(async () => {
      const f = parseAmount(float);
      if (!till.trim()) return t('e_till');
      if (open.includes(till.trim())) return t('e_till_open');
      if (!code.trim()) return t('e_cashier');
      if (looksLikeName(code)) return t('e_name');
      if (f == null || f <= 0) return t('e_float');
      await st.addTx({ type: 'shift', date: today(), person: normCode(code), activity: till.trim(), given: f, status: 'open' });
    }) }}>
      <Text style={[s.mut, { marginBottom: 10 }]}>{t('hint_shift_open')}</Text>
      <Field label={t('f_till')} value={till} onChange={setTill} />
      {free.length > 1 ? <View style={[s.row, { flexWrap: 'wrap', marginTop: -6, marginBottom: 12, gap: 6 }]}>{free.map((k) => <Btn key={k} small title={k} onPress={() => setTill(k)} />)}</View> : null}
      <CodeInput value={code} onChange={setCode} label={t('f_cashier')} />
      <Field label={t('f_float')} value={float} onChange={setFloat} money hint={t('float_hint', { amt: l.eur(balance(st.tx)) })} />
      <Err text={error} />
    </Sheet>
  );
}

/** Close a till: cash and card totals from the register's Z report, safe drops, then the drawer count gives over/short. */
export function ShiftCloseForm({ tx }: { tx: Tx }) {
  const st = useStore();
  const { t, l } = st;
  const { busy, error, run } = useSave();
  const [date, setDate] = useState(today());
  const [cash, setCash] = useState('');
  const [card, setCard] = useState('');
  const [drops, setDrops] = useState('');
  const [counted, setCounted] = useState('');
  const [zno, setZno] = useState('');
  const [note, setNote] = useState('');
  const outs = shiftOuts(st.tx, tx.id);
  const cs = parseAmount(cash), cn = parseAmount(counted), dr = parseAmount(drops) ?? 0;
  const m = cs != null && cn != null ? shiftMath(tx.given ?? 0, cs, outs, dr, cn) : null;
  const tol = Math.max(st.current?.short_tolerance ?? 0, 0.004);
  return (
    <Sheet title={t('t_shift_close', { till: tx.activity ?? '' })} onClose={() => st.setSheet(null)} action={{ label: t('ok_close_till'), busy, onPress: () => run(async () => {
      if (!isDate(date)) return t('e_date');
      if (cs == null || cs < 0) return t('e_cash_sales');
      if (cn == null || cn < 0) return t('e_counted');
      if (m && Math.abs(m.diff) > tol && !note.trim()) return t('e_countnote');
      await st.close(tx, { settle_date: date, amount: cs, card: parseAmount(card) ?? 0, drops: dr, counted: cn, receipt_no: zno.trim() || null, note: note.trim() || null });
    }) }}>
      <Card><Text>{t('shift_info', { till: tx.activity ?? '', who: tx.person ?? '?', amt: l.eur(tx.given ?? 0), d: l.day(tx.date) })}</Text>
        {outs > 0 ? <Text style={s.mut}>{t('shift_outs', { amt: l.eur(outs) })}</Text> : null}</Card>
      <Field label={t('f_cash_sales')} value={cash} onChange={setCash} money hint={t('z_hint')} />
      <Field label={t('f_card_sales')} value={card} onChange={setCard} money />
      <Field label={t('f_drops')} value={drops} onChange={setDrops} money hint={t('drops_hint')} />
      <Field label={t('f_drawer')} value={counted} onChange={setCounted} money />
      <Card>
        <Text style={{ fontWeight: '700', color: !m ? C.ink : Math.abs(m.diff) <= tol ? C.ok : C.red }}>
          {!m ? t('shift_enter') : t('shift_cmp', { e: l.eur(m.expected), c: l.eur(cn!) }) + (Math.abs(m.diff) < 0.005 ? t('count_match') : t(m.diff < 0 ? 'count_short' : 'count_over', { amt: l.eur(Math.abs(m.diff)) }))}
        </Text>
        {m && Math.abs(m.diff) > 0.004 && Math.abs(m.diff) <= tol ? <Text style={s.mut}>{t('within_tol', { amt: l.eur(tol) })}</Text> : null}
      </Card>
      <Field label={t('f_date')} value={date} onChange={setDate} placeholder={t('date_ph')} />
      <Field label={t('f_zno')} value={zno} onChange={setZno} />
      <Field label={t('f_note_count')} value={note} onChange={setNote} />
      <Err text={error} />
    </Sheet>
  );
}

/** Daily report for every till: the paper "Z" summary the manager signs. */
export function DaySheet({ date }: { date: string }) {
  const st = useStore();
  const { t, l } = st;
  const [d, setD] = useState(date);
  const r = dayReport(st.tx, d);
  const row = (k: string, v: number, red = false) => (
    <View key={k} style={[s.row, { justifyContent: 'space-between' }]}><Text style={s.mut}>{t(k)}</Text><Text style={{ fontVariant: ['tabular-nums'], color: red ? C.red : C.ink, fontWeight: '600' }}>{l.eur(v)}</Text></View>
  );
  const shift = (x: number) => { const v = new Date(Date.parse(d) + x * 864e5).toISOString().slice(0, 10); setD(v); };
  return (
    <Sheet title={t('t_day', { d: l.day(d) })} onClose={() => st.setSheet(null)}>
      <View style={[s.row, { marginBottom: 12 }]}><Btn small title="‹" onPress={() => shift(-1)} /><Text style={{ flex: 1, textAlign: 'center', fontWeight: '700' }}>{l.day(d)} {d.slice(0, 4)}</Text><Btn small title="›" disabled={d >= today()} onPress={() => shift(1)} /></View>
      <Card title={t('h_day_total')}>
        {row('z_cash', r.cashSales)}{row('z_card', r.card)}{r.otherSales ? row('z_other', r.otherSales) : null}{r.cod ? row('z_cod', r.cod) : null}
        {row('z_refunds', r.refunds, r.refunds > 0)}{row('z_paidouts', r.paidOuts)}{row('z_deposits', r.deposits)}
        <View style={[s.row, { justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: C.line, paddingTop: 6 }]}><Text style={{ fontWeight: '800' }}>{t('z_overshort')}</Text><Text style={{ fontWeight: '800', color: Math.abs(r.overShort) < 0.005 ? C.ok : C.red }}>{sign(r.overShort)}{l.eur(Math.abs(r.overShort))}</Text></View>
        <View style={[s.row, { justifyContent: 'space-between' }]}><Text style={{ fontWeight: '800' }}>{t('z_turnover')}</Text><Text style={{ fontWeight: '800' }}>{l.eur(r.cashSales + r.card + r.otherSales - r.refunds)}</Text></View>
      </Card>
      <Card title={t('h_day_shifts')}>
        {r.shifts.length === 0 ? <Text style={s.mut}>{t('no_shifts')}</Text> : r.shifts.map((x) => (
          <View key={x.id} style={[s.row, { justifyContent: 'space-between', paddingVertical: 4 }]}>
            <Text style={{ flex: 1 }}>{x.activity} · {x.person}</Text>
            <Text style={{ fontVariant: ['tabular-nums'] }}>{l.eur(x.amount ?? 0)} + {l.eur(x.card ?? 0)}</Text>
            <Text style={{ width: 80, textAlign: 'right', color: Math.abs(x.diff ?? 0) < 0.005 ? C.ok : C.red, fontWeight: '700' }}>{sign(x.diff ?? 0)}{l.eur(Math.abs(x.diff ?? 0))}</Text>
          </View>
        ))}
      </Card>
      <Text style={s.mut}>{t('z_note')}</Text>
    </Sheet>
  );
}

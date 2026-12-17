import React, { useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { amountText, isDate, looksLikeName, normCode, parseAmount, r2, today } from '../i18n';
import { Receipt, Tx, balance, codes, liveReceipts, modsOf, settleMath, typeOf } from '../ledger';
import { Sheet as SheetT, useStore } from '../store';
import { Btn, C, Card, Field, Select, Sheet, Tag, s } from '../ui';
import { LangSwitch, TypePicker } from './Start';
import { BusinessType, CATEGORIES, DEFAULT_LIMITS, DEFAULT_MODULES, Module, MODULES } from '../business';

export function useSave() {
  const st = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Runs a save; on success the sheet closes, or moves on to `next`. */
  const run = async (f: () => Promise<string | null | void>, next: SheetT | null = null) => {
    setError(null); setBusy(true);
    try { const problem = await f(); if (problem) setError(problem); else st.setSheet(next); }
    catch (e) { setError(st.errorText(e)); }
    finally { setBusy(false); }
  };
  return { busy, error, run };
}

export function Err({ text }: { text: string | null }) {
  return text ? <Text style={{ color: C.red, fontWeight: '600', marginBottom: 10 }} accessibilityLiveRegion="polite">{text}</Text> : null;
}

export function CodeInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label?: string }) {
  const st = useStore();
  const known = codes(st.tx).filter((c) => !value || c.startsWith(normCode(value))).slice(0, 8);
  return (
    <View>
      <Field label={label ?? st.tb('f_code')} value={value} onChange={onChange} upper hint={st.t('f_code_hint')} />
      {known.length && !known.includes(normCode(value)) ? (
        <View style={[s.row, { flexWrap: 'wrap', marginTop: -6, marginBottom: 12, gap: 6 }]}>
          {known.map((c) => <Pressable key={c} accessibilityRole="button" onPress={() => onChange(c)} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: C.chip }}><Text style={{ fontWeight: '700' }}>{c}</Text></Pressable>)}
        </View>
      ) : null}
    </View>
  );
}

export function CatSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const st = useStore();
  return <Select label={st.t('f_cat')} value={value} onChange={onChange} options={CATEGORIES[st.btype].map((c) => ({ value: c, label: st.t('cat_' + c) }))} />;
}

export function ReceiptPick({ code, value, onChange }: { code: string; value: Receipt | undefined; onChange: (r: Receipt | undefined) => void }) {
  const st = useStore();
  const { t, l } = st;
  const c = normCode(code);
  const open = liveReceipts(st.receipts).filter((r) => !r.linked_tx || r.id === value?.id)
    .sort((a, b) => Number(b.person === c) - Number(a.person === c) || ((b.uploaded_at ?? '') < (a.uploaded_at ?? '') ? -1 : 1));
  if (!open.length) return null;
  return <Select label={t('rec_pick')} value={value?.id ?? ''} onChange={(id) => onChange(open.find((r) => r.id === id))}
    options={[{ value: '', label: t('none') }, ...open.map((r) => ({ value: r.id, label: [r.total != null ? l.eur(r.total) : t('rc_amount_q'), r.vendor || r.name, r.person, l.day(r.date)].filter(Boolean).join(' · ') }))]} />;
}

export function TopUpForm() {
  const st = useStore();
  const { t } = st;
  const { busy, error, run } = useSave();
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  return (
    <Sheet title={t('t_topup')} onClose={() => st.setSheet(null)} action={{ label: t('ok_topup'), busy, onPress: () => run(async () => {
      const a = parseAmount(amount);
      if (!isDate(date)) return t('e_date');
      if (!a || a <= 0) return t('e_amount_add');
      await st.addTx({ type: 'topup', date, amount: a, note: note.trim() || null });
    }) }}>
      <Field label={t('f_date')} value={date} onChange={setDate} placeholder={t('date_ph')} />
      <Field label={t('f_added')} value={amount} onChange={setAmount} money />
      <Field label={t('f_source')} value={note} onChange={setNote} placeholder={t('f_source_ph')} />
      <Err text={error} />
    </Sheet>
  );
}

export function AdvanceForm() {
  const st = useStore();
  const { t, l } = st;
  const { busy, error, run } = useSave();
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [code, setCode] = useState('');
  const [cat, setCat] = useState(CATEGORIES[st.btype][0]);
  const [activity, setActivity] = useState('');
  const [note, setNote] = useState('');
  return (
    <Sheet title={t('t_adv')} onClose={() => st.setSheet(null)} action={{ label: t('ok_adv'), busy, onPress: () => run(async () => {
      const a = parseAmount(amount), bal = balance(st.tx), cap = st.current?.cap ?? 0;
      if (!isDate(date)) return t('e_date');
      if (!code.trim()) return t('e_code');
      if (looksLikeName(code)) return t('e_name');
      if (!a || a <= 0) return t('e_given');
      if (a > bal) return t('e_nocash', { amt: l.eur(bal) });
      if (cap > 0 && a > cap && !note.trim()) return t('e_capnote', { cap: l.eur(cap) });
      await st.addTx({ type: 'advance', date, person: normCode(code), cat, activity: activity.trim() || null, given: a, status: 'open', note: note.trim() || null });
    }) }}>
      <Field label={t('f_date')} value={date} onChange={setDate} placeholder={t('date_ph')} />
      <Field label={t('f_given')} value={amount} onChange={setAmount} money />
      <CodeInput value={code} onChange={setCode} />
      <CatSelect value={cat} onChange={setCat} />
      <Field label={t('f_act')} value={activity} onChange={setActivity} placeholder={t('f_act_ph')} />
      <Field label={t('f_note')} value={note} onChange={setNote} />
      <Text style={s.mut}>{t('adv_hint')}</Text>
      <Err text={error} />
    </Sheet>
  );
}

export function SettleForm({ tx, preset }: { tx: Tx; preset?: Receipt }) {
  const st = useStore();
  const { t, l } = st;
  const { busy, error, run } = useSave();
  const given = tx.given ?? 0;
  const [date, setDate] = useState(today());
  const [spent, setSpent] = useState(amountText(preset?.total));
  const [change, setChange] = useState('');
  const [receipt, setReceipt] = useState<Receipt | undefined>(preset);
  const [receiptNo, setReceiptNo] = useState(preset?.receipt_no ?? '');
  const [note, setNote] = useState('');
  const sp = parseAmount(spent), ch = parseAmount(change) ?? 0;
  const m = sp != null && sp >= 0 ? settleMath(given, sp, ch) : null;
  const result = m == null ? { text: t('set_enter'), color: C.mut }
    : sp! > given ? { text: t('set_more', { amt: l.eur(m.reimb), who: tx.person ?? '?' }), color: C.red }
    : { text: t('set_exp', { amt: l.eur(r2(given - sp!)) }) + (Math.abs(m.gap) < 0.005 ? t('set_ok') : m.gap > 0 ? t('set_missing', { amt: l.eur(m.gap) }) : t('set_toomuch', { amt: l.eur(-m.gap) })), color: Math.abs(m.gap) < 0.005 ? C.ok : C.red };
  return (
    <Sheet title={t('t_settle')} onClose={() => st.setSheet(null)} action={{ label: t('ok_settle'), busy, onPress: () => run(async () => {
      if (!isDate(date)) return t('e_date');
      if (sp == null || sp < 0 || !m) return t('e_spent');
      if (Math.abs(m.gap) > 0.004 && !note.trim()) return t('e_gapnote');
      await st.settle(tx, { settle_date: date, spent: sp, change_returned: m.change_returned, note: note.trim() || null }, receipt, receiptNo.trim() || undefined);
    }) }}>
      <Card><Text>{t('set_info', { who: tx.person ?? '?', amt: l.eur(given), d: l.day(tx.date), act: tx.activity || t('act_default') })}</Text></Card>
      <Field label={t('f_retdate')} value={date} onChange={setDate} placeholder={t('date_ph')} />
      <Field label={t('f_spent')} value={spent} onChange={setSpent} money />
      {sp == null || sp <= given ? <Field label={t('f_change')} value={change} onChange={setChange} money /> : null}
      <Card><Text style={{ color: result.color, fontWeight: '700', fontSize: 16 }}>{result.text}</Text></Card>
      <ReceiptPick code={tx.person ?? ''} value={receipt} onChange={(r) => { setReceipt(r); if (r?.total != null && !spent) setSpent(amountText(r.total)); if (r?.receipt_no) setReceiptNo(r.receipt_no); }} />
      <Field label={t('rec_no')} value={receiptNo} onChange={setReceiptNo} />
      <Field label={t('f_note_gap')} value={note} onChange={setNote} multiline />
      <Err text={error} />
    </Sheet>
  );
}

export function ReimburseForm({ preset }: { preset?: Receipt }) {
  const st = useStore();
  const { t } = st;
  const { busy, error, run } = useSave();
  const [date, setDate] = useState(preset?.date ?? today());
  const [amount, setAmount] = useState(amountText(preset?.total));
  const [code, setCode] = useState(preset?.person ?? '');
  const [cat, setCat] = useState(CATEGORIES[st.btype][0]);
  const [activity, setActivity] = useState(preset?.vendor ? preset.vendor + (preset.items?.length ? ': ' + preset.items.slice(0, 3).join(', ') : '') : '');
  const [receipt, setReceipt] = useState<Receipt | undefined>(preset);
  const [receiptNo, setReceiptNo] = useState(preset?.receipt_no ?? '');
  const [note, setNote] = useState('');
  const apply = (r?: Receipt) => {
    setReceipt(r);
    if (!r) return;
    if (r.total != null) setAmount(amountText(r.total));
    if (r.date) setDate(r.date);
    if (r.receipt_no && !receiptNo) setReceiptNo(r.receipt_no);
    if (r.person && !code) setCode(r.person);
    if (r.vendor && !activity) setActivity(r.vendor);
  };
  return (
    <Sheet title={t('t_reimb')} onClose={() => st.setSheet(null)} action={{ label: t('ok_reimb'), busy, onPress: () => run(async () => {
      const a = parseAmount(amount);
      if (!isDate(date)) return t('e_date');
      if (!code.trim()) return t('e_code');
      if (looksLikeName(code)) return t('e_name');
      if (!a || a <= 0) return t('e_amt_rec');
      if (!receipt && !receiptNo.trim() && !note.trim()) return t('e_norec');
      await st.addTxWithReceipt({ type: 'reimburse', date, person: normCode(code), cat, activity: activity.trim() || null, amount: a, receipt_no: receiptNo.trim() || null, note: note.trim() || null }, receipt);
    }) }}>
      <Text style={[s.mut, { marginBottom: 10 }]}>{t('reimb_hint')}</Text>
      <Field label={t('f_date')} value={date} onChange={setDate} placeholder={t('date_ph')} />
      <Field label={t('f_onrec')} value={amount} onChange={setAmount} money />
      <CodeInput value={code} onChange={setCode} />
      <CatSelect value={cat} onChange={setCat} />
      <Field label={t('f_bought')} value={activity} onChange={setActivity} />
      <ReceiptPick code={code} value={receipt} onChange={apply} />
      <Field label={t('rec_no')} value={receiptNo} onChange={setReceiptNo} />
      <Field label={t('f_note')} value={note} onChange={setNote} />
      <Err text={error} />
    </Sheet>
  );
}

const DENOMS = [50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01];
export function CountForm() {
  const st = useStore();
  const { t, l } = st;
  const { busy, error, run } = useSave();
  const [counts, setCounts] = useState<number[]>(DENOMS.map(() => 0));
  const [typed, setTyped] = useState('');
  const [date, setDate] = useState(today());
  const [adjust, setAdjust] = useState(false);
  const [note, setNote] = useState('');
  const expected = balance(st.tx);
  const fromCoins = r2(DENOMS.reduce((a, d, i) => a + d * counts[i], 0));
  const counted = parseAmount(typed) ?? (fromCoins > 0 ? fromCoins : null);
  const diff = counted == null ? null : r2(counted - expected);
  const bump = (i: number, by: number) => setCounts((c) => c.map((v, j) => (j === i ? Math.max(0, v + by) : v)));
  return (
    <Sheet title={t('t_count')} onClose={() => st.setSheet(null)} action={{ label: t('ok_count'), busy, onPress: () => run(async () => {
      if (!isDate(date)) return t('e_date');
      if (counted == null || counted < 0) return t('e_counted');
      if (Math.abs(diff!) > 0.004 && !note.trim()) return t('e_countnote');
      await st.addTx({ type: 'count', date, counted, expected, diff: diff!, adjust: adjust && Math.abs(diff!) > 0.004, note: note.trim() || null });
    }) }}>
      <Text style={[s.mut, { marginBottom: 10 }]}>{t('count_hint')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
        {DENOMS.map((d, i) => (
          <View key={d} style={{ flexBasis: '47%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 6, gap: 6 }}>
            <Text style={{ width: 52, fontWeight: '700' }}>{d >= 1 ? `${d} €` : `${Math.round(d * 100)} ct`}</Text>
            <Btn small title="−" onPress={() => bump(i, -1)} />
            <Text style={{ minWidth: 26, textAlign: 'center', fontVariant: ['tabular-nums'] }}>{counts[i]}</Text>
            <Btn small title="+" onPress={() => bump(i, 1)} />
          </View>
        ))}
      </View>
      <Field label={t('f_date')} value={date} onChange={setDate} placeholder={t('date_ph')} />
      <Field label={t('f_counted')} value={typed} onChange={setTyped} money placeholder={fromCoins > 0 ? amountText(fromCoins) : '0,00'} />
      <Card>
        <Text style={{ fontWeight: '700', color: diff == null ? C.ink : Math.abs(diff) < 0.005 ? C.ok : C.red }}>
          {diff == null ? t('count_book', { amt: l.eur(expected) }) : t('count_cmp', { b: l.eur(expected), c: l.eur(counted!) }) + (Math.abs(diff) < 0.005 ? t('count_match') : t(diff < 0 ? 'count_short' : 'count_over', { amt: l.eur(Math.abs(diff)) }))}
        </Text>
      </Card>
      <View style={[s.row, { marginBottom: 12 }]}><Switch value={adjust} onValueChange={setAdjust} accessibilityLabel={t('count_adj')} /><Text style={{ flex: 1 }}>{t('count_adj')}</Text></View>
      <Field label={t('f_note_count')} value={note} onChange={setNote} />
      <Err text={error} />
    </Sheet>
  );
}

export function SettingsForm() {
  const st = useStore();
  const { t } = st;
  const cur = st.current!;
  const [name, setName] = useState(cur.name);
  const [stale, setStale] = useState(String(cur.stale_days));
  const [budget, setBudget] = useState(amountText(cur.budget));
  const [cap, setCap] = useState(amountText(cur.cap));
  const [btype, setBtype] = useState<BusinessType>(typeOf(cur));
  const [mods, setMods] = useState<Module[]>(modsOf(cur));
  const [cashLimit, setCashLimit] = useState(amountText(cur.cash_limit ?? 0));
  const [refundLimit, setRefundLimit] = useState(amountText(cur.refund_limit ?? 0));
  const [tol, setTol] = useState(amountText(cur.short_tolerance ?? 0));
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'contributor' | 'viewer'>('contributor');
  const [info, setInfo] = useState<string | null>(null);
  const tryIt = async (f: () => Promise<void>, ok: string) => { try { await f(); setInfo(ok); } catch (e) { setInfo(st.errorText(e)); } };
  return (
    <Sheet title={t('t_settings')} onClose={() => st.setSheet(null)}>
      <Text style={s.label}>{t('f_lang')}</Text>
      <LangSwitch />
      {st.isAdmin ? (
        <Card title={t('t_settings')}>
          <Field label={t('f_site')} value={name} onChange={setName} />
          <Field label={t('f_stale')} value={stale} onChange={setStale} keyboard="number-pad" />
          <Field label={t('f_budget')} value={budget} onChange={setBudget} money />
          <Field label={t('f_cap')} value={cap} onChange={setCap} money />
          <Field label={t('f_cash_limit')} value={cashLimit} onChange={setCashLimit} money hint={t('cash_limit_hint')} />
          {mods.includes('tills') ? (
            <>
              <Field label={t('f_refund_limit')} value={refundLimit} onChange={setRefundLimit} money hint={t('refund_limit_hint')} />
              <Field label={t('f_tolerance')} value={tol} onChange={setTol} money hint={t('tolerance_hint')} />
            </>
          ) : null}
          <Btn title={t('ok_save')} kind="primary" onPress={() => tryIt(() => st.saveSettings({ name: name.trim() || cur.name, stale_days: Math.min(90, Math.max(1, parseInt(stale, 10) || 7)), budget: parseAmount(budget) ?? 0, cap: parseAmount(cap) ?? 0,
            business_type: btype, modules: mods.length ? mods : ['advances'], cash_limit: parseAmount(cashLimit) ?? 0, refund_limit: parseAmount(refundLimit) ?? 0, short_tolerance: parseAmount(tol) ?? 0 }), t('done'))} />
        </Card>
      ) : null}
      {st.isAdmin ? (
        <Card title={t('h_business')}>
          <TypePicker value={btype} onChange={(b) => { setBtype(b); setMods(DEFAULT_MODULES[b]); const d = DEFAULT_LIMITS[b]; setCashLimit(amountText(d.cash_limit)); setRefundLimit(amountText(d.refund_limit)); setTol(amountText(d.short_tolerance)); }} />
          <Text style={s.label}>{t('h_modules')}</Text>
          {MODULES.map((m) => (
            <View key={m} style={[s.row, { paddingVertical: 4 }]}>
              <Switch value={mods.includes(m)} onValueChange={(v) => setMods((x) => (v ? [...x, m] : x.filter((y) => y !== m)))} accessibilityLabel={t('mod_' + m)} />
              <View style={{ flex: 1 }}><Text style={{ fontWeight: '700' }}>{t('mod_' + m)}</Text><Text style={s.mut}>{t('mod_' + m + '_s')}</Text></View>
            </View>
          ))}
          <Text style={s.mut}>{t('modules_save')}</Text>
        </Card>
      ) : null}
      {st.isAdmin && !st.demo ? (
        <Card title={t('inv_t')}>
          <Field label={t('inv_email')} value={email} onChange={setEmail} keyboard="email-address" />
          <Select label={t('inv_role')} value={role} onChange={setRole} options={(['contributor', 'viewer', 'admin'] as const).map((r) => ({ value: r, label: t('role_' + r) }))} />
          <Btn title={t('inv_send')} disabled={!email.includes('@')} onPress={() => { const e = email; tryIt(async () => { await st.invite(e, role); setEmail(''); }, t('inv_done', { e })); }} />
          <Text style={[s.label, { marginTop: 10 }]}>{t('members_h')}</Text>
          {st.members.map((m) => <View key={m.user_id} style={[s.row, { justifyContent: 'space-between' }]}><Text>{m.user_id === st.user?.id ? t('you') : m.user_id.slice(0, 8)}</Text><Tag text={t('role_' + m.role)} /></View>)}
          {st.invites.filter((i) => !i.accepted_at).map((i) => <View key={i.id} style={[s.row, { justifyContent: 'space-between' }]}><Text style={s.mut}>{i.email}</Text><Tag text={t('role_' + i.role)} color={C.amber} /></View>)}
        </Card>
      ) : null}
      {info ? <Text style={{ marginBottom: 12, fontWeight: '600' }}>{info}</Text> : null}
      <Card title={t('privacy_h')}><Text style={s.mut}>{t('privacy_txt')}</Text></Card>
      <View style={{ gap: 10 }}>
        {st.demo ? (
          <>
            <Btn title={t('switch_st')} onPress={() => { st.setSheet(null); st.leaveStructure(); }} />
            <Btn title={t('demo_exit')} onPress={() => { st.setSheet(null); st.leaveDemo(); }} />
          </>
        ) : (
          <>
            <Btn title={t('switch_st')} onPress={() => { st.setSheet(null); st.leaveStructure(); }} />
            <Btn title={t('signout')} kind="danger" onPress={() => { st.setSheet(null); st.signOut(); }} />
          </>
        )}
        <Text style={[s.mut, { textAlign: 'center' }]}>{st.user?.email} · {t('version', { v: '1.1' })}</Text>
      </View>
    </Sheet>
  );
}

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { amountText, isDate, normCode, parseAmount } from '../i18n';
import { Receipt, Tx, candidates, entryLabel } from '../ledger';
import { useStore } from '../store';
import { Btn, C, Card, Field, Select, Sheet, s } from '../ui';
import { ReceiptImage } from './Receipts';

export function EntryDetail({ tx }: { tx: Tx }) {
  const st = useStore();
  const { t, l } = st;
  const x = st.tx.find((y) => y.id === tx.id) ?? tx;
  const rc = st.receipts.find((r) => r.id === x.receipt_id);
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const rows: [string, string][] = [];
  const r = (k: string, v: string) => rows.push([t(k), v]);
  r('d_type', t('ty_' + x.type) + (x.voided ? t('d_voided') : ''));
  r('d_date', l.day(x.date));
  if (x.person) r(x.type === 'shift' || x.type === 'refund' ? 'f_cashier' : x.type === 'cod' ? 'f_driver' : 'd_code', x.person);
  if (x.activity) r(x.type === 'bill' ? 'f_supplier' : x.type === 'shift' ? 'f_till' : x.type === 'cod' ? 'f_ref' : 'd_act', x.activity);
  if (x.cat) r('d_cat', l.category(x.cat));
  if (x.type === 'topup' || x.type === 'reimburse') r('d_amount', l.eur(x.amount ?? 0));
  if (x.type === 'advance') {
    r('d_given', l.eur(x.given ?? 0));
    r('d_status', x.status === 'settled' ? t('d_settled', { d: l.day(x.settle_date) }) : t('d_open'));
    if (x.status === 'settled') { r('d_receipts', l.eur(x.spent ?? 0)); r('d_change', l.eur(x.change_returned ?? 0)); if (x.reimb) r('d_paidback', l.eur(x.reimb)); r('d_gap', l.eur(x.gap ?? 0)); }
  }
  if (['sale', 'expense', 'refund', 'deposit', 'withdrawal'].includes(x.type)) r('d_amount', l.eur(x.amount ?? 0));
  if (x.type === 'bill') {
    r('d_amount', l.eur(x.amount ?? 0)); if (x.due_date) r('d_due', l.day(x.due_date) + ' ' + x.due_date.slice(0, 4));
    r('d_status', x.status === 'settled' ? t('d_paid', { d: l.day(x.settle_date), m: t(x.method === 'cash' ? 'm_cash' : 'm_bank') }) : t('d_unpaid'));
  }
  if (x.type === 'cod') {
    r('d_to_collect', l.eur(x.amount ?? 0));
    r('d_status', x.status === 'settled' ? t('d_handed', { d: l.day(x.settle_date) }) : t('d_with_driver'));
    if (x.status === 'settled') { r('d_counted', l.eur(x.counted ?? 0)); r('d_diff', l.eur(x.diff ?? 0)); }
  }
  if (x.type === 'shift') {
    r('d_float', l.eur(x.given ?? 0));
    r('d_status', x.status === 'settled' ? t('d_closed', { d: l.day(x.settle_date) }) : t('d_till_open'));
    if (x.status === 'settled') {
      r('z_cash', l.eur(x.amount ?? 0)); r('z_card', l.eur(x.card ?? 0)); if (x.drops) r('f_drops', l.eur(x.drops));
      r('d_expected', l.eur(x.expected ?? 0)); r('d_counted', l.eur(x.counted ?? 0)); r('z_overshort', l.eur(x.diff ?? 0));
    }
  }
  if (x.shift_id) { const sh = st.tx.find((y) => y.id === x.shift_id); if (sh) r('f_shift', `${sh.activity} · ${sh.person}`); }
  if (x.type === 'count') { r('d_book', l.eur(x.expected ?? 0)); r('d_counted', l.eur(x.counted ?? 0)); r('d_diff', l.eur(x.diff ?? 0)); r('d_adjusted', t(x.adjust ? 'yes' : 'no')); }
  if (x.receipt_no) r('d_recno', x.receipt_no);
  if (x.note) r('d_note', x.note);
  if (x.void_reason) r('d_void_reason', x.void_reason);
  return (
    <Sheet title={t('t_detail')} onClose={() => st.setSheet(null)}>
      <Card>
        {rows.map(([k, v]) => <View key={k} style={[s.row, { justifyContent: 'space-between', alignItems: 'flex-start' }]}><Text style={s.mut}>{k}</Text><Text style={{ flex: 1, textAlign: 'right', color: C.ink }}>{v}</Text></View>)}
      </Card>
      {rc ? <Pressable onPress={() => st.setSheet({ kind: 'receipt', receipt: rc })} style={{ borderRadius: 12, overflow: 'hidden', marginBottom: 16 }}><ReceiptImage receipt={rc} height={260} fit /></Pressable> : null}
      {!x.voided && st.canWrite ? (
        <View style={{ gap: 10 }}>
          {x.type === 'advance' && x.status !== 'settled' ? <Btn kind="primary" title={t('settle_this')} onPress={() => st.setSheet({ kind: 'settle', tx: x })} /> : null}
          {x.type === 'shift' && x.status !== 'settled' ? <Btn kind="primary" title={t('a_close')} onPress={() => st.setSheet({ kind: 'shiftClose', tx: x })} /> : null}
          {x.type === 'cod' && x.status !== 'settled' ? <Btn kind="primary" title={t('a_handin')} onPress={() => st.setSheet({ kind: 'codSettle', tx: x })} /> : null}
          {x.type === 'bill' && x.status !== 'settled' ? <Btn kind="primary" title={t('a_pay')} onPress={() => st.setSheet({ kind: 'billPay', tx: x })} /> : null}
          {voiding ? (
            <>
              <Field label={t('void_why')} value={reason} onChange={setReason} />
              <Btn kind="danger" title={t('void_ok')} onPress={async () => {
                if (!reason.trim()) { setError(t('void_need')); return; }
                try { await st.voidTx(x, reason.trim()); st.setSheet(null); } catch (e) { setError(st.errorText(e)); }
              }} />
            </>
          ) : <Btn kind="danger" title={t('void')} onPress={() => setVoiding(true)} />}
          {error ? <Text style={{ color: C.red }}>{error}</Text> : null}
        </View>
      ) : null}
    </Sheet>
  );
}

export function ReceiptDetail({ receipt }: { receipt: Receipt }) {
  const st = useStore();
  const { t, l } = st;
  const [r, setR] = useState<Receipt>(receipt);
  const [total, setTotal] = useState(amountText(receipt.total));
  const [link, setLink] = useState(receipt.linked_tx ?? '');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const probe = { ...r, total: parseAmount(total) };
  const cands = candidates(st.tx, probe);
  const linkedTx = r.linked_tx ? st.tx.find((x) => x.id === r.linked_tx) : undefined;
  const options = [{ value: '', label: t('rc_notlinked') }, ...cands.map((c) => ({ value: c.tx.id, label: (c.score >= 4 ? '★ ' : '') + entryLabel(c.tx, l) }))];
  if (linkedTx && !cands.some((c) => c.tx.id === linkedTx.id)) options.splice(1, 0, { value: linkedTx.id, label: entryLabel(linkedTx, l) });
  const save = async () => {
    setBusy(true);
    try {
      if (r.date && !isDate(r.date)) { setStatus(t('e_date')); return; }
      const u = { ...r, total: parseAmount(total), person: r.person ? normCode(r.person) : null };
      await st.saveReceipt(u);
      if (link && link !== receipt.linked_tx) await st.link(u, st.tx.find((x) => x.id === link)!);
      else if (!link && receipt.linked_tx) await st.unlink(u);
      st.setSheet(null);
    } catch (e) { setStatus(st.errorText(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet title={t('t_rc')} onClose={() => st.setSheet(null)} action={st.canWrite ? { label: t('rc_save'), onPress: save, busy } : undefined}>
      <View style={{ borderRadius: 12, overflow: 'hidden', marginBottom: 16 }}><ReceiptImage receipt={r} height={300} fit /></View>
      <Field label={t('rc_date')} value={r.date ?? ''} onChange={(v) => setR({ ...r, date: v || null })} placeholder={t('date_ph')} />
      <Field label={t('rc_total')} value={total} onChange={setTotal} money />
      <Field label={t('rc_shop')} value={r.vendor ?? ''} onChange={(v) => setR({ ...r, vendor: v })} />
      <Field label={t('rec_no')} value={r.receipt_no ?? ''} onChange={(v) => setR({ ...r, receipt_no: v })} />
      <Field label={t('f_code')} value={r.person ?? ''} onChange={(v) => setR({ ...r, person: v })} upper hint={t('f_code_hint')} />
      {r.items?.length ? <Text style={[s.mut, { marginBottom: 10 }]}>{t('rc_items', { i: r.items.join(', ') })}</Text> : null}
      {st.canWrite && r.content_type.startsWith('image/') ? (
        <View style={{ marginBottom: 14, gap: 6 }}>
          <Btn title={t(r.ai_read ? 'rc_again' : 'rc_read')} disabled={busy} onPress={async () => {
            setBusy(true); setStatus(t('ai_reading'));
            const res = await st.read(r, true);
            setR(res.receipt); setTotal(amountText(res.receipt.total)); setStatus(res.message); setBusy(false);
          }} />
          {status ? <Text style={s.mut}>{status}</Text> : null}
        </View>
      ) : status ? <Text style={s.mut}>{status}</Text> : null}
      <Select label={t('rc_belongs')} value={link} onChange={setLink} options={options} />
      {!r.linked_tx && st.canWrite ? <Btn title={t('rc_create')} onPress={() => st.setSheet({ kind: 'reimburse', receipt: { ...r, total: parseAmount(total) } })} style={{ marginBottom: 10 }} /> : null}
      {!r.linked_tx && st.canWrite && (st.isAdmin || r.uploaded_by === st.user?.id) ? <Btn kind="danger" title={t('rc_remove')} onPress={async () => { try { await st.removeReceipt(r); st.setSheet(null); } catch (e) { setStatus(st.errorText(e)); } }} /> : null}
    </Sheet>
  );
}

/** After a scan: the photo, what the AI read, the best matching entry and one-tap actions. */
export function ScanResult({ receipt, localUri }: { receipt: Receipt; localUri?: string }) {
  const st = useStore();
  const { t, l } = st;
  const [r, setR] = useState(receipt);
  const [reading, setReading] = useState(true);
  const [status, setStatus] = useState('');
  const [linked, setLinked] = useState(false);
  useEffect(() => { (async () => { const res = await st.read(receipt); setR(res.receipt); setStatus(res.ok ? '' : res.message); setReading(false); })(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const top = candidates(st.tx, r)[0];
  const best = top && top.score >= 4 ? top.tx : undefined;
  const read = [r.total != null ? l.eur(r.total) : null, r.vendor, r.date ? l.day(r.date) : null].filter(Boolean).join(' · ');
  return (
    <Sheet title={t('scan_t')} onClose={() => st.setSheet(null)}>
      {localUri ? <Image source={{ uri: localUri }} style={{ width: '100%', height: 280, borderRadius: 12, marginBottom: 14 }} resizeMode="contain" /> : <View style={{ borderRadius: 12, overflow: 'hidden', marginBottom: 14 }}><ReceiptImage receipt={r} height={280} fit /></View>}
      {reading ? <View style={[s.row, { marginBottom: 12 }]}><ActivityIndicator /><Text>{t('scan_reading')}</Text></View> : null}
      {status ? <Text style={[s.mut, { marginBottom: 10 }]}>{status}</Text> : null}
      {read ? <Text style={{ fontSize: 20, fontWeight: '800', marginBottom: 12, color: C.ink }}>{read}</Text> : null}
      {!reading ? (
        <View style={{ gap: 10 }}>
          {linked ? <Text style={{ color: C.ok, fontWeight: '800', fontSize: 17 }}>✓ {t('scan_done')}</Text>
            : best ? (
              <View style={{ borderWidth: 2, borderColor: C.ok, borderRadius: 12, padding: 14, gap: 8 }}>
                <Text style={{ fontWeight: '800' }}>{t('scan_best')}</Text>
                <Text>{entryLabel(best, l)}</Text>
                {best.type === 'advance' && best.status !== 'settled'
                  ? <Btn kind="primary" title={t('scan_settle')} onPress={() => st.setSheet({ kind: 'settle', tx: best, receipt: r })} />
                  : <Btn kind="primary" title={t('scan_link')} onPress={async () => { try { await st.link(r, best); setLinked(true); } catch (e) { setStatus(st.errorText(e)); } }} />}
              </View>
            ) : <Text style={s.mut}>{t('scan_nomatch')}</Text>}
          {!linked && st.canWrite ? <Btn title={t('scan_reimb')} onPress={() => st.setSheet({ kind: 'reimburse', receipt: r })} /> : null}
          {!linked ? <Btn title={t('scan_more')} onPress={() => st.setSheet({ kind: 'receipt', receipt: r })} /> : null}
          <Btn kind="ghost" title={t(linked ? 'close' : 'scan_later')} onPress={() => st.setSheet(null)} />
        </View>
      ) : null}
    </Sheet>
  );
}

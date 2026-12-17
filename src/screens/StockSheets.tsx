import { CameraView, useCameraPermissions } from 'expo-camera';
import React, { useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { STOCK_OUT_REASONS } from '../business';
import { amountText, isDate, looksLikeName, normCode, parseAmount, today } from '../i18n';
import { useStore } from '../store';
import { Product, findByCode, liveMoves, nextExpiry, qtyOf } from '../stock';
import { Btn, C, Card, Field, Select, Sheet, Tag, s } from '../ui';
import { Err, useSave } from './Forms';

const qtyText = (v?: number | null) => (v == null ? '' : String(v).replace('.', ','));

export function ProductSheet({ product, barcode }: { product?: Product; barcode?: string }) {
  const st = useStore();
  const { t, l } = st;
  const p = product ? st.products.find((x) => x.id === product.id) ?? product : undefined;
  const [editing, setEditing] = useState(!p);
  const [name, setName] = useState(p?.name ?? '');
  const [code, setCode] = useState(p?.barcode ?? barcode ?? '');
  const [sku, setSku] = useState(p?.sku ?? '');
  const [unit, setUnit] = useState(p?.unit ?? 'pc');
  const [cost, setCost] = useState(amountText(p?.cost));
  const [price, setPrice] = useState(amountText(p?.price));
  const [min, setMin] = useState(qtyText(p?.min_qty ?? 0));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setError(null);
    if (!name.trim()) { setError(t('e_pname')); return; }
    const c = parseAmount(cost) ?? 0, pr = parseAmount(price) ?? 0, mq = parseAmount(min) ?? 0;
    if (c < 0 || pr < 0 || mq < 0) { setError(t('e_amount_add')); return; }
    if (code.trim() && st.products.some((x) => x.barcode === code.trim() && x.id !== p?.id)) { setError(t('e_barcode_dup')); return; }
    setBusy(true);
    try {
      const id = await st.saveProduct({ id: p?.id, name: name.trim(), barcode: code.trim() || null, sku: sku.trim() || null, unit: unit.trim() || 'pc', cost: c, price: pr, min_qty: mq, active: true });
      if (!p) st.setSheet({ kind: 'product', product: { id, structure_id: st.current!.id, name: name.trim(), cost: c, price: pr, min_qty: mq } });
      else setEditing(false);
    } catch (e) { setError(st.errorText(e)); } finally { setBusy(false); }
  };
  if (!p || editing) {
    return (
      <Sheet title={p ? t('t_product_edit') : t('t_product_new')} onClose={() => (p ? setEditing(false) : st.setSheet(null))} action={st.canWrite ? { label: t('ok_save'), busy, onPress: save } : undefined}>
        <Field label={t('f_pname')} value={name} onChange={setName} />
        <Field label={t('f_barcode')} value={code} onChange={setCode} keyboard="number-pad" />
        <Field label={t('f_sku')} value={sku} onChange={setSku} />
        <Field label={t('f_unit')} value={unit} onChange={setUnit} hint={t('unit_hint')} />
        <Field label={t('f_cost')} value={cost} onChange={setCost} money />
        <Field label={t('f_price')} value={price} onChange={setPrice} money />
        <Field label={t('f_min')} value={min} onChange={setMin} keyboard="number-pad" hint={t('min_hint')} />
        <Err text={error} />
      </Sheet>
    );
  }
  const qty = qtyOf(st.moves, p.id), exp = nextExpiry(st.moves, p.id);
  const hist = liveMoves(st.moves).filter((m) => m.product_id === p.id).sort((a, b) => ((a.created_at ?? '') < (b.created_at ?? '') ? 1 : -1)).slice(0, 30);
  const margin = p.price > 0 ? Math.round(((p.price - p.cost) / p.price) * 100) : null;
  return (
    <Sheet title={p.name} onClose={() => st.setSheet(null)}>
      <Card>
        <View style={[s.row, { justifyContent: 'space-between' }]}><Text style={s.mut}>{t('on_hand')}</Text><Text style={{ fontSize: 28, fontWeight: '900', color: qty <= p.min_qty && p.min_qty > 0 ? C.amber : C.ink }}>{qtyText(qty)} {p.unit !== 'pc' ? p.unit : ''}</Text></View>
        <Row k={t('f_cost')} v={l.eur(p.cost)} /><Row k={t('f_price')} v={p.price ? l.eur(p.price) : '—'} />
        {margin != null ? <Row k={t('margin')} v={`${margin} %`} /> : null}
        <Row k={t('stock_value')} v={l.eur(Math.max(qty, 0) * p.cost)} />
        <Row k={t('f_min')} v={qtyText(p.min_qty)} />
        {exp ? <Row k={t('next_expiry')} v={l.day(exp) + ' ' + exp.slice(0, 4)} color={exp < today() ? C.red : undefined} /> : null}
        {p.barcode ? <Row k={t('f_barcode')} v={p.barcode} /> : null}
      </Card>
      {st.canWrite ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
          <Btn kind="primary" title={t('a_receive')} style={{ flexBasis: '48%', flexGrow: 1 }} onPress={() => st.setSheet({ kind: 'move', product: p, type: 'in' })} />
          <Btn title={t('a_takeout')} style={{ flexBasis: '48%', flexGrow: 1 }} onPress={() => st.setSheet({ kind: 'move', product: p, type: 'out' })} />
          <Btn title={t('a_stockcount')} style={{ flexBasis: '48%', flexGrow: 1 }} onPress={() => st.setSheet({ kind: 'move', product: p, type: 'count' })} />
          <Btn title={t('a_edit')} style={{ flexBasis: '48%', flexGrow: 1 }} onPress={() => setEditing(true)} />
        </View>
      ) : null}
      <Card title={t('h_moves')}>
        {hist.length === 0 ? <Text style={s.mut}>—</Text> : hist.map((m) => (
          <View key={m.id} style={[s.row, { paddingVertical: 4, alignItems: 'flex-start' }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.ink, fontWeight: '600' }}>{l.day(m.date)} · {t(m.kind === 'in' ? 'mk_in' : m.kind === 'out' ? 'why_' + (m.reason ?? 'sale') : 'mk_count')}</Text>
              <Text style={s.hint}>{[m.supplier, m.receipt_no, m.person, m.expiry ? t('exp_short', { d: l.day(m.expiry) }) : null, m.note].filter(Boolean).join(' · ')}</Text>
              {m.kind === 'in' && m.invoiced_qty != null && m.invoiced_qty > m.qty ? <Tag text={t('tag_inv_gap', { n: qtyText(m.invoiced_qty - m.qty) })} color={C.red} /> : null}
            </View>
            <Text style={{ fontWeight: '700', fontVariant: ['tabular-nums'], color: m.kind === 'in' ? C.ok : m.kind === 'out' ? C.red : (m.diff ?? 0) < 0 ? C.red : C.ok }}>
              {m.kind === 'in' ? '+' + qtyText(m.qty) : m.kind === 'out' ? '−' + qtyText(m.qty) : `= ${qtyText(m.counted)} (${(m.diff ?? 0) >= 0 ? '+' : ''}${qtyText(m.diff)})`}
            </Text>
          </View>
        ))}
      </Card>
    </Sheet>
  );
}

function Row({ k, v, color }: { k: string; v: string; color?: string }) {
  return <View style={[s.row, { justifyContent: 'space-between' }]}><Text style={s.mut}>{k}</Text><Text style={{ color: color ?? C.ink, fontVariant: ['tabular-nums'] }}>{v}</Text></View>;
}

/** Goods received (with the quantity on the supplier's invoice), goods out (with a reason), or a shelf count. */
export function MoveForm({ product, type }: { product: Product; type: 'in' | 'out' | 'count' }) {
  const st = useStore();
  const { t, l } = st;
  const { busy, error, run } = useSave();
  const onHand = qtyOf(st.moves, product.id);
  const [date, setDate] = useState(today());
  const [qty, setQty] = useState('');
  const [inv, setInv] = useState('');
  const [cost, setCost] = useState(amountText(product.cost));
  const [expiry, setExpiry] = useState('');
  const [supplier, setSupplier] = useState(liveMoves(st.moves).filter((m) => m.product_id === product.id && m.kind === 'in').slice(-1)[0]?.supplier ?? '');
  const [no, setNo] = useState('');
  const [reason, setReason] = useState<string>('sale');
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const q = parseAmount(qty);
  const iq = parseAmount(inv);
  const diff = type === 'count' && q != null ? Math.round((q - onHand) * 1000) / 1000 : null;
  return (
    <Sheet title={t(type === 'in' ? 't_receive' : type === 'out' ? 't_takeout' : 't_stockcount') + ' · ' + product.name} onClose={() => st.setSheet({ kind: 'product', product })}
      action={{ label: t('ok_save'), busy, onPress: () => run(async () => {
        if (!isDate(date)) return t('e_date');
        if (q == null || q < 0 || (type !== 'count' && q === 0)) return t('e_qty');
        if (type === 'out' && q > onHand + 0.0005) return t('e_stock_low');
        if (type === 'in' && expiry && !isDate(expiry)) return t('e_date');
        if (code.trim() && looksLikeName(code)) return t('e_name');
        if (type === 'out' && reason === 'theft' && !note.trim()) return t('e_reason');
        if (type === 'count' && diff != null && Math.abs(diff) > 0.0005 && !note.trim()) return t('e_countnote');
        await st.addMove({ product_id: product.id, date, kind: type, qty: q, counted: type === 'count' ? q : null, reason: type === 'out' ? reason : type === 'in' ? 'received' : null,
          invoiced_qty: type === 'in' ? iq ?? q : null, unit_cost: type === 'in' ? parseAmount(cost) ?? product.cost : null, expiry: type === 'in' && expiry ? expiry : null,
          supplier: type === 'in' ? supplier.trim() || null : null, receipt_no: no.trim() || null, person: code.trim() ? normCode(code) : null, note: note.trim() || null });
      }, { kind: 'product', product }) }}>
      <Card><Text>{t('on_hand')}: <Text style={{ fontWeight: '800' }}>{qtyText(onHand)}</Text></Text></Card>
      <Field label={t('f_date')} value={date} onChange={setDate} placeholder={t('date_ph')} />
      {type === 'out' ? <Select label={t('f_why')} value={reason} onChange={setReason} options={STOCK_OUT_REASONS.map((r) => ({ value: r, label: t('why_' + r) }))} /> : null}
      <Field label={t(type === 'in' ? 'f_qty_received' : type === 'out' ? 'f_qty' : 'f_qty_counted')} value={qty} onChange={setQty} keyboard="number-pad" />
      {type === 'in' ? (
        <>
          <Field label={t('f_qty_invoiced')} value={inv} onChange={setInv} keyboard="number-pad" hint={t('inv_hint')} />
          {q != null && iq != null && iq > q ? <Card><Text style={{ color: C.red, fontWeight: '700' }}>{t('inv_gap', { n: qtyText(Math.round((iq - q) * 1000) / 1000), amt: l.eur((iq - q) * (parseAmount(cost) ?? product.cost)) })}</Text></Card> : null}
          <Field label={t('f_unit_cost')} value={cost} onChange={setCost} money />
          <Field label={t('f_supplier')} value={supplier} onChange={setSupplier} />
          <Field label={t('f_delivery_no')} value={no} onChange={setNo} />
          <Field label={t('f_expiry')} value={expiry} onChange={setExpiry} placeholder={t('date_ph')} />
        </>
      ) : null}
      {diff != null ? <Card><Text style={{ fontWeight: '700', color: Math.abs(diff) < 0.0005 ? C.ok : C.red }}>{Math.abs(diff) < 0.0005 ? t('count_match') : t('stock_diff', { n: (diff > 0 ? '+' : '') + qtyText(diff), amt: l.eur(Math.abs(diff) * product.cost) })}</Text></Card> : null}
      <Field label={st.tb('f_code_opt')} value={code} onChange={setCode} upper />
      <Field label={t(type === 'out' && reason === 'theft' ? 'f_reason' : 'f_note')} value={note} onChange={setNote} />
      <Err text={error} />
    </Sheet>
  );
}

/** Scan a product barcode with the camera (or type it). Unknown codes open a new product with the code filled in. */
export function BarcodeSheet() {
  const st = useStore();
  const { t } = st;
  const [perm, requestPerm] = useCameraPermissions();
  const [typed, setTyped] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const done = useRef(false);
  const handle = (code: string) => {
    if (done.current || !code.trim()) return;
    done.current = true;
    const p = findByCode(st.products, code);
    st.setSheet(p ? { kind: 'product', product: p } : { kind: 'product', barcode: code.trim() });
  };
  const camera = Platform.OS !== 'web';
  return (
    <Sheet title={t('t_barcode')} onClose={() => st.setSheet(null)}>
      {camera ? (
        perm?.granted ? (
          <View style={{ height: 320, borderRadius: 16, overflow: 'hidden', marginBottom: 14, backgroundColor: '#000' }}>
            <CameraView style={{ flex: 1 }} facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr', 'itf14'] }}
              onBarcodeScanned={(r) => handle(r.data)} />
            <View pointerEvents="none" style={{ position: 'absolute', left: '12%', right: '12%', top: '40%', height: 2, backgroundColor: C.coin }} />
          </View>
        ) : (
          <Card>
            <Text style={{ marginBottom: 8 }}>{t('cam_need')}</Text>
            <Btn kind="primary" title={t('cam_allow')} onPress={async () => { const r = await requestPerm(); if (!r.granted) setMsg(t('cam_denied')); }} />
          </Card>
        )
      ) : <Text style={[s.mut, { marginBottom: 10 }]}>{t('barcode_web')}</Text>}
      <Field label={t('f_barcode_typed')} value={typed} onChange={setTyped} keyboard="number-pad" />
      <Btn title={t('a_find')} onPress={() => handle(typed)} disabled={!typed.trim()} />
      {msg ? <Text style={{ color: C.red, marginTop: 10 }}>{msg}</Text> : null}
      <Pressable onPress={() => st.setSheet({ kind: 'product' })} style={{ marginTop: 18 }}><Text style={{ color: C.red, fontWeight: '700', textAlign: 'center' }}>{t('a_product')}</Text></Pressable>
    </Sheet>
  );
}

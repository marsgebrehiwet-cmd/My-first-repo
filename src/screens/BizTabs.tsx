import React, { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { moreFor, TabKey } from '../business';
import { days, today } from '../i18n';
import { cashiers, dayReport, drivers, live, modsOf, openBills, openCod, openShifts, shiftOuts } from '../ledger';
import { useStore } from '../store';
import { stockMonth, stockRows } from '../stock';
import { Btn, C, Card, CashBox, Tag, s } from '../ui';
import { MonthPick } from './Overview';

const sign = (v: number) => (v > 0.004 ? '+' : v < -0.004 ? '−' : '');

function Screen({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  const st = useStore();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  return (
    <ScrollView style={{ backgroundColor: '#fff' }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await st.refresh(); setRefreshing(false); }} />}>
      <View style={[s.row, { justifyContent: 'space-between', marginBottom: 12 }]}><Text style={[s.h1, { flex: 1 }]} numberOfLines={1}>{title}</Text>{right}</View>
      {children}
    </ScrollView>
  );
}

function Line({ k, v, color, bold }: { k: string; v: string; color?: string; bold?: boolean }) {
  return <View style={[s.row, { justifyContent: 'space-between' }]}><Text style={s.mut}>{k}</Text><Text style={{ fontVariant: ['tabular-nums'], color: color ?? C.ink, fontWeight: bold ? '800' : '500' }}>{v}</Text></View>;
}

// ------------------------------------------------------------------ Tills (shops, supermarkets)
export function TillsTab() {
  const st = useStore();
  const { t, l } = st;
  const open = openShifts(st.tx);
  const now = today();
  const r = dayReport(st.tx, now);
  const rows = cashiers(st.tx, st.month, st.current?.short_tolerance ?? 0);
  const tol = Math.max(st.current?.short_tolerance ?? 0, 0.004);
  return (
    <Screen title={t('tab_tills')} right={st.canWrite ? <Btn small kind="primary" title={t('a_open_till')} onPress={() => st.setSheet({ kind: 'shiftOpen' })} /> : undefined}>
      {st.canWrite ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 }}>
          {(['sale', 'refund', 'expense', 'deposit'] as const).map((k) => <Btn key={k} title={t('a_' + k)} style={{ flexBasis: '48%', flexGrow: 1 }} onPress={() => st.setSheet({ kind: 'money', type: k })} />)}
        </View>
      ) : null}
      <Card title={t('h_open_shifts')}>
        {open.length === 0 ? <Text style={s.mut}>{t('no_open_shifts')}</Text> : open.map((x) => (
          <View key={x.id} style={[s.row, { paddingVertical: 6 }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: C.ink }}>{x.activity} · {x.person}</Text>
              <Text style={s.mut}>{t('shift_line', { amt: l.eur(x.given ?? 0), d: l.day(x.date) })}{shiftOuts(st.tx, x.id) ? ' · ' + t('shift_outs', { amt: l.eur(shiftOuts(st.tx, x.id)) }) : ''}</Text>
            </View>
            {st.canWrite ? <Btn small kind="primary" title={t('a_close')} onPress={() => st.setSheet({ kind: 'shiftClose', tx: x })} /> : null}
          </View>
        ))}
      </Card>
      <Card title={t('h_today')}>
        <Line k={t('z_cash')} v={l.eur(r.cashSales + r.otherSales)} />
        <Line k={t('z_card')} v={l.eur(r.card)} />
        <Line k={t('z_refunds')} v={l.eur(r.refunds)} color={r.refunds ? C.red : undefined} />
        <Line k={t('z_overshort')} v={sign(r.overShort) + l.eur(Math.abs(r.overShort))} color={Math.abs(r.overShort) < 0.005 ? C.ok : C.red} bold />
        <Btn small title={t('a_day_report')} onPress={() => st.setSheet({ kind: 'day', date: now })} />
      </Card>
      <MonthPick />
      <Card title={t('h_cashiers', { m: l.month(st.month) })}>
        {rows.length === 0 ? <Text style={s.mut}>{t('no_shifts')}</Text> : rows.map((c) => (
          <View key={c.code} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.line, gap: 2 }}>
            <View style={[s.row, { flexWrap: 'wrap' }]}>
              <Text style={{ fontSize: 16, fontWeight: '800', flex: 1 }}>{c.code}</Text>
              {c.shorts >= 2 ? <Tag text={t('tag_repeat_short', { n: c.shorts })} color={C.red} /> : null}
              {c.refundCount >= 3 && c.sales > 0 && c.refunds / c.sales > 0.05 ? <Tag text={t('tag_refunds')} color={C.amber} /> : null}
            </View>
            <Line k={t('th_shifts')} v={String(c.shifts)} />
            <Line k={t('th_sales')} v={`${l.eur(c.sales)} + ${l.eur(c.card)}`} />
            <Line k={t('th_refunds')} v={`${c.refundCount} · ${l.eur(c.refunds)}`} />
            <Line k={t('z_overshort')} v={sign(c.overShort) + l.eur(Math.abs(c.overShort))} color={c.overShort < -tol ? C.red : undefined} bold />
          </View>
        ))}
      </Card>
      <Text style={s.mut}>{t('tills_note')}</Text>
    </Screen>
  );
}

// ------------------------------------------------------------------ Stock
export function StockTab() {
  const st = useStore();
  const { t, l } = st;
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'low' | 'exp'>('all');
  const now = today();
  const rows = stockRows(st.products, st.moves);
  const sm = stockMonth(st.products, st.moves, st.month);
  const value = rows.reduce((a, r) => a + r.value, 0);
  const shown = rows.filter((r) => (!q || [r.p.name, r.p.sku, r.p.barcode].join(' ').toLowerCase().includes(q.toLowerCase()))
    && (filter === 'all' || (filter === 'low' ? r.low : !!r.expiry && days(now, r.expiry) <= 7)));
  return (
    <Screen title={t('tab_stock')} right={st.canWrite ? <Btn small kind="primary" title={t('a_product')} onPress={() => st.setSheet({ kind: 'product' })} /> : undefined}>
      <Btn title={'▦  ' + t('a_barcode')} kind="coin" onPress={() => st.setSheet({ kind: 'barcode' })} style={{ marginBottom: 12 }} />
      <Card>
        <Line k={t('stock_value')} v={l.eur(value)} bold />
        <Line k={t('stock_products')} v={String(rows.length)} />
        <Line k={t('stock_low')} v={String(rows.filter((r) => r.low).length)} color={rows.some((r) => r.low) ? C.amber : undefined} />
      </Card>
      <MonthPick />
      <Card title={t('h_stock_month', { m: l.month(st.month) })}>
        <Line k={t('sm_received')} v={l.eur(sm.received)} />
        <Line k={t('sm_sold')} v={l.eur(sm.sold)} />
        <Line k={t('sm_lost')} v={l.eur(sm.lost)} color={sm.lost ? C.red : undefined} />
        {Object.entries(sm.byReason).map(([k, v]) => <Line key={k} k={'  · ' + t('why_' + k)} v={l.eur(v)} />)}
        <Line k={t('sm_shrink')} v={`${String(sm.shrinkPct).replace('.', st.lang === 'en' ? '.' : ',')} %`} color={sm.shrinkPct >= 2 ? C.red : C.ok} bold />
      </Card>
      <TextInput value={q} onChangeText={setQ} placeholder={t('stock_search')} style={[s.input, { marginBottom: 10 }]} accessibilityLabel={t('stock_search')} />
      <View style={[s.row, { marginBottom: 10, gap: 6 }]}>
        {(['all', 'low', 'exp'] as const).map((f) => <Btn key={f} small kind={filter === f ? 'primary' : 'secondary'} title={t('sf_' + f)} onPress={() => setFilter(f)} />)}
      </View>
      {rows.length === 0 ? (
        <Card><View style={[s.row, { alignItems: 'flex-start' }]}><CashBox size={44} face /><Text style={{ flex: 1 }}>{t('stock_empty')}</Text></View></Card>
      ) : null}
      {shown.map((r) => (
        <Pressable key={r.p.id} accessibilityRole="button" onPress={() => st.setSheet({ kind: 'product', product: r.p })} style={{ flexDirection: 'row', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line, gap: 10, alignItems: 'center' }}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ fontWeight: '700', color: C.ink }}>{r.p.name}</Text>
            <View style={[s.row, { gap: 6, flexWrap: 'wrap' }]}>
              {r.low ? <Tag text={t('tag_low')} color={C.amber} /> : null}
              {r.expiry && r.expiry < now ? <Tag text={t('tag_expired')} color={C.red} /> : r.expiry && days(now, r.expiry) <= 7 ? <Tag text={t('tag_expires', { d: l.day(r.expiry) })} color={C.amber} /> : null}
              {r.p.barcode ? <Text style={[s.hint]}>{r.p.barcode}</Text> : null}
            </View>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: r.qty < 0 ? C.red : C.ink, fontVariant: ['tabular-nums'] }}>{r.qty} {r.p.unit && r.p.unit !== 'pc' ? r.p.unit : ''}</Text>
            <Text style={s.hint}>{l.eur(r.value)}</Text>
          </View>
        </Pressable>
      ))}
      <Text style={[s.mut, { marginTop: 12 }]}>{t('stock_note')}</Text>
    </Screen>
  );
}

// ------------------------------------------------------------------ Deliveries (cash on delivery)
export function DeliveriesTab() {
  const st = useStore();
  const { t, l } = st;
  const open = openCod(st.tx);
  const rows = drivers(st.tx, st.month);
  const total = open.reduce((a, x) => a + (x.amount ?? 0), 0);
  return (
    <Screen title={t('tab_deliveries')} right={st.canWrite ? <Btn small kind="primary" title={t('a_cod')} onPress={() => st.setSheet({ kind: 'cod' })} /> : undefined}>
      <Card><Line k={t('cod_out')} v={l.eur(total)} bold color={total ? C.amber : undefined} /><Line k={t('cod_count')} v={String(open.length)} /></Card>
      <Card title={t('h_open_cod')}>
        {open.length === 0 ? <Text style={s.mut}>{t('no_open_cod')}</Text> : open.map((x) => (
          <View key={x.id} style={[s.row, { paddingVertical: 6 }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: C.ink }}>{x.person} · {x.activity}</Text>
              <Text style={s.mut}>{t('cod_line', { amt: l.eur(x.amount ?? 0), d: l.day(x.date), n: days(x.date, today()) })}</Text>
            </View>
            {st.canWrite ? <Btn small kind="primary" title={t('a_handin')} onPress={() => st.setSheet({ kind: 'codSettle', tx: x })} /> : null}
          </View>
        ))}
      </Card>
      <MonthPick />
      <Card title={t('h_drivers', { m: l.month(st.month) })}>
        {rows.length === 0 ? <Text style={s.mut}>{t('no_team')}</Text> : rows.map((d) => (
          <View key={d.code} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.line, gap: 2 }}>
            <Text style={{ fontSize: 16, fontWeight: '800' }}>{d.code}</Text>
            <Line k={t('th_cod_open')} v={`${d.open} · ${l.eur(d.openAmount)}`} color={d.open ? C.amber : undefined} />
            <Line k={t('th_cod_in')} v={l.eur(d.collected)} />
            <Line k={t('th_cod_short')} v={l.eur(d.short)} color={d.short ? C.red : undefined} bold />
          </View>
        ))}
      </Card>
      <Text style={s.mut}>{t('cod_note')}</Text>
    </Screen>
  );
}

// ------------------------------------------------------------------ Supplier invoices
export function BillsTab() {
  const st = useStore();
  const { t, l } = st;
  const now = today();
  const open = openBills(st.tx);
  const paid = live(st.tx).filter((x) => x.type === 'bill' && x.status === 'settled').sort((a, b) => ((a.settle_date ?? '') < (b.settle_date ?? '') ? 1 : -1)).slice(0, 15);
  const due = open.reduce((a, x) => a + (x.amount ?? 0), 0);
  const late = open.filter((x) => x.due_date && x.due_date < now);
  return (
    <Screen title={t('tab_bills')} right={st.canWrite ? <Btn small kind="primary" title={t('a_bill')} onPress={() => st.setSheet({ kind: 'bill' })} /> : undefined}>
      <Card>
        <Line k={t('bills_due')} v={l.eur(due)} bold />
        <Line k={t('bills_late')} v={`${late.length} · ${l.eur(late.reduce((a, x) => a + (x.amount ?? 0), 0))}`} color={late.length ? C.red : undefined} />
      </Card>
      <Card title={t('h_bills_open')}>
        {open.length === 0 ? <Text style={s.mut}>{t('no_bills')}</Text> : open.map((x) => {
          const left = x.due_date ? days(now, x.due_date) : null;
          return (
            <Pressable key={x.id} onPress={() => st.setSheet({ kind: 'entry', tx: x })} style={[s.row, { paddingVertical: 6 }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontWeight: '700', color: C.ink }}>{x.activity} · {l.eur(x.amount ?? 0)}</Text>
                <Text style={s.mut}>{[x.receipt_no, x.due_date ? t('due_on', { d: l.day(x.due_date) }) : null].filter(Boolean).join(' · ')}</Text>
                {left != null && left < 0 ? <Tag text={t('tag_late', { n: -left })} color={C.red} /> : left != null && left <= 3 ? <Tag text={t('tag_due_soon')} color={C.amber} /> : null}
              </View>
              {st.canWrite ? <Btn small kind="primary" title={t('a_pay')} onPress={() => st.setSheet({ kind: 'billPay', tx: x })} /> : null}
            </Pressable>
          );
        })}
      </Card>
      <Card title={t('h_bills_paid')}>
        {paid.length === 0 ? <Text style={s.mut}>—</Text> : paid.map((x) => (
          <Pressable key={x.id} onPress={() => st.setSheet({ kind: 'entry', tx: x })} style={[s.row, { justifyContent: 'space-between', paddingVertical: 4 }]}>
            <Text style={{ flex: 1 }} numberOfLines={1}>{l.day(x.settle_date)} · {x.activity}</Text>
            <Tag text={t(x.method === 'cash' ? 'm_cash' : 'm_bank')} color={x.method === 'cash' ? C.red : C.ok} />
            <Text style={{ width: 90, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{l.eur(x.amount ?? 0)}</Text>
          </Pressable>
        ))}
      </Card>
      <Text style={s.mut}>{t('bills_note')}</Text>
    </Screen>
  );
}

// ------------------------------------------------------------------ More
const ICON: Partial<Record<TabKey, string>> = { tills: '⊟', deliveries: '⇄', stock: '▦', bills: '✉', receipts: '▤', team: '◍', clara: '✦' };
export function MoreTab() {
  const st = useStore();
  const { t } = st;
  const items = moreFor(modsOf(st.current!));
  return (
    <Screen title={t('tab_more')}>
      {items.map((k) => (
        <Pressable key={k} accessibilityRole="button" onPress={() => st.setTab(k)} style={[s.row, { paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: C.line }]}>
          <Text style={{ fontSize: 22, width: 34, textAlign: 'center', color: C.red }}>{ICON[k]}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 17, fontWeight: '700', color: C.ink }}>{k === 'clara' ? 'Clara' : t('tab_' + (k === 'overview' ? 'home' : k))}</Text>
            <Text style={s.mut}>{t('more_' + k)}</Text>
          </View>
          <Text style={{ color: C.mut, fontSize: 20 }}>›</Text>
        </Pressable>
      ))}
      <Pressable accessibilityRole="button" onPress={() => st.setSheet({ kind: 'settings' })} style={[s.row, { paddingVertical: 16 }]}>
        <Text style={{ fontSize: 22, width: 34, textAlign: 'center', color: C.red }}>⚙︎</Text>
        <View style={{ flex: 1 }}><Text style={{ fontSize: 17, fontWeight: '700', color: C.ink }}>{t('t_settings')}</Text><Text style={s.mut}>{t('more_settings')}</Text></View>
        <Text style={{ color: C.mut, fontSize: 20 }}>›</Text>
      </Pressable>
    </Screen>
  );
}

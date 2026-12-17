import React, { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { days, recentMonths, today } from '../i18n';
import { alerts, balance, has, lastCount, live, monthStats, openAdvances, openBills, openCod, openShifts, outWithEducators, typeOf } from '../ledger';
import { Sheet as SheetT, useStore } from '../store';
import { stockAlerts } from '../stock';
import { Btn, C, Card, CashBox, Logo, Select, s } from '../ui';
import { useScan } from './Main';

export function MonthPick() {
  const st = useStore();
  return <Select label={st.t('month')} value={st.month} onChange={st.setMonth} options={recentMonths().map((m) => ({ value: m, label: st.l.month(m) }))} />;
}

export function Bars({ values, label }: { values: Record<string, number>; label: (k: string) => string }) {
  const { l, t } = useStore();
  const rows = Object.entries(values).sort((a, b) => b[1] - a[1]);
  const top = Math.max(1, rows[0]?.[1] ?? 1);
  if (!rows.length) return <Text style={s.mut}>{t('no_spend')}</Text>;
  return (
    <>
      {rows.map(([k, v]) => (
        <View key={k} style={[s.row, { paddingVertical: 4 }]}>
          <Text style={{ width: 110, color: C.ink, fontSize: 14 }} numberOfLines={2}>{label(k)}</Text>
          <View style={{ flex: 1, height: 12, backgroundColor: C.line, borderRadius: 6, overflow: 'hidden' }}>
            <View style={{ width: `${(v / top) * 100}%`, height: '100%', backgroundColor: C.red, borderRadius: 6 }} />
          </View>
          <Text style={{ width: 86, textAlign: 'right', fontSize: 14, fontVariant: ['tabular-nums'], color: C.ink }}>{l.eur(v)}</Text>
        </View>
      ))}
    </>
  );
}

function Kpi({ label, value, progress }: { label: string; value: string; progress?: number }) {
  return (
    <View style={{ flexBasis: '48%', flexGrow: 1, backgroundColor: '#ffffff1a', borderColor: '#ffffff33', borderWidth: 1, borderRadius: 12, padding: 12 }}>
      <Text style={{ color: '#ffffffeb', fontSize: 12, minHeight: 30 }} numberOfLines={2}>{label}</Text>
      <Text style={{ color: '#fff', fontSize: 22, fontWeight: '900' }} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {progress != null ? <View style={{ height: 5, backgroundColor: '#ffffff40', borderRadius: 3, marginTop: 6 }}><View style={{ width: `${Math.min(100, progress * 100)}%`, height: 5, backgroundColor: '#fff', borderRadius: 3 }} /></View> : null}
    </View>
  );
}

export function Overview() {
  const st = useStore();
  const { t, l } = st;
  const insets = useSafeAreaInsets();
  const scan = useScan();
  const [refreshing, setRefreshing] = useState(false);
  const s0 = st.current!;
  const ms = monthStats(st.tx, st.month);
  const A = [...alerts(st.tx, st.receipts, s0, st.month, today(), l), ...(has(s0, 'stock') ? stockAlerts(st.products, st.moves, st.month, today(), l) : [])]
    .sort((a, b) => Number(a.level !== 'red') - Number(b.level !== 'red'));
  const lc = lastCount(st.tx);
  const open = openAdvances(st.tx);
  const biz = typeOf(s0) !== 'childcare';
  const shifts = openShifts(st.tx), cod = openCod(st.tx), bills = openBills(st.tx).slice(0, 5);
  const actions: [string, SheetT][] = biz ? [
    ['a_sale', { kind: 'money', type: 'sale' }], ['a_expense', { kind: 'money', type: 'expense' }],
    ...(has(s0, 'tills') ? [['a_open_till', { kind: 'shiftOpen' }] as [string, SheetT]] : []),
    ...(has(s0, 'cod') ? [['a_cod', { kind: 'cod' }] as [string, SheetT]] : []),
    ...(has(s0, 'advances') ? [['a_advance', { kind: 'advance' }] as [string, SheetT]] : []),
    ...(has(s0, 'bills') ? [['a_bill', { kind: 'bill' }] as [string, SheetT]] : []),
    ['a_deposit', { kind: 'money', type: 'deposit' }], ['a_count', { kind: 'count' }], ['a_topup', { kind: 'topup' }], ['a_withdrawal', { kind: 'money', type: 'withdrawal' }],
  ] : [['a_advance', { kind: 'advance' }], ['a_reimb', { kind: 'reimburse' }], ['a_topup', { kind: 'topup' }], ['a_count', { kind: 'count' }]];
  const outStaff = outWithEducators(st.tx) + cod.reduce((a, x) => a + (x.amount ?? 0), 0);
  const countText = !lc ? t('count_none') : Math.abs(lc.diff ?? 0) < 0.005 ? t('count_ok') : ((lc.diff ?? 0) < 0 ? '−' : '+') + l.eur(Math.abs(lc.diff ?? 0));

  return (
    <ScrollView style={{ backgroundColor: '#fff' }} contentContainerStyle={{ paddingBottom: 30 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await st.refresh(); setRefreshing(false); }} />}>
      <View style={{ backgroundColor: C.red, paddingTop: insets.top + 14, padding: 18, gap: 14 }}>
        <View style={s.row}>
          <Logo />
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#ffffffe6', fontSize: 12, fontWeight: '700' }} numberOfLines={1}>Caisse Claire · {t('bt_' + typeOf(s0))}</Text>
            <Text style={{ color: '#fff', fontSize: 24, fontWeight: '900' }} numberOfLines={1}>{s0.name}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('a_settings')} onPress={() => st.setSheet({ kind: 'settings' })} style={{ padding: 8 }}>
            <Text style={{ color: '#fff', fontSize: 24 }}>⚙︎</Text>
          </Pressable>
        </View>
        {st.demo ? <Text style={{ color: '#fff', backgroundColor: '#00000030', padding: 8, borderRadius: 8, fontSize: 13 }}>{t('demo_banner')}</Text> : null}
        <View>
          <Text style={{ color: '#ffffffeb', fontSize: 14 }}>{t('bal_label')}</Text>
          <Text style={{ color: '#fff', fontSize: 52, fontWeight: '900', letterSpacing: -1 }} numberOfLines={1} adjustsFontSizeToFit>{l.eur(balance(st.tx))}</Text>
          <Text style={{ color: '#ffffffeb', fontSize: 12 }}>{t('bal_sub', { n: live(st.tx).length })}</Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {biz ? <Kpi label={t('k_income', { m: l.month(st.month) })} value={l.eur(ms.income)} /> : <Kpi label={st.tb('k_out')} value={l.eur(outWithEducators(st.tx))} />}
          <Kpi label={t('k_spent', { m: l.month(st.month) })} value={l.eur(ms.spent)} progress={s0.budget > 0 ? ms.spent / s0.budget : undefined} />
          <Kpi label={st.tb('k_gap')} value={l.eur(ms.gap)} />
          {biz ? <Kpi label={st.tb('k_out')} value={l.eur(outStaff)} /> : <Kpi label={t('k_count')} value={countText} />}
        </View>
        {st.canWrite ? (
          <View style={{ gap: 8 }}>
            <Btn title={'📷  ' + t('a_scan')} kind="coin" onPress={() => scan()} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {actions.map(([k, sh]) => (
                <Btn key={k} title={t(k)} kind="white" style={{ flexBasis: '48%', flexGrow: 1 }} onPress={() => st.setSheet(sh)} />
              ))}
            </View>
          </View>
        ) : null}
      </View>

      <View style={{ padding: 16 }}>
        {st.offline ? <Text style={{ backgroundColor: C.chip, padding: 10, borderRadius: 10, marginBottom: 14 }}>{t('offline')}</Text> : null}
        <MonthPick />
        {live(st.tx).length === 0 && st.canWrite ? (
          <Card>
            <View style={[s.row, { alignItems: 'flex-start' }]}>
              <CashBox size={52} face />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ fontWeight: '800', fontSize: 16 }}>{t('ob_t')}</Text>
                <Text>{st.tb('ob_s')}</Text>
                {[1, 2, 3].map((i) => <Text key={i}>{i}. {st.tb('ob_' + i)}</Text>)}
              </View>
            </View>
          </Card>
        ) : null}
        <Card title={t('h_attention')}>
          {A.length === 0 ? <Text>● {t('all_good')}</Text> : A.map((a, i) => (
            <View key={i} style={[s.row, { alignItems: 'flex-start', paddingVertical: 6, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }]}>
              <View style={{ width: 10, height: 10, borderRadius: 5, marginTop: 5, backgroundColor: a.level === 'red' ? C.red : C.amber }} />
              <Text style={{ flex: 1, color: C.ink }}>{a.text}</Text>
              {a.tx ? <Btn small title={t('view')} onPress={() => st.setSheet({ kind: 'entry', tx: a.tx! })} />
                : a.goReceipts ? <Btn small title={t('open')} onPress={() => st.setTab('receipts')} />
                : a.goCount && st.canWrite ? <Btn small title={t('open')} onPress={() => st.setSheet({ kind: 'count' })} />
                : a.goDeposit && st.canWrite ? <Btn small title={t('a_deposit')} onPress={() => st.setSheet({ kind: 'money', type: 'deposit' })} />
                : a.goTab ? <Btn small title={t('open')} onPress={() => st.setTab(a.goTab!)} /> : null}
            </View>
          ))}
        </Card>
        {biz ? (
          <Card title={t('h_flow', { m: l.month(st.month) })}>
            <FlowRow k={t('fl_in')} v={ms.income} color={C.ok} />
            {ms.card ? <FlowRow k={t('fl_card')} v={ms.card} muted /> : null}
            <FlowRow k={t('fl_spent')} v={-ms.spent} color={C.red} />
            {ms.refunds ? <FlowRow k={t('fl_refunds')} v={-ms.refunds} color={C.red} /> : null}
            {Math.abs(ms.overShort) > 0.004 ? <FlowRow k={t('z_overshort')} v={ms.overShort} color={ms.overShort < 0 ? C.red : C.ok} /> : null}
            <FlowRow k={t('fl_net')} v={ms.income - ms.spent - ms.refunds + ms.overShort} bold />
            {ms.deposits ? <FlowRow k={t('fl_deposits')} v={ms.deposits} muted /> : null}
          </Card>
        ) : null}
        {shifts.length ? (
          <Card title={t('h_open_shifts')}>
            {shifts.map((x) => (
              <View key={x.id} style={[s.row, { paddingVertical: 6 }]}>
                <View style={{ flex: 1 }}><Text style={{ fontWeight: '700', color: C.ink }}>{x.activity} · {x.person}</Text><Text style={s.mut}>{t('shift_line', { amt: l.eur(x.given ?? 0), d: l.day(x.date) })}</Text></View>
                {st.canWrite ? <Btn small kind="primary" title={t('a_close')} onPress={() => st.setSheet({ kind: 'shiftClose', tx: x })} /> : null}
              </View>
            ))}
          </Card>
        ) : null}
        {cod.length ? (
          <Card title={t('h_open_cod')}>
            {cod.slice(0, 6).map((x) => (
              <View key={x.id} style={[s.row, { paddingVertical: 6 }]}>
                <View style={{ flex: 1 }}><Text style={{ fontWeight: '700', color: C.ink }}>{x.person} · {x.activity}</Text><Text style={s.mut}>{t('cod_line', { amt: l.eur(x.amount ?? 0), d: l.day(x.date), n: days(x.date, today()) })}</Text></View>
                {st.canWrite ? <Btn small kind="primary" title={t('a_handin')} onPress={() => st.setSheet({ kind: 'codSettle', tx: x })} /> : null}
              </View>
            ))}
          </Card>
        ) : null}
        {bills.length ? (
          <Card title={t('h_bills_open')}>
            {bills.map((x) => (
              <View key={x.id} style={[s.row, { paddingVertical: 6 }]}>
                <View style={{ flex: 1 }}><Text style={{ fontWeight: '700', color: C.ink }}>{x.activity} · {l.eur(x.amount ?? 0)}</Text><Text style={{ color: x.due_date && x.due_date < today() ? C.red : C.mut }}>{x.due_date ? t('due_on', { d: l.day(x.due_date) }) : ''}</Text></View>
                {st.canWrite ? <Btn small title={t('a_pay')} onPress={() => st.setSheet({ kind: 'billPay', tx: x })} /> : null}
              </View>
            ))}
          </Card>
        ) : null}
        {!biz || has(s0, 'advances') || open.length ? (
        <Card title={st.tb('h_open')}>
          {open.length === 0 ? <Text style={s.mut}>{t('no_open')}</Text> : open.map((x) => (
            <View key={x.id} style={[s.row, { paddingVertical: 6 }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: C.ink }}>{x.person}{x.activity || x.note ? ' · ' + (x.activity || x.note) : ''}</Text>
                <Text style={s.mut}>{t('open_line', { amt: l.eur(x.given ?? 0), d: l.day(x.date), n: days(x.date, today()) })}</Text>
              </View>
              {st.canWrite ? <Btn small kind="primary" title={t('settle')} onPress={() => st.setSheet({ kind: 'settle', tx: x })} /> : null}
            </View>
          ))}
        </Card>
        ) : null}
        <Card title={t('h_cat', { m: l.month(st.month) })}><Bars values={ms.byCategory} label={(k) => l.category(k)} /></Card>
        {Object.keys(ms.byCode).length ? <Card title={st.tb('h_bycode', { m: l.month(st.month) })}><Bars values={ms.byCode} label={(k) => k} /></Card> : null}
        <Text style={s.mut}>{t('footer')}</Text>
      </View>
    </ScrollView>
  );
}

function FlowRow({ k, v, color, bold, muted }: { k: string; v: number; color?: string; bold?: boolean; muted?: boolean }) {
  const { l } = useStore();
  return (
    <View style={[s.row, { justifyContent: 'space-between' }, bold && { borderTopWidth: 1, borderTopColor: C.line, paddingTop: 6 }]}>
      <Text style={[muted ? s.mut : { color: C.ink }, bold && { fontWeight: '800' }]}>{k}</Text>
      <Text style={{ fontVariant: ['tabular-nums'], color: muted ? C.mut : color ?? (v < 0 ? C.red : C.ink), fontWeight: bold ? '800' : '600' }}>{v > 0.004 && !muted ? '+' : ''}{l.eur(v)}</Text>
    </View>
  );
}

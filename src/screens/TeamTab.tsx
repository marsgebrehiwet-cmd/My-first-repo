import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cashiers, drivers, has, team } from '../ledger';
import { useStore } from '../store';
import { C, Card, Tag, s } from '../ui';
import { MonthPick } from './Overview';

export function TeamTab() {
  const st = useStore();
  const { t, l } = st;
  const insets = useSafeAreaInsets();
  const rows = team(st.tx, st.month);
  const line = (k: string, v: number, red = false) => (
    <View key={k} style={[s.row, { justifyContent: 'space-between' }]}>
      <Text style={s.mut}>{t(k)}</Text>
      <Text style={{ fontVariant: ['tabular-nums'], color: red ? C.red : C.ink }}>{l.eur(v)}</Text>
    </View>
  );
  return (
    <ScrollView style={{ backgroundColor: '#fff' }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12 }}>
      <Text style={[s.h1, { marginBottom: 10 }]}>{t('h_team', { m: l.month(st.month) })}</Text>
      <MonthPick />
      {rows.length === 0 ? <Text style={[s.mut, { marginBottom: 16 }]}>{t('no_team')}</Text> : null}
      {rows.map((r) => (
        <Card key={r.code}>
          <View style={[s.row, { flexWrap: 'wrap' }]}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink, flex: 1 }}>{r.code}</Text>
            {r.open ? <Tag text={`${t('th_openc')}: ${r.open}`} color={C.amber} /> : null}
            {r.missing ? <Tag text={`${t('th_miss')}: ${r.missing}`} color={C.red} /> : null}
          </View>
          {line('th_adv', r.advanced)}{line('th_spent', r.spent)}{line('th_change', r.changeReturned)}{line('th_paid', r.paidBack)}{line('th_gapc', r.gap, r.gap > 0.004)}
        </Card>
      ))}
      {has(st.current!, 'tills') ? cashiers(st.tx, st.month, st.current?.short_tolerance ?? 0).map((c) => (
        <Card key={'c' + c.code} title={c.code === cashiers(st.tx, st.month)[0]?.code ? t('h_cashiers', { m: l.month(st.month) }) : undefined}>
          <View style={[s.row, { flexWrap: 'wrap' }]}><Text style={{ fontSize: 18, fontWeight: '800', color: C.ink, flex: 1 }}>{c.code}</Text>{c.shorts >= 2 ? <Tag text={t('tag_repeat_short', { n: c.shorts })} color={C.red} /> : null}</View>
          {line('th_sales', c.sales)}{line('th_refunds', c.refunds)}{line('z_overshort', c.overShort, c.overShort < -0.004)}
        </Card>
      )) : null}
      {has(st.current!, 'cod') ? drivers(st.tx, st.month).map((d, i) => (
        <Card key={'d' + d.code} title={i === 0 ? t('h_drivers', { m: l.month(st.month) }) : undefined}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink }}>{d.code}</Text>
          {line('th_cod_open', d.openAmount, d.open > 0)}{line('th_cod_in', d.collected)}{line('th_cod_short', d.short, d.short > 0)}
        </Card>
      )) : null}
      <Text style={[s.mut, { marginBottom: 8 }]}>{st.tb('team_note')}</Text>
      <Text style={s.mut}>{st.tb('privacy_note')}</Text>
    </ScrollView>
  );
}

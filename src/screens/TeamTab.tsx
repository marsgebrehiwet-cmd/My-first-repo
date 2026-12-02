import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { team } from '../ledger';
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
      <Text style={[s.mut, { marginBottom: 8 }]}>{t('team_note')}</Text>
      <Text style={s.mut}>{t('privacy_note')}</Text>
    </ScrollView>
  );
}

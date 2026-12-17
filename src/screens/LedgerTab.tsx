import React, { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ev, codes, events, hasRec, movement } from '../ledger';
import { shareCsv } from '../media';
import { useStore } from '../store';
import { Btn, C, Select, Tag, s } from '../ui';
import { MonthPick } from './Overview';

function Checks({ e }: { e: Ev }) {
  const { t, l } = useStore();
  const x = e.t;
  if (e.k === 'adv') return <Tag text={t(x.status === 'settled' ? 'tag_settled' : 'tag_open')} color={x.status === 'settled' ? C.ok : C.amber} />;
  if (e.k === 'shift') { const d = x.diff ?? 0; return <View style={[s.row, { gap: 6, flexWrap: 'wrap' }]}><Tag text={`${t('z_card')} ${l.eur(x.card ?? 0)}`} />{Math.abs(d) < 0.005 ? <Tag text={t('tag_matched')} color={C.ok} /> : <Tag text={t(d < 0 ? 'tag_short' : 'tag_over', { amt: l.eur(Math.abs(d)) })} color={C.red} />}</View>; }
  if (e.k === 'cod') { const d = x.diff ?? 0; return Math.abs(d) < 0.005 ? <Tag text={t('tag_matched')} color={C.ok} /> : <Tag text={t('tag_short', { amt: l.eur(Math.abs(d)) })} color={C.red} />; }
  if (e.k === 'exp' || e.k === 'bill') return <Tag text={t(hasRec(x) ? 'tag_receipt' : 'tag_norec')} color={hasRec(x) ? C.ok : C.red} />;
  if (e.k === 'reimb') return <Tag text={t(hasRec(x) ? 'tag_receipt' : 'tag_norec')} color={hasRec(x) ? C.ok : C.red} />;
  if (e.k === 'count') {
    const d = x.diff ?? 0;
    return Math.abs(d) < 0.005 ? <Tag text={t('tag_matched')} color={C.ok} /> : <Tag text={t(d < 0 ? 'tag_short' : 'tag_over', { amt: l.eur(Math.abs(d)) })} color={C.red} />;
  }
  if (e.k === 'set') {
    return (
      <View style={[s.row, { gap: 6, flexWrap: 'wrap' }]}>
        <Tag text={t(hasRec(x) ? 'tag_receipt' : 'tag_norec')} color={hasRec(x) ? C.ok : C.red} />
        {(x.gap ?? 0) > 0.004 ? <Tag text={t('tag_gap', { amt: l.eur(x.gap ?? 0) })} color={C.red} /> : (x.reimb ?? 0) > 0 ? <Tag text={t('tag_paidback', { amt: l.eur(x.reimb ?? 0) })} /> : null}
      </View>
    );
  }
  return null;
}

const kindsOf = (ty: string) => ({ advance: ['adv', 'set'], reimburse: ['reimb'], sale: ['sale'], shift: ['shift'], cod: ['cod'], expense: ['exp'], refund: ['refund'], bill: ['bill'], deposit: ['dep'], withdrawal: ['wd'] } as Record<string, string[]>)[ty] ?? [];

export function LedgerTab() {
  const st = useStore();
  const { t, l } = st;
  const insets = useSafeAreaInsets();
  const [type, setType] = useState('');
  const [code, setCode] = useState('');
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const rows = events(st.tx).filter((e) => (all || e.d.startsWith(st.month)) && (!type || e.k === type) && (!code || e.t.person === code)
    && (!q || [e.t.activity, e.t.receipt_no, e.t.note, e.t.person].join(' ').toLowerCase().includes(q.toLowerCase())));
  const out = rows.reduce((a, e) => a + e.out, 0), inn = rows.reduce((a, e) => a + e.inn, 0);

  const exportCsv = async () => {
    const qq = (x: unknown) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const n = (v: number) => v.toFixed(2).replace('.', ',');
    const lines = [[t('th_date'), t('th_mv'), t('th_who'), t('th_act'), t('f_cat'), t('th_out'), t('th_in'), t('th_bal'), t('rec_no'), t('th_gapc'), t('d_note')].map(qq).join(';'),
      ...rows.map((e) => [e.d, movement(e, l), e.t.person, e.t.activity, e.t.cat ? l.category(e.t.cat) : '', n(e.out), n(e.inn), n(e.bal), e.t.receipt_no, e.k === 'set' ? n(e.t.gap ?? 0) : '', e.t.note].map(qq).join(';'))];
    const ok = await shareCsv(`caisse-${st.month}.csv`, lines.join('\n'));
    if (!ok) st.setBanner(t('copy_blocked'));
  };

  return (
    <ScrollView style={{ backgroundColor: '#fff' }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await st.refresh(); setRefreshing(false); }} />}>
      <View style={[s.row, { justifyContent: 'space-between', marginBottom: 10 }]}>
        <Text style={s.h1}>{t('h_ledger')}</Text>
        <Btn small title={t('csv')} onPress={exportCsv} />
      </View>
      <MonthPick />
      <Select label={t('th_mv')} value={type} onChange={setType} options={[['', 'f_all_mv'], ['topup', 'f_topup'], ['adv', 'f_adv'], ['set', 'f_set'], ['reimb', 'f_reimb'], ['count', 'f_count'], ['sale', 'mv_sale'], ['shift', 'mv_shift'], ['cod', 'mv_cod'], ['exp', 'mv_exp'], ['refund', 'mv_refund'], ['bill', 'mv_bill'], ['dep', 'mv_dep'], ['wd', 'mv_wd']]
        .filter(([v]) => !v || ['topup', 'count'].includes(v) || st.tx.some((x) => !x.voided && kindsOf(x.type).includes(v))).map(([v, k]) => ({ value: v, label: t(k) }))} />
      <Select label={t('th_who')} value={code} onChange={setCode} options={[{ value: '', label: t('f_everyone') }, ...codes(st.tx).map((c) => ({ value: c, label: c }))]} />
      <TextInput value={q} onChangeText={setQ} placeholder={t('f_search')} style={[s.input, { marginBottom: 10 }]} accessibilityLabel={t('f_search')} />
      <View style={[s.row, { marginBottom: 12 }]}><Switch value={all} onValueChange={setAll} accessibilityLabel={t('f_allmonths')} /><Text>{t('f_allmonths')}</Text></View>
      {rows.length === 0 ? <Text style={s.mut}>{t('no_match')}</Text> : null}
      {rows.slice().reverse().map((e) => (
        <Pressable key={e.key} accessibilityRole="button" onPress={() => st.setSheet({ kind: 'entry', tx: e.t })} style={{ flexDirection: 'row', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line, gap: 10 }}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ fontWeight: '700', color: C.ink }}>{l.day(e.d)} · {movement(e, l)}</Text>
            {[e.t.person, e.t.activity || e.t.note].filter(Boolean).length ? <Text style={s.mut} numberOfLines={1}>{[e.t.person, e.t.activity || e.t.note].filter(Boolean).join(' · ')}</Text> : null}
            <Checks e={e} />
          </View>
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            {e.out > 0 ? <Text style={{ color: C.red, fontVariant: ['tabular-nums'] }}>−{l.eur(e.out)}</Text> : null}
            {e.inn > 0 ? <Text style={{ color: C.ok, fontVariant: ['tabular-nums'] }}>+{l.eur(e.inn)}</Text> : null}
            <Text style={{ fontSize: 12, fontWeight: '700', color: C.mut }}>{l.eur(e.bal)}</Text>
          </View>
        </Pressable>
      ))}
      <Text style={[s.mut, { marginTop: 10 }]}>{t('ledger_sum', { n: rows.length, o: l.eur(out), i: l.eur(inn), net: l.eur(inn - out) })}</Text>
    </ScrollView>
  );
}

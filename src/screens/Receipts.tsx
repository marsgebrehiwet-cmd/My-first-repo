import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { normCode } from '../i18n';
import { Receipt, liveReceipts } from '../ledger';
import { useStore } from '../store';
import { Btn, C, Segmented, Tag, s } from '../ui';
import { useScan } from './Main';

export function ReceiptImage({ receipt, height = 180, fit, localUri }: { receipt: Receipt; height?: number; fit?: boolean; localUri?: string }) {
  const st = useStore();
  const [url, setUrl] = useState<string | null>(localUri ?? null);
  useEffect(() => { let on = true; if (!localUri) st.imageUrl(receipt).then((u) => { if (on) setUrl(u); }); return () => { on = false; }; }, [receipt.storage_path]); // eslint-disable-line react-hooks/exhaustive-deps
  const isImg = receipt.content_type.startsWith('image/');
  return (
    <View style={{ height, backgroundColor: C.line, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {isImg && url ? <Image source={{ uri: url }} style={{ width: '100%', height: '100%' }} resizeMode={fit ? 'contain' : 'cover'} accessibilityLabel={st.t('t_rc')} />
        : isImg && !receipt.storage_path.startsWith('demo/sample') ? <ActivityIndicator /> : <Text style={{ fontSize: 34, color: C.mut }}>{isImg ? '🧾' : 'PDF'}</Text>}
    </View>
  );
}

export function Receipts() {
  const st = useStore();
  const { t, l } = st;
  const insets = useSafeAreaInsets();
  const scan = useScan();
  const [filter, setFilter] = useState<'unlinked' | 'linked' | 'all'>('unlinked');
  const [who, setWho] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const all = liveReceipts(st.receipts);
  const shown = all.filter((r) => filter === 'all' || (filter === 'linked') === !!r.linked_tx);

  return (
    <ScrollView style={{ backgroundColor: '#fff' }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await st.refresh(); setRefreshing(false); }} />}>
      <Text style={s.h1}>{t('h_rc')}</Text>
      <Text style={[s.mut, { marginVertical: 8 }]}>{t('rc_intro')}</Text>
      {st.canWrite ? (
        <View style={{ gap: 10, marginBottom: 14 }}>
          <Pressable accessibilityRole="button" onPress={() => scan(false, normCode(who) || null)} style={{ backgroundColor: C.red, borderRadius: 16, padding: 18, flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: C.coin, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 26 }}>📷</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#fff', fontSize: 20, fontWeight: '900' }}>{t('rc_scan_big')}</Text>
              <Text style={{ color: '#ffffffeb', fontSize: 13 }}>{t('rc_scan_s')}</Text>
            </View>
          </Pressable>
          <Btn title={t('pick_photo')} onPress={() => scan(true, normCode(who) || null)} />
          <View style={s.row}>
            <Text style={s.label}>{t('rc_who')}</Text>
            <TextInput value={who} onChangeText={setWho} placeholder={t('rc_who_ph')} autoCapitalize="characters" maxLength={8} style={[s.input, { flex: 1 }]} accessibilityLabel={t('rc_who')} />
          </View>
        </View>
      ) : <Text style={[s.mut, { marginBottom: 12 }]}>{t('viewonly_up')}</Text>}
      <Segmented value={filter} onChange={setFilter} options={[{ value: 'unlinked', label: t('rc_f_un') }, { value: 'linked', label: t('rc_f_li') }, { value: 'all', label: t('rc_f_all') }]} />
      <Text style={[s.mut, { marginBottom: 10 }]}>{t('rc_count', { n: all.length, u: all.filter((r) => !r.linked_tx).length })}</Text>
      {shown.length === 0 ? <Text style={[s.mut, { textAlign: 'center', padding: 30 }]}>{t(filter === 'unlinked' ? 'rc_empty_un' : 'rc_empty')}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {shown.map((r) => (
          <Pressable key={r.id} accessibilityRole="button" onPress={() => st.setSheet({ kind: 'receipt', receipt: r })}
            style={{ flexBasis: '46%', flexGrow: 1, maxWidth: 260, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: C.line, backgroundColor: C.card }}>
            <ReceiptImage receipt={r} />
            <View style={{ padding: 10, gap: 3 }}>
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Text style={{ fontWeight: '800', color: C.ink }}>{r.total != null ? l.eur(r.total) : t('rc_amount_q')}</Text>
                <Tag text={t(r.linked_tx ? 'rc_linked' : 'rc_tolink')} color={r.linked_tx ? C.ok : C.amber} />
              </View>
              <Text style={s.mut} numberOfLines={1}>{[r.vendor || r.name || t('t_rc'), l.day(r.date)].filter(Boolean).join(' · ')}</Text>
              {r.person ? <Text style={s.mut}>{r.person}</Text> : null}
            </View>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

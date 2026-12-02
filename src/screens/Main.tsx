import React, { useEffect } from 'react';
import { Modal, Platform, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { pickPhotos, takePhoto } from '../media';
import { Tab, useStore } from '../store';
import { C } from '../ui';
import { Clara } from './Clara';
import { EntryDetail, ReceiptDetail, ScanResult } from './Details';
import { AdvanceForm, CountForm, ReimburseForm, SettingsForm, SettleForm, TopUpForm } from './Forms';
import { LedgerTab } from './LedgerTab';
import { Overview } from './Overview';
import { Receipts } from './Receipts';
import { TeamTab } from './TeamTab';

/** One flow for the Scan button everywhere: camera (or photo library on the web), upload, then the scan result. */
export function useScan() {
  const st = useStore();
  return async (fromLibrary = false, person: string | null = null) => {
    try {
      const shots = fromLibrary || Platform.OS === 'web' ? await pickPhotos() : await takePhoto();
      if (shots === 'denied') { st.setBanner(st.t('ai_na')); return; }
      if (!shots.length) return;
      let first: { receipt: import('../ledger').Receipt; uri: string } | null = null;
      for (const sh of shots) {
        const r = await st.upload(sh.base64, 'image/jpeg', person);
        if (!first) first = { receipt: r, uri: sh.uri };
      }
      if (first) st.setSheet({ kind: 'scan', receipt: first.receipt, localUri: first.uri });
      if (shots.length > 1) st.setBanner(st.t('up_done', { n: shots.length, r: '' }));
    } catch (e) {
      st.setBanner(st.errorText(e));
    }
  };
}

const TABS: { key: Tab; label: string; icon: string }[] = [
  { key: 'overview', label: 'tab_home', icon: '€' },
  { key: 'receipts', label: 'tab_receipts', icon: '▤' },
  { key: 'ledger', label: 'tab_book', icon: '≡' },
  { key: 'team', label: 'tab_team', icon: '◍' },
  { key: 'clara', label: 'Clara', icon: '✦' },
];

export function Main() {
  const st = useStore();
  const insets = useSafeAreaInsets();
  useEffect(() => { if (st.banner) { const id = setTimeout(() => st.setBanner(null), 4000); return () => clearTimeout(id); } }, [st.banner]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <View style={{ flex: 1 }}>
        {st.tab === 'overview' && <Overview />}
        {st.tab === 'receipts' && <Receipts />}
        {st.tab === 'ledger' && <LedgerTab />}
        {st.tab === 'team' && <TeamTab />}
        {st.tab === 'clara' && <Clara />}
      </View>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.line, paddingBottom: insets.bottom, backgroundColor: '#fff' }}>
        {TABS.map((x) => {
          const on = st.tab === x.key;
          return (
            <Pressable key={x.key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => st.setTab(x.key)} style={{ flex: 1, alignItems: 'center', paddingVertical: 8 }}>
              <Text style={{ fontSize: 18, color: on ? C.red : C.mut }}>{x.icon}</Text>
              <Text style={{ fontSize: 11, fontWeight: on ? '700' : '500', color: on ? C.red : C.mut }} numberOfLines={1}>{x.label === 'Clara' ? 'Clara' : st.t(x.label)}</Text>
            </Pressable>
          );
        })}
      </View>
      {st.banner ? (
        <Pressable onPress={() => st.setBanner(null)} style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, backgroundColor: C.ink, borderRadius: 12, padding: 12 }}>
          <Text style={{ color: '#fff' }}>{st.banner}</Text>
        </Pressable>
      ) : null}
      <Modal visible={!!st.sheet} animationType="slide" presentationStyle={Platform.OS === 'ios' ? 'fullScreen' : undefined} onRequestClose={() => st.setSheet(null)}>
        <SheetRouter />
      </Modal>
    </View>
  );
}

function SheetRouter() {
  const { sheet } = useStore();
  if (!sheet) return null;
  switch (sheet.kind) {
    case 'topup': return <TopUpForm />;
    case 'advance': return <AdvanceForm />;
    case 'count': return <CountForm />;
    case 'settings': return <SettingsForm />;
    case 'settle': return <SettleForm key={sheet.tx.id} tx={sheet.tx} preset={sheet.receipt} />;
    case 'reimburse': return <ReimburseForm key={sheet.receipt?.id ?? 'new'} preset={sheet.receipt} />;
    case 'entry': return <EntryDetail key={sheet.tx.id} tx={sheet.tx} />;
    case 'receipt': return <ReceiptDetail key={sheet.receipt.id} receipt={sheet.receipt} />;
    case 'scan': return <ScanResult key={sheet.receipt.id} receipt={sheet.receipt} localUri={sheet.localUri} />;
  }
}

import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '../store';
import { Btn, C, CashBox, s } from '../ui';

function Bubble({ text, mine }: { text: string; mine: boolean }) {
  return (
    <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '86%', backgroundColor: mine ? C.red : C.card, borderWidth: mine ? 0 : 1, borderColor: C.line, borderRadius: 16, padding: 12 }}>
      <Text selectable style={{ color: mine ? '#fff' : C.ink, lineHeight: 21 }}>{text.replace(/\*\*/g, '')}</Text>
    </View>
  );
}

export function Clara() {
  const st = useStore();
  const { t } = st;
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const send = async (text: string) => {
    const v = text.trim();
    if (!v || busy) return;
    setQ(''); setBusy(true);
    await st.askClara(v);
    setBusy(false);
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  };
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#fff' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, gap: 12 }}>
        <View style={s.row}>
          <CashBox size={52} face />
          <View style={{ flex: 1 }}>
            <Text style={s.h1}>Clara</Text>
            <Text style={s.mut}>{t('as_intro')}</Text>
          </View>
        </View>
        <Bubble text={st.tb('as_hello')} mine={false} />
        {st.clara.map((m, i) => <Bubble key={i} text={m.content} mine={m.role === 'user'} />)}
        {busy ? <Bubble text={t('as_thinking')} mine={false} /> : null}
        {st.clara.length === 0 ? [1, 2, 3, 4, 5].map((i) => <Btn key={i} small title={st.tb('chip' + i)} onPress={() => send(st.tb('chip' + i))} style={{ alignSelf: 'flex-start', backgroundColor: C.chip, borderWidth: 0 }} />) : null}
      </ScrollView>
      <View style={[s.row, { padding: 10, borderTopWidth: 1, borderTopColor: C.line }]}>
        <TextInput value={q} onChangeText={setQ} placeholder={t('as_ph')} multiline style={[s.input, { flex: 1, maxHeight: 110 }]} accessibilityLabel={t('as_ph')} />
        <Btn title={t('send')} kind="primary" disabled={busy || !q.trim()} onPress={() => send(q)} />
      </View>
    </KeyboardAvoidingView>
  );
}

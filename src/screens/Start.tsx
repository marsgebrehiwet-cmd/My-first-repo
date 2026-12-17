import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BUSINESS_TYPES, BusinessType } from '../business';
import { LANGS } from '../i18n';
import { typeOf } from '../ledger';
import { useStore } from '../store';
import { Btn, C, Card, Field, Logo, Segmented, Tag, s } from '../ui';

export function LangSwitch() {
  const { lang, setLang } = useStore();
  return <Segmented value={lang} onChange={setLang} options={LANGS.map((x) => ({ value: x.code, label: x.code === 'lb' ? 'LB' : x.code.toUpperCase() }))} />;
}

/** Sign in with an e-mail code (no password), or try the offline demo. */
export function Login() {
  const st = useStore();
  const { t } = st;
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async () => {
    setError(null); setBusy(true);
    try {
      if (!sent) {
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { setError(t('err_email')); return; }
        await st.sendCode(email); setSent(true);
      } else {
        await st.verify(email, code);
      }
    } catch (e) { setError(st.errorText(e)); } finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#fff' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: insets.top + 20, gap: 14 }} keyboardShouldPersistTaps="handled">
        <View style={{ backgroundColor: C.red, borderRadius: 20, padding: 22, flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          <Logo size={56} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#fff', fontSize: 28, fontWeight: '900' }}>Caisse Claire</Text>
            <Text style={{ color: '#ffffffe6' }}>{t('tagline')}</Text>
          </View>
        </View>
        <LangSwitch />
        {st.serverConfigured ? (
          <>
            <Text style={s.h1}>{t('login_t')}</Text>
            <Text style={s.mut}>{sent ? t('code_sent', { e: email }) : t('login_s')}</Text>
            {!sent ? <Field label={t('email')} value={email} onChange={setEmail} keyboard="email-address" /> : <Field label={t('code')} value={code} onChange={setCode} keyboard="number-pad" />}
            {error ? <Text style={{ color: C.red }}>{error}</Text> : null}
            <Btn title={t(sent ? 'verify' : 'send_code')} kind="primary" onPress={go} disabled={busy} />
            {sent ? <Btn title={t('resend')} kind="ghost" onPress={() => { setSent(false); setCode(''); }} /> : null}
          </>
        ) : (
          <Text style={s.mut}>{t('cfg_missing')}</Text>
        )}
        <Btn title={t('demo_btn')} onPress={st.startDemo} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function Structures() {
  const st = useStore();
  const { t } = st;
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [type, setType] = useState<BusinessType>('shop');
  const [error, setError] = useState<string | null>(null);
  return (
    <ScrollView style={{ backgroundColor: '#fff' }} contentContainerStyle={{ padding: 20, paddingTop: insets.top + 20 }}>
      <Text style={[s.h1, { marginBottom: 6 }]}>{t('st_t')}</Text>
      {st.demo ? <Text style={[s.mut, { marginBottom: 14 }]}>{t('demo_pick')}</Text> : <View style={{ height: 10 }} />}
      <Card>
        {st.structures.length === 0 ? <><Text>{t('st_none')}</Text><Text style={s.mut}>{t('st_wait')}</Text></> : null}
        {st.structures.map((x) => (
          <Pressable key={x.id} accessibilityRole="button" onPress={() => st.select(x)} style={[s.row, { paddingVertical: 12, justifyContent: 'space-between' }]}>
            <Text style={{ fontSize: 22, width: 30, textAlign: 'center' }}>{TYPE_ICON[typeOf(x)]}</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 17, fontWeight: '600', color: C.ink }}>{x.name}</Text>
              <Text style={s.mut}>{t('bt_' + typeOf(x))}</Text>
            </View>
            {st.roles[x.id] ? <Tag text={t('role_' + st.roles[x.id])} /> : null}
          </Pressable>
        ))}
        <Btn title={t('refresh')} small onPress={st.reloadStructures} />
      </Card>
      <Card title={t('st_create')}>
        <Text style={s.label}>{t('f_btype')}</Text>
        <TypePicker value={type} onChange={setType} />
        <Field label={t('f_site')} value={name} onChange={setName} placeholder={t('st_name_ph@' + type)} />
        {error ? <Text style={{ color: C.red }}>{error}</Text> : null}
        <Btn title={t('st_create')} kind="primary" disabled={!name.trim()} onPress={async () => { try { await st.createStructure(name, type); } catch (e) { setError(st.errorText(e)); } }} />
      </Card>
      <Btn title={t('signout')} kind="danger" onPress={st.signOut} />
    </ScrollView>
  );
}

export const TYPE_ICON: Record<BusinessType, string> = { childcare: '🧸', shop: '🏪', supermarket: '🛒', logistics: '🚚', office: '🏢' };

/** Business type cards: each one turns on the matching modules. */
export function TypePicker({ value, onChange }: { value: BusinessType; onChange: (v: BusinessType) => void }) {
  const { t } = useStore();
  return (
    <View style={{ gap: 8, marginVertical: 8, marginBottom: 14 }}>
      {BUSINESS_TYPES.map((b) => (
        <Pressable key={b} accessibilityRole="radio" accessibilityState={{ selected: value === b }} onPress={() => onChange(b)}
          style={[s.row, { padding: 12, borderRadius: 12, borderWidth: 2, borderColor: value === b ? C.red : C.line, backgroundColor: value === b ? C.chip : '#fff' }]}>
          <Text style={{ fontSize: 24, width: 34, textAlign: 'center' }}>{TYPE_ICON[b]}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '800', color: C.ink }}>{t('bt_' + b)}</Text>
            <Text style={s.mut}>{t('bt_' + b + '_s')}</Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

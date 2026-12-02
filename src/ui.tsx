import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, TextStyle, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from './store';

export const C = {
  red: '#c8102e', redDeep: '#8e0c20', coin: '#ffd25e', coinEdge: '#e0a800', ink: '#1d1416', mut: '#6a5d5f',
  line: '#ebe2e2', card: '#faf6f5', bg: '#ffffff', ok: '#1d7a4c', amber: '#a35300', chip: '#fbe9eb',
};

/** The cash box with a coin dropping in. With a face, it is Clara. Drawn with plain views (no SVG library). */
export function CashBox({ size = 48, face = false }: { size?: number; face?: boolean }) {
  const k = size / 64;
  const abs = (x: number, y: number, w: number, h: number, extra: ViewStyle): ViewStyle => ({ position: 'absolute', left: x * k, top: y * k, width: w * k, height: h * k, ...extra });
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={abs(25, 3, 14, 14, { borderRadius: 7 * k, backgroundColor: C.coin, borderWidth: 2 * k, borderColor: C.coinEdge })} />
      <View style={abs(6, 18, 52, 40, { borderRadius: 11 * k, backgroundColor: C.red })} />
      <View style={abs(6, 18, 52, 11, { borderTopLeftRadius: 11 * k, borderTopRightRadius: 11 * k, backgroundColor: C.redDeep })} />
      <View style={abs(24, 21.5, 16, 3.4, { borderRadius: 1.7 * k, backgroundColor: C.coin })} />
      {face ? (
        <>
          {[23, 41].map((x) => <View key={x} style={abs(x - 3.6, 36.4, 7.2, 7.2, { borderRadius: 3.6 * k, backgroundColor: '#fff' })} />)}
          {[23, 41].map((x) => <View key={'p' + x} style={abs(x - 0.9, 39, 3.4, 3.4, { borderRadius: 1.7 * k, backgroundColor: C.ink })} />)}
          <View style={abs(25, 44, 14, 7, { borderBottomLeftRadius: 7 * k, borderBottomRightRadius: 7 * k, borderWidth: 2.4 * k, borderTopWidth: 0, borderColor: '#fff' })} />
          {[15.5, 48.5].map((x) => <View key={'c' + x} style={abs(x - 2.8, 44.2, 5.6, 5.6, { borderRadius: 2.8 * k, backgroundColor: 'rgba(255,138,149,0.75)' })} />)}
        </>
      ) : (
        <Text style={{ position: 'absolute', top: 30 * k, width: size, textAlign: 'center', color: '#fff', fontWeight: '900', fontSize: 20 * k }}>€</Text>
      )}
    </View>
  );
}

export function Logo({ size = 44 }: { size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 4, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}><CashBox size={size - 10} /></View>;
}

type BtnKind = 'primary' | 'secondary' | 'coin' | 'white' | 'danger' | 'ghost' | 'onRed';
export function Btn({ title, onPress, kind = 'secondary', disabled, small, style }: { title: string; onPress: () => void; kind?: BtnKind; disabled?: boolean; small?: boolean; style?: ViewStyle }) {
  const bg = { primary: C.red, secondary: C.card, coin: C.coin, white: '#fff', danger: '#fff', ghost: 'transparent', onRed: 'transparent' }[kind];
  const fg = { primary: '#fff', secondary: C.ink, coin: '#3a2600', white: C.redDeep, danger: C.red, ghost: C.red, onRed: '#fff' }[kind];
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [{ minHeight: small ? 36 : 46, paddingHorizontal: small ? 12 : 16, borderRadius: 10, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', borderWidth: kind === 'secondary' || kind === 'danger' ? 1 : 0, borderColor: kind === 'danger' ? C.red : C.line, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }, style]}>
      <Text style={{ color: fg, fontWeight: '700', fontSize: small ? 14 : 15, textAlign: 'center' }}>{title}</Text>
    </Pressable>
  );
}

export function Card({ title, children, style }: { title?: string; children: React.ReactNode; style?: ViewStyle }) {
  return (
    <View style={[{ marginBottom: 20 }, style]}>
      {title ? <Text style={s.h2}>{title}</Text> : null}
      <View style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 }}>{children}</View>
    </View>
  );
}

export function Tag({ text, color = C.mut }: { text: string; color?: string }) {
  return <View style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 20, backgroundColor: color + '1f' }}><Text style={{ color, fontWeight: '700', fontSize: 12 }}>{text}</Text></View>;
}

export function Field({ label, value, onChange, placeholder, money, multiline, upper, hint, keyboard }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; money?: boolean; multiline?: boolean; upper?: boolean; hint?: string; keyboard?: 'email-address' | 'number-pad';
}) {
  return (
    <View style={{ gap: 4, marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder ?? (money ? '0,00' : undefined)} placeholderTextColor="#9a8e90"
        keyboardType={money ? 'decimal-pad' : keyboard ?? 'default'} multiline={multiline} autoCapitalize={upper ? 'characters' : keyboard === 'email-address' ? 'none' : 'sentences'}
        autoCorrect={!upper && keyboard !== 'email-address'} accessibilityLabel={label}
        style={[s.input, money && { textAlign: 'right', fontVariant: ['tabular-nums'] }, multiline && { minHeight: 70, textAlignVertical: 'top' }]} />
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  );
}

/** A simple picker: shows the chosen option; tap opens the list. Works the same on iOS, Android and web. */
export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.value === value);
  return (
    <View style={{ gap: 4, marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => setOpen(true)} style={[s.input, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
        <Text style={{ color: C.ink, flex: 1 }} numberOfLines={2}>{cur?.label ?? '—'}</Text><Text style={{ color: C.mut }}>▾</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 20 }} onPress={() => setOpen(false)}>
          <View style={{ backgroundColor: '#fff', borderRadius: 16, maxHeight: '75%', overflow: 'hidden' }}>
            <Text style={[s.h2, { padding: 16, marginBottom: 0 }]}>{label}</Text>
            <ScrollView>
              {options.map((o) => (
                <Pressable key={o.value} accessibilityRole="button" onPress={() => { onChange(o.value); setOpen(false); }} style={{ padding: 16, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: o.value === value ? C.chip : '#fff' }}>
                  <Text style={{ color: C.ink, fontWeight: o.value === value ? '700' : '400' }}>{o.label}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: C.card, borderRadius: 10, padding: 3, borderWidth: 1, borderColor: C.line, marginBottom: 12 }}>
      {options.map((o) => (
        <Pressable key={o.value} accessibilityRole="button" accessibilityState={{ selected: o.value === value }} onPress={() => onChange(o.value)}
          style={{ flex: 1, paddingVertical: 9, borderRadius: 8, backgroundColor: o.value === value ? '#fff' : 'transparent', alignItems: 'center' }}>
          <Text style={{ fontWeight: o.value === value ? '700' : '500', color: o.value === value ? C.ink : C.mut, fontSize: 13 }} numberOfLines={1}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A full-screen sheet with a red header, a Close button and an optional primary action. */
export function Sheet({ title, onClose, children, action }: { title: string; onClose: () => void; children: React.ReactNode; action?: { label: string; onPress: () => void; busy?: boolean } }) {
  const { t } = useStore();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <View style={{ backgroundColor: C.red, paddingTop: insets.top + 10, paddingBottom: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={{ color: '#fff', fontSize: 19, fontWeight: '800', flex: 1 }} numberOfLines={1}>{title}</Text>
        <Btn title={t('close')} kind="onRed" small onPress={onClose} style={{ borderWidth: 1, borderColor: '#ffffff80' }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 100 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      {action ? (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: insets.bottom + 12, backgroundColor: '#fffffff2', borderTopWidth: 1, borderTopColor: C.line }}>
          <Btn title={action.busy ? t('saving') : action.label} kind="primary" disabled={action.busy} onPress={action.onPress} />
        </View>
      ) : null}
    </View>
  );
}

export function Note({ text, color = C.mut, bold }: { text: string; color?: string; bold?: boolean }) {
  return <Text style={{ color, fontSize: 14, fontWeight: bold ? '700' : '400', marginBottom: 8 }}>{text}</Text>;
}

export const s = StyleSheet.create({
  h1: { fontSize: 26, fontWeight: '800', color: C.ink } as TextStyle,
  h2: { fontSize: 19, fontWeight: '800', color: C.ink, marginBottom: 10 } as TextStyle,
  label: { fontSize: 14, fontWeight: '600', color: C.ink } as TextStyle,
  hint: { fontSize: 12, color: C.mut } as TextStyle,
  input: { minHeight: 46, borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: C.ink, backgroundColor: '#fff' } as TextStyle,
  mut: { color: C.mut, fontSize: 14 } as TextStyle,
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 } as ViewStyle,
});

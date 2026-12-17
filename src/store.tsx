import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { AIRead, Backend, BackendError, ClaraMsg, DemoBackend, Invite, Member, NewMove, NewProduct, NewTx, SettingsPatch, SupabaseBackend, serverConfigured } from './backend';
import { BusinessType, TabKey } from './business';
import { I18n, Lang, today } from './i18n';
import { Receipt, Role, Structure, Tx, typeOf } from './ledger';
import { Product, StockMove } from './stock';

export type Phase = 'loading' | 'signedOut' | 'pickStructure' | 'ready';
export type Tab = TabKey;
export type MoneyKind = 'sale' | 'expense' | 'refund' | 'deposit' | 'withdrawal';
export type Sheet =
  | { kind: 'topup' } | { kind: 'advance' } | { kind: 'count' } | { kind: 'settings' }
  | { kind: 'money'; type: MoneyKind; shift?: Tx; receipt?: Receipt } | { kind: 'bill'; receipt?: Receipt } | { kind: 'cod' } | { kind: 'shiftOpen' }
  | { kind: 'shiftClose'; tx: Tx } | { kind: 'codSettle'; tx: Tx } | { kind: 'billPay'; tx: Tx } | { kind: 'day'; date: string }
  | { kind: 'product'; product?: Product; barcode?: string } | { kind: 'move'; product: Product; type: 'in' | 'out' | 'count' } | { kind: 'barcode' }
  | { kind: 'settle'; tx: Tx; receipt?: Receipt } | { kind: 'reimburse'; receipt?: Receipt }
  | { kind: 'entry'; tx: Tx } | { kind: 'receipt'; receipt: Receipt } | { kind: 'scan'; receipt: Receipt; localUri?: string };

type Snapshot = { tx: Tx[]; receipts: Receipt[]; structure: Structure; products?: Product[]; moves?: StockMove[] };

function useStoreValue() {
  const [lang, setLangState] = useState<Lang>('fr');
  const l = useMemo(() => new I18n(lang), [lang]);
  const backendRef = useRef<Backend>(serverConfigured ? new SupabaseBackend() : new DemoBackend());
  const [demo, setDemo] = useState(!serverConfigured);
  const [phase, setPhase] = useState<Phase>('loading');
  const [user, setUser] = useState<{ id: string; email: string } | null>(null);
  const [structures, setStructures] = useState<Structure[]>([]);
  const [roles, setRoles] = useState<Record<string, Role>>({});
  const [current, setCurrent] = useState<Structure | null>(null);
  const [tx, setTx] = useState<Tx[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [moves, setMoves] = useState<StockMove[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [month, setMonth] = useState(today().slice(0, 7));
  const [offline, setOffline] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [clara, setClara] = useState<ClaraMsg[]>([]);
  const currentRef = useRef<Structure | null>(null);
  currentRef.current = current;

  const b = () => backendRef.current;
  const role: Role | undefined = current ? roles[current.id] : undefined;
  const canWrite = role === 'admin' || role === 'contributor';
  const isAdmin = role === 'admin';

  const refresh = useCallback(async () => {
    const s = currentRef.current;
    if (!s) return;
    try {
      const book = await b().loadBook(s.id);
      setTx(book.tx); setReceipts(book.receipts); setProducts(book.products); setMoves(book.moves); setCurrent(book.structure); setOffline(false);
      if (!b().demo) AsyncStorage.setItem('cc-book-' + s.id, JSON.stringify(book)).catch(() => {});
      if (roles[s.id] === 'admin' || b().demo) { const p = await b().people(s.id); setMembers(p.members); setInvites(p.invites); }
    } catch {
      setOffline(true);
    }
  }, [roles]);

  const select = useCallback(async (s: Structure) => {
    setCurrent(s); currentRef.current = s; setTab('overview'); setClara([]);
    AsyncStorage.setItem('cc-structure', s.id).catch(() => {});
    const cached = await AsyncStorage.getItem('cc-book-' + s.id).catch(() => null);
    if (cached) { try { const c = JSON.parse(cached) as Snapshot; setTx(c.tx); setReceipts(c.receipts); setProducts(c.products ?? []); setMoves(c.moves ?? []); } catch { /* ignore */ } } else { setTx([]); setReceipts([]); setProducts([]); setMoves([]); }
    setPhase('ready');
  }, []);

  const loadStructures = useCallback(async (uid: string) => {
    const r = await b().myStructures(uid);
    setStructures(r.structures); setRoles(r.roles);
    return r;
  }, []);

  const afterLogin = useCallback(async (u: { id: string; email: string }) => {
    setUser(u);
    await b().acceptInvites().catch(() => {});
    try {
      const r = await loadStructures(u.id);
      const last = await AsyncStorage.getItem('cc-structure').catch(() => null);
      const pick = r.structures.find((s) => s.id === last) ?? (r.structures.length === 1 ? r.structures[0] : undefined);
      if (pick) await select(pick); else setPhase('pickStructure');
    } catch {
      setPhase('pickStructure'); setOffline(true);
    }
  }, [loadStructures, select]);

  useEffect(() => {
    (async () => {
      const saved = (await AsyncStorage.getItem('cc-lang').catch(() => null)) as Lang | null;
      if (saved && ['fr', 'lb', 'de', 'en'].includes(saved)) setLangState(saved);
      if (!serverConfigured) { setPhase('signedOut'); return; }
      const u = await b().currentUser().catch(() => null);
      if (u) await afterLogin(u); else setPhase('signedOut');
    })();
  }, [afterLogin]);

  useEffect(() => { if (phase === 'ready') refresh(); }, [phase, current?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') refresh(); });
    return () => sub.remove();
  }, [refresh]);

  const act = async (f: () => Promise<unknown>) => { await f(); await refresh(); };

  return {
    l, t: l.t, lang, demo, phase, user, structures, roles, current, tx, receipts, products, moves, members, invites, month, offline, banner, sheet, tab, clara,
    role, canWrite, isAdmin, serverConfigured, btype: current ? typeOf(current) : ('childcare' as BusinessType),
    /** A label that changes with the business type: key@shop, then key. */
    tb: (key: string, vars?: Record<string, string | number>) => { const k = `${key}@${current ? typeOf(current) : 'childcare'}`; const v = l.t(k, vars); return v === k ? l.t(key, vars) : v; },
    setMonth, setBanner, setSheet, setTab, refresh, select,
    async setLang(v: Lang) { setLangState(v); AsyncStorage.setItem('cc-lang', v).catch(() => {}); b().saveLang(v).catch(() => {}); },
    async startDemo() { backendRef.current = new DemoBackend(); setDemo(true); await afterLogin(await b().currentUser() as { id: string; email: string }); },
    async leaveDemo() { backendRef.current = serverConfigured ? new SupabaseBackend() : new DemoBackend(); setDemo(!serverConfigured); setCurrent(null); setClara([]); setPhase('signedOut'); },
    sendCode: (email: string) => b().sendCode(email),
    async verify(email: string, code: string) { await afterLogin(await b().verify(email, code)); },
    async signOut() { await b().signOut(); await AsyncStorage.removeItem('cc-structure').catch(() => {}); setCurrent(null); setTx([]); setReceipts([]); setClara([]); setPhase('signedOut'); },
    async reloadStructures() { if (user) await loadStructures(user.id); },
    async createStructure(name: string, type: BusinessType) { const id = await b().createStructure(name, type); const r = await loadStructures(user!.id); const s = r.structures.find((x) => x.id === id); if (s) await select(s); },
    leaveStructure() { AsyncStorage.removeItem('cc-structure').catch(() => {}); setCurrent(null); setPhase('pickStructure'); },
    addTx: (n: Omit<NewTx, 'structure_id'>) => act(() => b().insertTx({ ...n, structure_id: current!.id } as NewTx)),
    async addTxWithReceipt(n: Omit<NewTx, 'structure_id'>, receipt?: Receipt) {
      const id = await b().insertTx({ ...n, structure_id: current!.id } as NewTx);
      if (receipt) await b().link(receipt.id, id);
      await refresh();
    },
    async settle(x: Tx, p: { settle_date: string; spent: number; change_returned: number; note: string | null }, receipt?: Receipt, receiptNo?: string) {
      await b().settle(x.id, p);
      if (receipt) await b().link(receipt.id, x.id); else if (receiptNo) await b().setReceiptNo(x.id, receiptNo);
      await refresh();
    },
    /** Close a shift, hand in delivery cash or pay a supplier invoice. */
    close: (x: Tx, p: Partial<Tx>) => act(() => b().settle(x.id, p)),
    saveProduct: (p: Omit<NewProduct, 'structure_id'>) => (async () => { const id = await b().saveProduct({ ...p, structure_id: current!.id } as NewProduct); await refresh(); return id; })(),
    addMove: (m: Omit<NewMove, 'structure_id'>) => act(() => b().insertMove({ ...m, structure_id: current!.id } as NewMove)),
    voidMove: (m: StockMove, reason: string) => act(() => b().voidMove(m.id, reason)),
    voidTx: (x: Tx, reason: string) => act(() => b().voidTx(x.id, reason)),
    saveSettings: (s: SettingsPatch) => act(() => b().saveSettings(current!.id, s)),
    invite: (email: string, r: Role) => act(() => b().invite(current!.id, email, r)),
    async upload(base64: string, contentType: string, person: string | null) {
      const r = await b().uploadReceipt(current!.id, base64, contentType, person);
      setReceipts((rs) => [r, ...rs]);
      return r;
    },
    async read(r: Receipt, force = false): Promise<{ receipt: Receipt; message: string; ok: boolean }> {
      try {
        const ai: AIRead = await b().readReceipt(r.id, force);
        const u = { ...r, ...ai, ai_read: true };
        setReceipts((rs) => rs.map((x) => (x.id === r.id ? u : x)));
        return { receipt: u, ok: true, message: ai.total != null ? l.t('ai_found', { amt: l.eur(ai.total) }) : l.t('ai_nototal') };
      } catch (e) {
        return { receipt: r, ok: false, message: l.t(e instanceof BackendError ? e.code : 'ai_na') + (b().demo ? ' ' + l.t('demo_ai') : '') };
      }
    },
    saveReceipt: (r: Receipt) => act(() => b().saveReceipt(r)),
    link: (r: Receipt, x: Tx) => act(() => b().link(r.id, x.id)),
    unlink: (r: Receipt) => act(() => b().unlink(r.id)),
    removeReceipt: (r: Receipt) => act(() => b().removeReceipt(r.id)),
    imageUrl: (r: Receipt) => b().imageUrl(r),
    async askClara(q: string) {
      const msgs: ClaraMsg[] = [...clara, { role: 'user', content: q }];
      setClara(msgs);
      try {
        const text = await b().askClara(current!.id, lang, msgs);
        setClara([...msgs, { role: 'assistant', content: text }]);
      } catch (e) {
        setClara([...msgs, { role: 'assistant', content: l.t(e instanceof BackendError ? e.code : 'as_err') }]);
      }
    },
    errorText: (e: unknown) => l.t(e instanceof BackendError ? e.code : 'err_save'),
  };
}

export type Store = ReturnType<typeof useStoreValue>;
const Ctx = createContext<Store | null>(null);
export function StoreProvider({ children }: { children: React.ReactNode }) {
  const v = useStoreValue();
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
export function useStore(): Store {
  const v = useContext(Ctx);
  if (!v) throw new Error('StoreProvider missing');
  return v;
}

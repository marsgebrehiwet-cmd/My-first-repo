import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { decode } from 'base64-arraybuffer';
import { Lang, normCode, r2, today } from './i18n';
import { Receipt, Role, Structure, Tx, balance, live, settleMath } from './ledger';

export type NewTx = Partial<Tx> & Pick<Tx, 'structure_id' | 'type' | 'date'>;
export type Member = { structure_id: string; user_id: string; role: Role };
export type Invite = { id: string; email: string; role: Role; accepted_at: string | null };
export type AIRead = { total: number | null; date: string | null; vendor: string | null; receipt_no: string | null; items: string[] };
export type ClaraMsg = { role: 'user' | 'assistant'; content: string };

/** Everything the app needs from a server. Two implementations: Supabase (real) and Demo (offline). */
export interface Backend {
  readonly demo: boolean;
  currentUser(): Promise<{ id: string; email: string } | null>;
  sendCode(email: string): Promise<void>;
  verify(email: string, code: string): Promise<{ id: string; email: string }>;
  signOut(): Promise<void>;
  acceptInvites(): Promise<void>;
  myStructures(userId: string): Promise<{ structures: Structure[]; roles: Record<string, Role> }>;
  createStructure(name: string): Promise<string>;
  loadBook(sid: string): Promise<{ structure: Structure; tx: Tx[]; receipts: Receipt[] }>;
  insertTx(n: NewTx): Promise<string>;
  settle(id: string, p: { settle_date: string; spent: number; change_returned: number; note: string | null }): Promise<void>;
  setReceiptNo(id: string, receiptNo: string): Promise<void>;
  voidTx(id: string, reason: string): Promise<void>;
  saveSettings(sid: string, s: Pick<Structure, 'name' | 'stale_days' | 'budget' | 'cap'>): Promise<void>;
  people(sid: string): Promise<{ members: Member[]; invites: Invite[] }>;
  invite(sid: string, email: string, role: Role): Promise<void>;
  uploadReceipt(sid: string, base64: string, contentType: string, person: string | null): Promise<Receipt>;
  readReceipt(id: string, force: boolean): Promise<AIRead>;
  saveReceipt(r: Receipt): Promise<void>;
  link(receiptId: string, txId: string): Promise<void>;
  unlink(receiptId: string): Promise<void>;
  removeReceipt(id: string): Promise<void>;
  imageUrl(r: Receipt): Promise<string | null>;
  askClara(sid: string, lang: Lang, messages: ClaraMsg[]): Promise<string>;
  saveLang(lang: Lang): Promise<void>;
}

const URL_ = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const KEY_ = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const serverConfigured = /^https:\/\/.+/.test(URL_) && KEY_.length > 20;

const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = (Math.random() * 16) | 0;
  return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
});

export class BackendError extends Error {
  constructor(public code: string) { super(code); }
}
const fail = (e: { message?: string; code?: string } | null): never => {
  const m = `${e?.message ?? ''} ${e?.code ?? ''}`;
  const code = /gap_needs_note/.test(m) ? 'e_gapnote' : /count_needs_note/.test(m) ? 'e_countnote' : /person_check/.test(m) ? 'e_name'
    : /row-level security|42501|permission denied/.test(m) ? 'err_perm' : 'err_save';
  throw new BackendError(code);
};

// ---------------------------------------------------------------- Supabase
export class SupabaseBackend implements Backend {
  readonly demo = false;
  sb: SupabaseClient;
  constructor() {
    this.sb = createClient(URL_, KEY_, { auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false } });
  }
  async currentUser() {
    const { data } = await this.sb.auth.getSession();
    const u = data.session?.user;
    return u ? { id: u.id, email: u.email ?? '' } : null;
  }
  async sendCode(email: string) {
    const { error } = await this.sb.auth.signInWithOtp({ email: email.trim().toLowerCase() });
    if (error) throw new BackendError('err_save');
  }
  async verify(email: string, code: string) {
    const { data, error } = await this.sb.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' });
    if (error || !data.user) throw new BackendError('err_login');
    return { id: data.user.id, email: data.user.email ?? email };
  }
  async signOut() { await this.sb.auth.signOut(); }
  async acceptInvites() { await this.sb.rpc('accept_invites'); }
  async myStructures(userId: string) {
    const [s, m] = await Promise.all([
      this.sb.from('structures').select('*').order('name'),
      this.sb.from('members').select('*').eq('user_id', userId),
    ]);
    if (s.error) fail(s.error);
    const roles: Record<string, Role> = {};
    for (const x of (m.data ?? []) as Member[]) roles[x.structure_id] = x.role;
    return { structures: (s.data ?? []) as Structure[], roles };
  }
  async createStructure(name: string) {
    const { data, error } = await this.sb.rpc('create_structure', { p_name: name.trim() });
    if (error) fail(error);
    return data as string;
  }
  async loadBook(sid: string) {
    const [st, tx, rc] = await Promise.all([
      this.sb.from('structures').select('*').eq('id', sid).single(),
      this.sb.from('transactions').select('*').eq('structure_id', sid).order('created_at').limit(5000),
      this.sb.from('receipts').select('*').eq('structure_id', sid).order('uploaded_at', { ascending: false }).limit(5000),
    ]);
    if (st.error || tx.error || rc.error) fail(st.error ?? tx.error ?? rc.error);
    return { structure: st.data as Structure, tx: (tx.data ?? []) as Tx[], receipts: (rc.data ?? []) as Receipt[] };
  }
  async insertTx(n: NewTx) {
    const id = uuid();
    const { error } = await this.sb.from('transactions').insert({ ...n, id });
    if (error) fail(error);
    return id;
  }
  async settle(id: string, p: { settle_date: string; spent: number; change_returned: number; note: string | null }) {
    const { error } = await this.sb.from('transactions').update({ status: 'settled', ...p }).eq('id', id);
    if (error) fail(error);
  }
  async setReceiptNo(id: string, receiptNo: string) {
    const { error } = await this.sb.from('transactions').update({ receipt_no: receiptNo }).eq('id', id);
    if (error) fail(error);
  }
  async voidTx(id: string, reason: string) {
    const { error } = await this.sb.from('transactions').update({ voided: true, void_reason: reason }).eq('id', id);
    if (error) fail(error);
  }
  async saveSettings(sid: string, s: Pick<Structure, 'name' | 'stale_days' | 'budget' | 'cap'>) {
    const { error } = await this.sb.from('structures').update(s).eq('id', sid);
    if (error) fail(error);
  }
  async people(sid: string) {
    const [m, i] = await Promise.all([
      this.sb.from('members').select('*').eq('structure_id', sid),
      this.sb.from('invites').select('id,email,role,accepted_at').eq('structure_id', sid).order('created_at'),
    ]);
    return { members: (m.data ?? []) as Member[], invites: (i.data ?? []) as Invite[] };
  }
  async invite(sid: string, email: string, role: Role) {
    const { error } = await this.sb.from('invites').insert({ structure_id: sid, email: email.trim().toLowerCase(), role });
    if (error) fail(error);
  }
  async uploadReceipt(sid: string, base64: string, contentType: string, person: string | null) {
    const id = uuid();
    const path = `${sid}/${id}.${contentType === 'application/pdf' ? 'pdf' : contentType === 'image/png' ? 'png' : 'jpg'}`;
    const up = await this.sb.storage.from('receipts').upload(path, decode(base64), { contentType, upsert: false });
    if (up.error) fail(up.error);
    const row = { id, structure_id: sid, storage_path: path, content_type: contentType, name: 'photo.jpg', person: person ? normCode(person) : null };
    const { data, error } = await this.sb.from('receipts').insert(row).select().single();
    if (error) fail(error);
    return data as Receipt;
  }
  async readReceipt(id: string, force: boolean) {
    const { data, error } = await this.sb.functions.invoke('read-receipt', { body: { receipt_id: id, force } });
    if (error || !data || data.error) throw new BackendError(data?.error === 'rate_limited' ? 'ai_rate' : 'ai_na');
    return data as AIRead;
  }
  async saveReceipt(r: Receipt) {
    const { error } = await this.sb.from('receipts').update({ date: r.date || null, total: r.total ?? null, vendor: r.vendor || null, receipt_no: r.receipt_no || null, person: r.person ? normCode(r.person) : null }).eq('id', r.id);
    if (error) fail(error);
  }
  async link(receiptId: string, txId: string) {
    const { error } = await this.sb.rpc('link_receipt', { p_receipt: receiptId, p_tx: txId });
    if (error) fail(error);
  }
  async unlink(receiptId: string) {
    const { error } = await this.sb.rpc('unlink_receipt', { p_receipt: receiptId });
    if (error) fail(error);
  }
  async removeReceipt(id: string) {
    const { error } = await this.sb.from('receipts').update({ voided: true }).eq('id', id);
    if (error) fail(error);
  }
  private urls = new Map<string, string>();
  async imageUrl(r: Receipt) {
    if (this.urls.has(r.storage_path)) return this.urls.get(r.storage_path)!;
    const { data } = await this.sb.storage.from('receipts').createSignedUrl(r.storage_path, 3600);
    if (data?.signedUrl) this.urls.set(r.storage_path, data.signedUrl);
    return data?.signedUrl ?? null;
  }
  async askClara(sid: string, lang: Lang, messages: ClaraMsg[]) {
    const { data, error } = await this.sb.functions.invoke('ask-clara', { body: { structure_id: sid, lang, today: today(), messages: messages.slice(-12) } });
    if (error || !data?.text) throw new BackendError(data?.error === 'rate_limited' ? 'as_rate' : 'as_err');
    return data.text as string;
  }
  async saveLang(lang: Lang) {
    const u = await this.currentUser();
    if (u) await this.sb.from('profiles').upsert({ user_id: u.id, lang });
  }
}

// ---------------------------------------------------------------- Demo (offline, same rules as the database)
const DEMO_SID = 'demo-structure';
export class DemoBackend implements Backend {
  readonly demo = true;
  private structure: Structure = { id: DEMO_SID, name: 'Maison Relais (démo)', stale_days: 7, budget: 600, cap: 150 };
  private tx: Tx[] = [];
  private receipts: Receipt[] = [];
  private images = new Map<string, string>();
  private clock = 0;

  constructor() {
    const t = today();
    const d = (n: number) => { const x = new Date(Date.parse(t) - n * 864e5); return x.toISOString().slice(0, 10); };
    const base = { structure_id: DEMO_SID, voided: false } as const;
    const mk = (x: Partial<Tx>) => this.tx.push({ ...base, id: uuid(), created_at: this.stamp(), ...x } as Tx);
    mk({ type: 'topup', date: d(20), amount: 500, note: 'Fonds de caisse' });
    mk({ type: 'advance', date: d(14), person: 'SO', activity: 'Bricolage feuilles, groupe Lilas', cat: 'craft', given: 60, status: 'settled', settle_date: d(12), spent: 54.2, change_returned: 5.8, reimb: 0, gap: 0, receipt_no: 'ACT-4471' });
    mk({ type: 'advance', date: d(10), person: 'KE', activity: 'Sortie zoo', cat: 'outing', given: 80, status: 'settled', settle_date: d(9), spent: 72.5, change_returned: 3, reimb: 0, gap: 4.5, receipt_no: 'ZOO-118', note: 'Pièces perdues dans le bus' });
    mk({ type: 'reimburse', date: d(8), person: 'AN', activity: 'Fruits pour le goûter', cat: 'food', amount: 23.9 });
    mk({ type: 'advance', date: d(9), person: 'TO', activity: 'Décorations de Noël', cat: 'craft', given: 100, status: 'open' });
    mk({ type: 'advance', date: d(1), person: 'SI', activity: 'Cupcakes', cat: 'food', given: 50, status: 'open' });
    this.receipts.push({ id: uuid(), structure_id: DEMO_SID, storage_path: 'demo/1.jpg', content_type: 'image/jpeg', name: 'demo', person: 'AN', total: null, date: null, vendor: null, receipt_no: null, items: [], ai_read: false, linked_tx: null, voided: false, uploaded_at: this.stamp() });
  }
  private stamp() { this.clock++; return new Date(Date.UTC(2026, 0, 1) + this.clock * 1000).toISOString(); }
  private find(id: string) { const x = this.tx.find((t) => t.id === id); if (!x) throw new BackendError('err_save'); return x; }

  async currentUser() { return { id: 'demo-user', email: 'demo@caisse-claire.lu' }; }
  async sendCode() {}
  async verify() { return { id: 'demo-user', email: 'demo@caisse-claire.lu' }; }
  async signOut() {}
  async acceptInvites() {}
  async myStructures() { return { structures: [this.structure], roles: { [DEMO_SID]: 'admin' as Role } }; }
  async createStructure() { return DEMO_SID; }
  async loadBook() { return { structure: { ...this.structure }, tx: this.tx.map((x) => ({ ...x })), receipts: this.receipts.map((r) => ({ ...r })) }; }
  async insertTx(n: NewTx) {
    if (n.person && !/^[A-Z0-9À-Ý._-]{1,8}$/.test(n.person)) throw new BackendError('e_name');
    const x = { ...n, id: uuid(), voided: false, created_at: this.stamp() } as Tx;
    if (x.type === 'advance') x.status = 'open';
    if (x.type === 'count') {
      x.diff = r2((x.counted ?? 0) - (x.expected ?? 0));
      if (Math.abs(x.diff) > 0.004 && !x.note) throw new BackendError('e_countnote');
    }
    this.tx.push(x);
    return x.id;
  }
  async settle(id: string, p: { settle_date: string; spent: number; change_returned: number; note: string | null }) {
    const x = this.find(id);
    if (x.status === 'settled') throw new BackendError('err_save');
    const m = settleMath(x.given ?? 0, p.spent, p.change_returned);
    if (Math.abs(m.gap) > 0.004 && !p.note) throw new BackendError('e_gapnote');
    Object.assign(x, { status: 'settled', settle_date: p.settle_date, spent: p.spent, note: p.note ?? x.note, ...m, settled_by: 'demo-user' });
  }
  async setReceiptNo(id: string, n: string) { this.find(id).receipt_no = n; }
  async voidTx(id: string, reason: string) { Object.assign(this.find(id), { voided: true, void_reason: reason }); }
  async saveSettings(_sid: string, s: Pick<Structure, 'name' | 'stale_days' | 'budget' | 'cap'>) { Object.assign(this.structure, s); }
  async people() { return { members: [{ structure_id: DEMO_SID, user_id: 'demo-user', role: 'admin' as Role }], invites: [] }; }
  async invite() {}
  async uploadReceipt(sid: string, base64: string, contentType: string, person: string | null) {
    const id = uuid();
    const r: Receipt = { id, structure_id: sid, storage_path: `demo/${id}.jpg`, content_type: contentType, name: 'photo.jpg', person: person ? normCode(person) : null, items: [], ai_read: false, linked_tx: null, voided: false, uploaded_at: this.stamp() };
    this.images.set(r.storage_path, `data:${contentType};base64,${base64}`);
    this.receipts.unshift(r);
    return { ...r };
  }
  async readReceipt(id: string) {
    const r = this.receipts.find((x) => x.id === id);
    if (!r || r.storage_path !== 'demo/1.jpg') throw new BackendError('ai_na');
    Object.assign(r, { ai_read: true, total: 23.9, date: this.tx.find((x) => x.person === 'AN')?.date ?? today(), vendor: 'Delhaize', receipt_no: 'DLH-2210', items: ['Clémentines', 'Pommes', 'Bananes'] });
    return { total: r.total ?? null, date: r.date ?? null, vendor: r.vendor ?? null, receipt_no: r.receipt_no ?? null, items: r.items ?? [] };
  }
  async saveReceipt(r: Receipt) { const x = this.receipts.find((y) => y.id === r.id); if (x) Object.assign(x, { date: r.date, total: r.total, vendor: r.vendor, receipt_no: r.receipt_no, person: r.person ? normCode(r.person) : null }); }
  async link(receiptId: string, txId: string) {
    for (const r of this.receipts) if (r.linked_tx === txId) r.linked_tx = null;
    const r = this.receipts.find((y) => y.id === receiptId); const x = this.find(txId);
    if (!r) throw new BackendError('err_save');
    r.linked_tx = txId; x.receipt_id = receiptId; x.receipt_no = x.receipt_no || r.receipt_no;
  }
  async unlink(receiptId: string) {
    for (const x of this.tx) if (x.receipt_id === receiptId) x.receipt_id = null;
    const r = this.receipts.find((y) => y.id === receiptId); if (r) r.linked_tx = null;
  }
  async removeReceipt(id: string) {
    const r = this.receipts.find((y) => y.id === id);
    if (r?.linked_tx) throw new BackendError('err_save');
    if (r) r.voided = true;
  }
  async imageUrl(r: Receipt) { return this.images.get(r.storage_path) ?? null; }
  async askClara(_sid: string, lang: Lang) {
    const { I18n } = await import('./i18n');
    const l = new I18n(lang);
    const open = live(this.tx).filter((x) => x.type === 'advance' && x.status !== 'settled');
    const gaps = live(this.tx).filter((x) => (x.gap ?? 0) > 0.004);
    return [l.t('clara_demo'), '',
      `- ${l.t('bal_label')}: ${l.eur(balance(this.tx))}`,
      `- ${l.t('h_open')}: ${open.map((x) => `${x.person} ${l.eur(x.given ?? 0)}`).join(', ') || '0'}`,
      `- ${l.t('th_gapc')}: ${gaps.map((x) => `${x.person} ${l.eur(x.gap ?? 0)}`).join(', ') || '0'}`].join('\n');
  }
  async saveLang() {}
}

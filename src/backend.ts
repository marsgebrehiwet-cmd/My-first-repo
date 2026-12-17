import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { decode } from 'base64-arraybuffer';
import { Lang, normCode, r2, today } from './i18n';
import { BusinessType, DEFAULT_LIMITS, DEFAULT_MODULES } from './business';
import { Receipt, Role, Structure, Tx, balance, live, openCod, openShifts, settleMath, shiftMath, shiftOuts } from './ledger';
import { DemoBook, demoBooks } from './demo';
import { Product, StockMove, qtyOf } from './stock';

export type NewTx = Partial<Tx> & Pick<Tx, 'structure_id' | 'type' | 'date'>;
export type Member = { structure_id: string; user_id: string; role: Role };
export type Invite = { id: string; email: string; role: Role; accepted_at: string | null };
export type AIRead = { total: number | null; date: string | null; vendor: string | null; receipt_no: string | null; items: string[] };
export type ClaraMsg = { role: 'user' | 'assistant'; content: string };
export type Book = { structure: Structure; tx: Tx[]; receipts: Receipt[]; products: Product[]; moves: StockMove[] };
export type SettingsPatch = Pick<Structure, 'name' | 'stale_days' | 'budget' | 'cap'> & Partial<Pick<Structure, 'business_type' | 'modules' | 'cash_limit' | 'refund_limit' | 'short_tolerance'>>;
export type NewProduct = Partial<Product> & Pick<Product, 'structure_id' | 'name'>;
export type NewMove = Omit<StockMove, 'id' | 'voided' | 'void_reason' | 'created_by' | 'created_at' | 'expected' | 'diff'>;

/** Everything the app needs from a server. Two implementations: Supabase (real) and Demo (offline). */
export interface Backend {
  readonly demo: boolean;
  currentUser(): Promise<{ id: string; email: string } | null>;
  sendCode(email: string): Promise<void>;
  verify(email: string, code: string): Promise<{ id: string; email: string }>;
  signOut(): Promise<void>;
  acceptInvites(): Promise<void>;
  myStructures(userId: string): Promise<{ structures: Structure[]; roles: Record<string, Role> }>;
  createStructure(name: string, type: BusinessType): Promise<string>;
  loadBook(sid: string): Promise<Book>;
  insertTx(n: NewTx): Promise<string>;
  /** Closes an open entry: settles an advance, closes a till shift, hands in delivery cash or pays a supplier invoice. */
  settle(id: string, p: Partial<Tx>): Promise<void>;
  saveProduct(p: NewProduct): Promise<string>;
  insertMove(m: NewMove): Promise<string>;
  voidMove(id: string, reason: string): Promise<void>;
  setReceiptNo(id: string, receiptNo: string): Promise<void>;
  voidTx(id: string, reason: string): Promise<void>;
  saveSettings(sid: string, s: SettingsPatch): Promise<void>;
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
  const code = /gap_needs_note/.test(m) ? 'e_gapnote' : /count_needs_note|shift_needs_note|cod_needs_note/.test(m) ? 'e_countnote' : /person_check/.test(m) ? 'e_name'
    : /refund_needs_reason/.test(m) ? 'e_reason' : /till_already_open/.test(m) ? 'e_till_open' : /products_barcode|23505/.test(m) ? 'e_barcode_dup' : /not_enough_stock/.test(m) ? 'e_stock_low' : /bill_needs_method/.test(m) ? 'err_save'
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
  async createStructure(name: string, type: BusinessType) {
    const { data, error } = await this.sb.rpc('create_structure_typed', { p_name: name.trim(), p_type: type });
    if (error) fail(error);
    return data as string;
  }
  async loadBook(sid: string): Promise<Book> {
    const [st, tx, rc, pr, mv] = await Promise.all([
      this.sb.from('structures').select('*').eq('id', sid).single(),
      this.sb.from('transactions').select('*').eq('structure_id', sid).order('created_at').limit(10000),
      this.sb.from('receipts').select('*').eq('structure_id', sid).order('uploaded_at', { ascending: false }).limit(5000),
      this.sb.from('products').select('*').eq('structure_id', sid).order('name').limit(5000),
      this.sb.from('stock_moves').select('*').eq('structure_id', sid).order('created_at').limit(20000),
    ]);
    if (st.error || tx.error || rc.error) fail(st.error ?? tx.error ?? rc.error);
    const num = (v: unknown) => (v == null ? v : Number(v));
    const txs = ((tx.data ?? []) as Tx[]).map((x) => ({ ...x, amount: num(x.amount), given: num(x.given), spent: num(x.spent), change_returned: num(x.change_returned), reimb: num(x.reimb), gap: num(x.gap), counted: num(x.counted), expected: num(x.expected), diff: num(x.diff), card: num(x.card), drops: num(x.drops) }) as Tx);
    const products = ((pr.data ?? []) as Product[]).map((p) => ({ ...p, cost: Number(p.cost), price: Number(p.price), min_qty: Number(p.min_qty) }));
    const moves = ((mv.data ?? []) as StockMove[]).map((m) => ({ ...m, qty: Number(m.qty), invoiced_qty: num(m.invoiced_qty), unit_cost: num(m.unit_cost), counted: num(m.counted), expected: num(m.expected), diff: num(m.diff) }) as StockMove);
    return { structure: st.data as Structure, tx: txs, receipts: (rc.data ?? []) as Receipt[], products, moves };
  }
  async saveProduct(p: NewProduct) {
    const id = p.id ?? uuid();
    const row = { id, structure_id: p.structure_id, name: p.name.trim(), sku: p.sku || null, barcode: p.barcode || null, unit: p.unit || null, cost: p.cost ?? 0, price: p.price ?? 0, min_qty: p.min_qty ?? 0, active: p.active !== false };
    const { error } = p.id ? await this.sb.from('products').update(row).eq('id', id) : await this.sb.from('products').insert(row);
    if (error) fail(error);
    return id;
  }
  async insertMove(m: NewMove) {
    const id = uuid();
    const { error } = await this.sb.from('stock_moves').insert({ ...m, id });
    if (error) fail(error);
    return id;
  }
  async voidMove(id: string, reason: string) {
    const { error } = await this.sb.from('stock_moves').update({ voided: true, void_reason: reason }).eq('id', id);
    if (error) fail(error);
  }
  async insertTx(n: NewTx) {
    const id = uuid();
    const { error } = await this.sb.from('transactions').insert({ ...n, id });
    if (error) fail(error);
    return id;
  }
  async settle(id: string, p: Partial<Tx>) {
    const { error } = await this.sb.from('transactions').update({ ...p, status: 'settled' }).eq('id', id);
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
  async saveSettings(sid: string, s: SettingsPatch) {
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
export class DemoBackend implements Backend {
  readonly demo = true;
  private books: DemoBook[];
  private images = new Map<string, string>();
  private clock = 0;

  constructor() { this.books = demoBooks(() => this.stamp(), uuid); }
  private stamp() { this.clock++; return new Date(Date.UTC(2026, 0, 1) + this.clock * 1000).toISOString(); }
  private book(sid: string) { const b = this.books.find((x) => x.structure.id === sid); if (!b) throw new BackendError('err_save'); return b; }
  private bookOfTx(id: string) { const b = this.books.find((x) => x.tx.some((t) => t.id === id)); if (!b) throw new BackendError('err_save'); return b; }
  private bookOfReceipt(id: string) { const b = this.books.find((x) => x.receipts.some((r) => r.id === id)); if (!b) throw new BackendError('err_save'); return b; }
  private find(id: string) { return this.bookOfTx(id).tx.find((t) => t.id === id)!; }

  async currentUser() { return { id: 'demo-user', email: 'demo@caisse-claire.lu' }; }
  async sendCode() {}
  async verify() { return { id: 'demo-user', email: 'demo@caisse-claire.lu' }; }
  async signOut() {}
  async acceptInvites() {}
  async myStructures() {
    const roles: Record<string, Role> = {};
    for (const b of this.books) roles[b.structure.id] = 'admin';
    return { structures: this.books.map((b) => ({ ...b.structure })), roles };
  }
  async createStructure(name: string, type: BusinessType) {
    const id = uuid();
    this.books.push({ structure: { id, name: name.trim(), stale_days: 7, business_type: type, modules: DEFAULT_MODULES[type], ...DEFAULT_LIMITS[type] }, tx: [], receipts: [], products: [], moves: [] });
    return id;
  }
  async loadBook(sid: string): Promise<Book> {
    const b = this.book(sid);
    return { structure: { ...b.structure }, tx: b.tx.map((x) => ({ ...x })), receipts: b.receipts.map((r) => ({ ...r })), products: b.products.map((p) => ({ ...p })), moves: b.moves.map((m) => ({ ...m })) };
  }
  async insertTx(n: NewTx) {
    const b = this.book(n.structure_id);
    if (n.person && !/^[A-Z0-9À-Ý._-]{1,8}$/.test(n.person)) throw new BackendError('e_name');
    const x = { ...n, id: uuid(), voided: false, created_at: this.stamp() } as Tx;
    if (['advance', 'shift', 'cod', 'bill'].includes(x.type)) x.status = 'open';
    if (x.type === 'count') {
      x.diff = r2((x.counted ?? 0) - (x.expected ?? 0));
      if (Math.abs(x.diff) > 0.004 && !x.note) throw new BackendError('e_countnote');
    }
    if (x.type === 'refund' && !x.note) throw new BackendError('e_reason');
    if (x.type === 'shift' && openShifts(b.tx).some((y) => y.activity === x.activity)) throw new BackendError('e_till_open');
    b.tx.push(x);
    return x.id;
  }
  async settle(id: string, p: Partial<Tx>) {
    const b = this.bookOfTx(id);
    const x = this.find(id);
    if (x.status === 'settled') throw new BackendError('err_save');
    const tol = Math.max(b.structure.short_tolerance ?? 0, 0.004);
    if (x.type === 'advance') {
      const m = settleMath(x.given ?? 0, p.spent ?? 0, p.change_returned ?? 0);
      if (Math.abs(m.gap) > 0.004 && !p.note) throw new BackendError('e_gapnote');
      Object.assign(x, { settle_date: p.settle_date, spent: p.spent, note: p.note ?? x.note, ...m });
    } else if (x.type === 'shift') {
      const m = shiftMath(x.given ?? 0, p.amount ?? 0, shiftOuts(b.tx, x.id), p.drops ?? 0, p.counted ?? 0);
      if (Math.abs(m.diff) > tol && !p.note) throw new BackendError('e_countnote');
      Object.assign(x, { settle_date: p.settle_date, amount: p.amount, card: p.card ?? 0, drops: p.drops ?? 0, counted: p.counted, note: p.note ?? x.note, ...m });
    } else if (x.type === 'cod') {
      const diff = r2((p.counted ?? 0) - (x.amount ?? 0));
      if (Math.abs(diff) > 0.004 && !p.note) throw new BackendError('e_countnote');
      Object.assign(x, { settle_date: p.settle_date, counted: p.counted, expected: x.amount, diff, note: p.note ?? x.note });
    } else if (x.type === 'bill') {
      if (p.method !== 'cash' && p.method !== 'bank') throw new BackendError('err_save');
      Object.assign(x, { settle_date: p.settle_date, method: p.method, note: p.note ?? x.note });
    } else throw new BackendError('err_save');
    Object.assign(x, { status: 'settled', settled_by: 'demo-user' });
    if (p.receipt_no) x.receipt_no = p.receipt_no;
  }
  async saveProduct(p: NewProduct) {
    const b = this.book(p.structure_id);
    if (p.barcode && b.products.some((y) => y.barcode === p.barcode && y.id !== p.id)) throw new BackendError('e_barcode_dup');
    const cur = p.id ? b.products.find((y) => y.id === p.id) : undefined;
    if (cur) { Object.assign(cur, { ...p, name: p.name.trim() }); return cur.id; }
    const row: Product = { id: uuid(), structure_id: p.structure_id, name: p.name.trim(), sku: p.sku || null, barcode: p.barcode || null, unit: p.unit || null, cost: p.cost ?? 0, price: p.price ?? 0, min_qty: p.min_qty ?? 0, active: true, created_at: this.stamp() };
    b.products.push(row);
    return row.id;
  }
  async insertMove(m: NewMove) {
    const b = this.book(m.structure_id);
    if (m.person && !/^[A-Z0-9À-Ý._-]{1,8}$/.test(m.person)) throw new BackendError('e_name');
    const onHand = qtyOf(b.moves, m.product_id);
    const row: StockMove = { ...m, id: uuid(), voided: false, created_at: this.stamp() };
    if (m.kind === 'out' && m.qty > onHand + 0.0005) throw new BackendError('e_stock_low');
    if (m.kind === 'count') { row.expected = onHand; row.diff = Math.round(((m.counted ?? 0) - onHand) * 1000) / 1000; row.qty = m.counted ?? 0; }
    b.moves.push(row);
    return row.id;
  }
  async voidMove(id: string, reason: string) {
    for (const b of this.books) { const m = b.moves.find((y) => y.id === id); if (m) { m.voided = true; m.void_reason = reason; return; } }
  }
  async setReceiptNo(id: string, n: string) { this.find(id).receipt_no = n; }
  async voidTx(id: string, reason: string) { Object.assign(this.find(id), { voided: true, void_reason: reason }); }
  async saveSettings(sid: string, s: SettingsPatch) { Object.assign(this.book(sid).structure, s); }
  async people(sid: string) { return { members: [{ structure_id: sid, user_id: 'demo-user', role: 'admin' as Role }], invites: [] }; }
  async invite() {}
  async uploadReceipt(sid: string, base64: string, contentType: string, person: string | null) {
    const id = uuid();
    const r: Receipt = { id, structure_id: sid, storage_path: `demo/${id}.jpg`, content_type: contentType, name: 'photo.jpg', person: person ? normCode(person) : null, items: [], ai_read: false, linked_tx: null, voided: false, uploaded_at: this.stamp() };
    this.images.set(r.storage_path, `data:${contentType};base64,${base64}`);
    this.book(sid).receipts.unshift(r);
    return { ...r };
  }
  async readReceipt(id: string) {
    const b = this.bookOfReceipt(id);
    const r = b.receipts.find((x) => x.id === id)!;
    if (!r.storage_path.startsWith('demo/sample')) throw new BackendError('ai_na');
    const ai = (r as Receipt & { demo_ai?: Partial<Receipt> }).demo_ai ?? {};
    Object.assign(r, { ai_read: true, ...ai });
    return { total: r.total ?? null, date: r.date ?? null, vendor: r.vendor ?? null, receipt_no: r.receipt_no ?? null, items: r.items ?? [] };
  }
  async saveReceipt(r: Receipt) { const x = this.bookOfReceipt(r.id).receipts.find((y) => y.id === r.id); if (x) Object.assign(x, { date: r.date, total: r.total, vendor: r.vendor, receipt_no: r.receipt_no, person: r.person ? normCode(r.person) : null }); }
  async link(receiptId: string, txId: string) {
    const b = this.bookOfReceipt(receiptId);
    for (const r of b.receipts) if (r.linked_tx === txId) r.linked_tx = null;
    const r = b.receipts.find((y) => y.id === receiptId)!; const x = this.find(txId);
    r.linked_tx = txId; x.receipt_id = receiptId; x.receipt_no = x.receipt_no || r.receipt_no;
  }
  async unlink(receiptId: string) {
    const b = this.bookOfReceipt(receiptId);
    for (const x of b.tx) if (x.receipt_id === receiptId) x.receipt_id = null;
    const r = b.receipts.find((y) => y.id === receiptId); if (r) r.linked_tx = null;
  }
  async removeReceipt(id: string) {
    const r = this.bookOfReceipt(id).receipts.find((y) => y.id === id);
    if (r?.linked_tx) throw new BackendError('err_save');
    if (r) r.voided = true;
  }
  async imageUrl(r: Receipt) { return this.images.get(r.storage_path) ?? null; }
  async askClara(sid: string, lang: Lang) {
    const { I18n } = await import('./i18n');
    const l = new I18n(lang);
    const b = this.book(sid);
    const open = live(b.tx).filter((x) => x.type === 'advance' && x.status !== 'settled');
    const gaps = live(b.tx).filter((x) => (x.gap ?? 0) > 0.004 || ((x.type === 'shift' || x.type === 'cod') && (x.diff ?? 0) < -0.004));
    const lines = [l.t('clara_demo'), '', `- ${l.t('bal_label')}: ${l.eur(balance(b.tx))}`];
    if (open.length) lines.push(`- ${l.t('h_open')}: ${open.map((x) => `${x.person} ${l.eur(x.given ?? 0)}`).join(', ')}`);
    const sh = openShifts(b.tx), cod = openCod(b.tx);
    if (sh.length) lines.push(`- ${l.t('h_open_shifts')}: ${sh.map((x) => `${x.activity} (${x.person})`).join(', ')}`);
    if (cod.length) lines.push(`- ${l.t('h_open_cod')}: ${cod.map((x) => `${x.person} ${l.eur(x.amount ?? 0)}`).join(', ')}`);
    lines.push(`- ${l.t('th_gapc')}: ${gaps.map((x) => `${x.person} ${l.eur(x.gap ?? -(x.diff ?? 0))}`).join(', ') || '0'}`);
    return lines.join('\n');
  }
  async saveLang() {}
}

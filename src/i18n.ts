import strings from './strings.json';

export type Lang = 'fr' | 'lb' | 'de' | 'en';
export const LANGS: { code: Lang; name: string }[] = [
  { code: 'fr', name: 'Français' },
  { code: 'lb', name: 'Lëtzebuergesch' },
  { code: 'de', name: 'Deutsch' },
  { code: 'en', name: 'English' },
];

const TABLE = strings as Record<Lang, Record<string, string>>;
const LB_MONTHS = ['Januar', 'Februar', 'Mäerz', 'Abrëll', 'Mee', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const LB_SHORT = ['Jan.', 'Feb.', 'Mäe.', 'Abr.', 'Mee', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];
const FR_MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const FR_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const DE_MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const DE_SHORT = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const EN_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** All formatting is done here, not by the phone's Intl data, so FR/LB/DE/EN look the same on every device. */
export class I18n {
  constructor(public lang: Lang) {}

  t = (key: string, vars?: Record<string, string | number>): string => {
    let s = TABLE[this.lang]?.[key] ?? TABLE.en[key] ?? key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ''));
    return s;
  };

  /** 1234.5 → "1 234,50 €" (fr), "1.234,50 €" (lb, de), "€1,234.50" (en) */
  eur = (n: number): string => {
    const v = Math.round((Number(n) || 0) * 100) / 100;
    const neg = v < 0;
    const [i, d] = Math.abs(v).toFixed(2).split('.');
    const group = this.lang === 'fr' ? ' ' : this.lang === 'en' ? ',' : '.';
    const int = i.replace(/\B(?=(\d{3})+(?!\d))/g, group);
    if (this.lang === 'en') return `${neg ? '-' : ''}€${int}.${d}`;
    return `${neg ? '-' : ''}${int},${d} €`;
  };

  /** "2026-12-01" → "1 déc." · "1. Dez." · "1 Dec" */
  day = (iso?: string | null): string => {
    if (!iso || !/^\d{4}-\d\d-\d\d/.test(iso)) return '';
    const m = Number(iso.slice(5, 7)) - 1, d = Number(iso.slice(8, 10));
    if (this.lang === 'fr') return `${d} ${FR_SHORT[m]}`;
    if (this.lang === 'en') return `${d} ${EN_SHORT[m]}`;
    return `${d}. ${(this.lang === 'lb' ? LB_SHORT : DE_SHORT)[m]}`;
  };

  /** "2026-12" → "décembre 2026" */
  month = (ym: string): string => {
    const m = Number(ym.slice(5, 7)) - 1, y = ym.slice(0, 4);
    const names = { fr: FR_MONTHS, lb: LB_MONTHS, de: DE_MONTHS, en: EN_MONTHS }[this.lang];
    return `${names[m] ?? ym} ${y}`;
  };

  category = (c?: string | null): string => this.t('cat_' + (['food', 'craft', 'outing', 'transport', 'hygiene', 'other'].includes(c ?? '') ? c : 'other'));
}

export const r2 = (n: number) => Math.round(n * 100) / 100;

/** Accepts "12,50", "12.50", "12", "12,50 €". */
export function parseAmount(s: string): number | null {
  const v = parseFloat(String(s ?? '').replace(/\s|€/g, '').replace(',', '.'));
  return Number.isFinite(v) ? r2(v) : null;
}
export const amountText = (v?: number | null) => (v == null ? '' : v.toFixed(2).replace('.', ','));

export function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export const isDate = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s));
export const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export function recentMonths(n = 13): string[] {
  const t = today();
  let y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m--; if (m === 0) { m = 12; y--; }
  }
  return out;
}

/** Educator codes: initials or ED-04, never a full name (GDPR). */
export const normCode = (v: string) => String(v || '').trim().toUpperCase().replace(/\s+/g, '');
export function looksLikeName(raw: string): boolean {
  const r = String(raw || '').trim();
  if (/[A-Za-zÀ-ÿ]{2,}\s+[A-Za-zÀ-ÿ]{2,}/.test(r)) return true;
  return !/^[A-Z0-9À-Ý._-]{1,8}$/.test(normCode(r));
}

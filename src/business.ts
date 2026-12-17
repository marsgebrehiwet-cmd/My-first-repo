// Business types and the modules each one uses. The same app serves a Maison Relais, a shop,
// a supermarket, a logistics company or any office: each structure chooses its type and modules.

export type BusinessType = 'childcare' | 'shop' | 'supermarket' | 'logistics' | 'office';
export type Module = 'advances' | 'tills' | 'stock' | 'cod' | 'bills';

export const BUSINESS_TYPES: BusinessType[] = ['childcare', 'shop', 'supermarket', 'logistics', 'office'];
export const MODULES: Module[] = ['advances', 'tills', 'stock', 'cod', 'bills'];

export const DEFAULT_MODULES: Record<BusinessType, Module[]> = {
  childcare: ['advances'],
  shop: ['tills', 'stock', 'bills', 'advances'],
  supermarket: ['tills', 'stock', 'bills', 'advances'],
  logistics: ['cod', 'stock', 'bills', 'advances'],
  office: ['bills', 'advances'],
};

/** Sensible starting limits per type (all editable in Settings). */
export const DEFAULT_LIMITS: Record<BusinessType, { budget: number; cap: number; cash_limit: number; refund_limit: number; short_tolerance: number }> = {
  childcare: { budget: 600, cap: 150, cash_limit: 0, refund_limit: 0, short_tolerance: 0 },
  shop: { budget: 1500, cap: 200, cash_limit: 1500, refund_limit: 50, short_tolerance: 2 },
  supermarket: { budget: 5000, cap: 300, cash_limit: 3000, refund_limit: 80, short_tolerance: 5 },
  logistics: { budget: 2000, cap: 250, cash_limit: 2000, refund_limit: 0, short_tolerance: 2 },
  office: { budget: 800, cap: 150, cash_limit: 1000, refund_limit: 0, short_tolerance: 0 },
};

/** Expense categories offered per type. Every value is allowed by the database for every type. */
export const CATEGORIES: Record<BusinessType, string[]> = {
  childcare: ['food', 'craft', 'outing', 'transport', 'hygiene', 'other'],
  shop: ['goods', 'supplies', 'cleaning', 'maintenance', 'office', 'transport', 'food', 'other'],
  supermarket: ['goods', 'supplies', 'cleaning', 'maintenance', 'office', 'transport', 'food', 'other'],
  logistics: ['fuel', 'maintenance', 'postage', 'transport', 'supplies', 'office', 'food', 'other'],
  office: ['office', 'supplies', 'transport', 'food', 'cleaning', 'maintenance', 'other'],
};
export const ALL_CATEGORIES = ['food', 'craft', 'outing', 'transport', 'hygiene', 'goods', 'supplies', 'cleaning', 'maintenance', 'office', 'fuel', 'postage', 'sales', 'other'];

export const STOCK_OUT_REASONS = ['sale', 'waste', 'damaged', 'expired', 'theft', 'use', 'transfer', 'return'] as const;
export type StockOutReason = (typeof STOCK_OUT_REASONS)[number];
export const LOSS_REASONS: string[] = ['waste', 'damaged', 'expired', 'theft'];

export type TabKey = 'overview' | 'receipts' | 'ledger' | 'team' | 'clara' | 'tills' | 'stock' | 'deliveries' | 'bills' | 'more';

/** Up to five tabs. A structure with only cash advances keeps the original Maison Relais layout. */
export function tabsFor(mods: Module[]): TabKey[] {
  const extra: TabKey[] = [];
  if (mods.includes('tills')) extra.push('tills');
  if (mods.includes('cod')) extra.push('deliveries');
  if (mods.includes('stock')) extra.push('stock');
  if (mods.includes('bills')) extra.push('bills');
  if (!extra.length) return ['overview', 'receipts', 'ledger', 'team', 'clara'];
  if (extra.length === 1) extra.push('receipts');
  return ['overview', extra[0], extra[1], 'ledger', 'more'];
}

/** Everything that did not fit in the tab bar, shown on the "More" screen. */
export function moreFor(mods: Module[]): TabKey[] {
  const shown = tabsFor(mods);
  return (['tills', 'deliveries', 'stock', 'bills', 'receipts', 'team', 'clara'] as TabKey[]).filter((k) => !shown.includes(k) && (
    k === 'tills' ? mods.includes('tills') : k === 'deliveries' ? mods.includes('cod') : k === 'stock' ? mods.includes('stock') : k === 'bills' ? mods.includes('bills') : true));
}

export const normType = (v?: string | null): BusinessType => (BUSINESS_TYPES.includes(v as BusinessType) ? (v as BusinessType) : 'childcare');
export const normModules = (v: unknown, type: BusinessType): Module[] => {
  const arr = Array.isArray(v) ? v.filter((m): m is Module => MODULES.includes(m as Module)) : [];
  return arr.length ? arr : DEFAULT_MODULES[type];
};

import { formatDate, formatMoney } from '../utils/format';

/** One value a change will write, as the person reads it before confirming. */
export interface ProposalLine {
  label: string;
  value: string;
}

/** Translates a key, or returns null when there is no such key. */
export type Lookup = (key: string, params?: Record<string, unknown>) => string | null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REFERENCE = /^\$(\d+)(?:\.[A-Za-z0-9_.]+)?$/;
const MONEY = new Set(['amount', 'unitPrice', 'cost']);
/** Plumbing, not something to check. `ignoreBlocks` is shown only when it is on, a currency when it is not the clinic's. */
const HIDDEN = new Set(['sortOrder', 'regionCode', 'practiceId']);
const plumbing = (k: string, v: unknown): boolean => HIDDEN.has(k) || (k === 'ignoreBlocks' && v !== true) || (k === 'currency' && v === 'MAD');

/** `insuranceNumber` → `INSURANCE_NUMBER`, as the translation files name it. */
export const fieldKey = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
const words = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
const empty = (v: unknown): boolean => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);

/** The exact values of one queued change, in words: names for ids, the clinic's dates and amounts. */
export function proposalLines(args: Record<string, unknown>, names: Record<string, string>, lang: string, t: Lookup): ProposalLine[] {
  const label = (name: string) => t(`ASSISTANT.FIELD.${fieldKey(name)}`) ?? words(name);

  const text = (name: string, v: unknown): string => {
    if (typeof v === 'boolean') return t(v ? 'COMMON.YES' : 'COMMON.NO') ?? String(v);
    if (typeof v === 'number') return MONEY.has(name) ? formatMoney(v, 'MAD', lang) : name.endsWith('Pct') ? `${v} %` : String(v);
    if (typeof v === 'string') {
      const step = v.match(REFERENCE);
      if (step) return t('ASSISTANT.FROM_STEP', { n: step[1] }) ?? v;
      if (UUID.test(v)) return names[v] ?? t('ASSISTANT.UNNAMED', { id: v.slice(0, 8) }) ?? v;
      if (name === 'preferredWeekdays') return weekdays(v, lang);
      if (/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v)) return formatDate(v, 'datetime', lang);
      if (/^\d{4}-\d\d-\d\d$/.test(v)) return formatDate(v, 'date', lang);
      if (/^\d\d:\d\d:00$/.test(v)) return v.slice(0, 5);
      return (/^[A-Z][A-Z0-9_]+$/.test(v) && t(`ASSISTANT.VALUE.${v}`)) || v;
    }
    if (Array.isArray(v)) return v.map(x => text(name, x)).join(name === 'lines' || name === 'allocations' ? '\n' : ', ');
    if (v && typeof v === 'object') return item(v as Record<string, unknown>);
    return '';
  };

  /** A quote or invoice line reads "2 × Scaling · 300,00 MAD"; any other object, field by field. */
  const item = (o: Record<string, unknown>): string => {
    const what = o['label'] ?? o['description'];
    const rest = Object.entries(o).filter(([k, v]) => !empty(v) && !plumbing(k, v));
    if (typeof what !== 'string' || typeof o['unitPrice'] !== 'number') {
      return rest.map(([k, v]) => `${label(k)} : ${text(k, v)}`).join(', ');
    }
    const others = rest.filter(([k, v]) => !['label', 'description', 'quantity', 'unitPrice'].includes(k) && !(k === 'discountPct' && v === 0));
    return [`${typeof o['quantity'] === 'number' ? o['quantity'] : 1} × ${what}`, text('unitPrice', o['unitPrice']),
      ...others.map(([k, v]) => `${label(k)} ${text(k, v)}`)].join(' · ');
  };

  return Object.entries(args)
    .filter(([k, v]) => !empty(v) && !plumbing(k, v))
    .map(([k, v]) => ({ label: label(k), value: text(k, v) }));
}

/** "1,3" → "Monday, Wednesday" in the person's language. */
function weekdays(v: string, lang: string): string {
  const days = v.split(',').map(d => Number(d.trim()));
  if (days.some(d => !(d >= 1 && d <= 7))) return v;
  // 1 January 2024 was a Monday.
  return days.map(d => new Date(Date.UTC(2024, 0, d)).toLocaleDateString(lang, { weekday: 'long', timeZone: 'UTC' })).join(', ');
}

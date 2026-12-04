// Pure money/date rules from CLONE_SPEC §3 and §8. No React, no storage.
import {
  addDays, addMonths, addWeeks, addYears, differenceInCalendarDays, startOfDay, startOfWeek,
} from 'date-fns';

export type Lang = 'en' | 'id';
export type TxType = 'expense' | 'income' | 'transfer' | 'adjustment';
export type Frequency = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'yearly';
export interface Range { start: Date; end: Date } // half-open [start, end)

// DM-1: base36 ms timestamp + 7 random base36 chars.
export function uid(): string {
  let r = '';
  for (let i = 0; i < 7; i++) r += Math.floor(Math.random() * 36).toString(36);
  return Date.now().toString(36) + r;
}

// DM-5: local calendar day.
export function dayKey(d: Date | string): string {
  const x = typeof d === 'string' ? new Date(d) : d;
  const m = String(x.getMonth() + 1).padStart(2, '0');
  const day = String(x.getDate()).padStart(2, '0');
  return `${x.getFullYear()}-${m}-${day}`;
}
export function parseDay(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// ---- Budget period (§8.6) ----
export const clampStartDay = (n: number) => Math.min(28, Math.max(1, Math.round(n || 1)));

export function periodContaining(date: Date, startDay: number): Range {
  const sd = clampStartDay(startDay);
  const y = date.getFullYear();
  const m = date.getMonth();
  const start = date.getDate() >= sd ? new Date(y, m, sd) : new Date(y, m - 1, sd);
  return { start, end: addMonths(start, 1) };
}

// BP-2: with start day > 15 the period labelled month M starts in M-1.
export function periodForMonth(monthDate: Date, startDay: number): Range {
  return periodContaining(new Date(monthDate.getFullYear(), monthDate.getMonth(), 15), startDay);
}

// The calendar month a period is "named" after.
export function periodMonth(r: Range, startDay: number): Date {
  const sd = clampStartDay(startDay);
  return sd > 15 ? addMonths(new Date(r.start.getFullYear(), r.start.getMonth(), 1), 1)
    : new Date(r.start.getFullYear(), r.start.getMonth(), 1);
}

// ---- Ranges (§8.7) ----
export const RANGE_KEYS = ['period', 'week', 'today', 'last7', 'last30', 'last60', 'last90', 'year', 'all'] as const;
export type RangeKey = (typeof RANGE_KEYS)[number];

export function rangeFor(key: RangeKey, startDay: number, now = new Date()): Range {
  const today = startOfDay(now);
  switch (key) {
    case 'period': return periodContaining(now, startDay);
    case 'week': { const s = startOfWeek(now, { weekStartsOn: 1 }); return { start: s, end: addDays(s, 7) }; }
    case 'today': return { start: today, end: addDays(today, 1) };
    case 'last7': return { start: addDays(today, -6), end: addDays(today, 1) };
    case 'last30': return { start: addDays(today, -29), end: addDays(today, 1) };
    case 'last60': return { start: addDays(today, -59), end: addDays(today, 1) };
    case 'last90': return { start: addDays(today, -89), end: addDays(today, 1) };
    case 'year': return { start: new Date(now.getFullYear(), 0, 1), end: new Date(now.getFullYear() + 1, 0, 1) };
    case 'all': return { start: new Date(0), end: new Date(8.64e15) };
  }
}

export function previousRange(r: Range): Range {
  const len = r.end.getTime() - r.start.getTime();
  return { start: new Date(r.start.getTime() - len), end: r.start };
}

export const inRange = (date: string | Date, r: Range) => {
  const t = new Date(date).getTime();
  return t >= r.start.getTime() && t < r.end.getTime();
};

export function rangeParams(r: Range) { return { from: dayKey(r.start), to: dayKey(addDays(r.end, -1)) }; }

// RG-3
export function bucketKind(r: Range): 'daily' | 'weekly' | 'monthly' {
  const days = differenceInCalendarDays(r.end, r.start);
  return days <= 7 ? 'daily' : days <= 93 ? 'weekly' : 'monthly';
}

// ---- Money math (§3.4, §3.9) ----
export interface TxLike { type: TxType; amount: number; walletId: string; toWalletId?: string; date: string; categoryId?: string; title?: string }

// WA-1
export function walletDelta(tx: TxLike, walletId: string): number {
  switch (tx.type) {
    case 'income':
    case 'adjustment': return tx.walletId === walletId ? tx.amount : 0;
    case 'expense': return tx.walletId === walletId ? -tx.amount : 0;
    case 'transfer':
      return (tx.walletId === walletId ? -tx.amount : 0) + (tx.toWalletId === walletId ? tx.amount : 0);
  }
}
export const walletBalance = (walletId: string, txs: TxLike[]) =>
  round2(txs.reduce((s, t) => s + walletDelta(t, walletId), 0));

export const round2 = (n: number) => Math.round(n * 100) / 100;

export function totals(txs: TxLike[]) {
  let income = 0; let expense = 0;
  for (const t of txs) {
    if (t.type === 'income') income += t.amount;
    else if (t.type === 'expense') expense += t.amount;
  }
  return { income, expense, net: income - expense };
}

export function categoryTotals(txs: TxLike[], kind: 'expense' | 'income' = 'expense') {
  const m = new Map<string, number>();
  for (const t of txs) if (t.type === kind) m.set(t.categoryId ?? '', (m.get(t.categoryId ?? '') ?? 0) + t.amount);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

// RG-4
export function pctChange(cur: number, prev: number): number {
  if (prev === 0) return cur === 0 ? 0 : 100;
  return ((cur - prev) / prev) * 100;
}

// RG-5
export function paceCompare(cur: number, prev: number): 'same' | 'more' | 'less' {
  if (prev === 0) return cur === 0 ? 'same' : 'more';
  const p = (cur - prev) / prev;
  return Math.abs(p) <= 0.05 ? 'same' : p > 0 ? 'more' : 'less';
}

// RG-6: 0 for zero days, 1-4 scaled against the 90th percentile.
export function heatLevels(values: number[]): number[] {
  const nz = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (!nz.length) return values.map(() => 0);
  const p90 = nz[Math.min(nz.length - 1, Math.floor(nz.length * 0.9))] || nz[nz.length - 1];
  return values.map((v) => (v <= 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((v / p90) * 4)))));
}

// BP-3
export function budgetPace(budget: number, spent: number, period: Range, now = new Date()) {
  const outside = !inRange(now, period);
  const daysLeft = outside ? 0 : Math.max(1, differenceInCalendarDays(period.end, startOfDay(now)));
  const left = budget - spent;
  return { budget, spent, left, daysLeft, perDay: daysLeft ? Math.max(0, left) / daysLeft : 0, over: spent > budget, outside };
}

// IV-1
export interface InvestmentLike { mode: 'auto' | 'manual'; quantity: number; currentPrice: number; avgBuyPrice: number; manualValue?: number; fees?: number }
export const investmentValue = (i: InvestmentLike) => (i.mode === 'manual' ? i.manualValue ?? 0 : i.quantity * i.currentPrice);
export const investmentCost = (i: InvestmentLike) => i.quantity * i.avgBuyPrice + (i.fees ?? 0);

// §3.7
export function nextOccurrence(dateIso: string, f: Frequency): string {
  const d = new Date(dateIso);
  const n = f === 'daily' ? addDays(d, 1) : f === 'weekly' ? addWeeks(d, 1) : f === 'biweekly' ? addWeeks(d, 2)
    : f === 'monthly' ? addMonths(d, 1) : f === 'bimonthly' ? addMonths(d, 2) : f === 'quarterly' ? addMonths(d, 3)
      : addYears(d, 1);
  return n.toISOString();
}

// ---- Formatting (§8.5) ----
const SYMBOLS: Record<string, string> = { IDR: 'Rp', USD: '$', EUR: '€', SGD: 'S$', JPY: '¥', GBP: '£', MYR: 'RM', AUD: 'A$' };
const ZERO_DEC = new Set(['IDR', 'JPY']);
export const currencySymbol = (c: string) => SYMBOLS[c] ?? c;

function groupDigits(intPart: string, sep: string) { return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, sep); }

export function formatNumber(n: number, lang: Lang, decimals: number): string {
  const [thou, dec] = lang === 'id' ? ['.', ','] : [',', '.'];
  const fixed = Math.abs(n).toFixed(decimals);
  const [i, f] = fixed.split('.');
  return (n < 0 ? '-' : '') + groupDigits(i, thou) + (f ? dec + f : '');
}

// FMT-1
export function formatMoney(amount: number, currency: string, lang: Lang, hide = false): string {
  const sym = currencySymbol(currency);
  if (hide) return `${sym} •••`;
  const decimals = ZERO_DEC.has(currency) || Number.isInteger(amount) ? 0 : 2;
  return `${sym} ${formatNumber(amount, lang, decimals)}`;
}

// FMT-2
export function formatShort(amount: number, lang: Lang): string {
  const a = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  const fmt = (v: number) => formatNumber(Math.round(v * 10) / 10, lang, Number.isInteger(Math.round(v * 10) / 10) ? 0 : 1);
  if (a >= 1e9) return sign + fmt(a / 1e9) + (lang === 'id' ? ' M' : 'b');
  if (a >= 1e6) return sign + fmt(a / 1e6) + (lang === 'id' ? ' jt' : 'm');
  if (a >= 1e3) return sign + fmt(a / 1e3) + (lang === 'id' ? ' rb' : 'k');
  return sign + formatNumber(a, lang, 0);
}

// FMT-3
export const formatPercent = (x: number) => (Number.isFinite(x) ? `${Math.round(x)}%` : '—');

// FMT-4: last separator is the decimal point only when followed by <= 2 digits.
export function parseAmountInput(raw: string): number {
  const s = raw.replace(/[^\d.,-]/g, '');
  if (!s) return 0;
  const neg = s.startsWith('-');
  const body = s.replace(/-/g, '');
  const lastSep = Math.max(body.lastIndexOf('.'), body.lastIndexOf(','));
  let n: number;
  if (lastSep >= 0 && body.length - lastSep - 1 <= 2 && body.length - lastSep - 1 > 0) {
    const intPart = body.slice(0, lastSep).replace(/[.,]/g, '');
    n = Number(`${intPart || '0'}.${body.slice(lastSep + 1)}`);
  } else {
    n = Number(body.replace(/[.,]/g, ''));
  }
  return Number.isFinite(n) ? (neg ? -n : n) : 0;
}

// FM-2: place key.
export const normalizeTitle = (s?: string) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

// SY-3: canonical JSON + cyrb53 (public-domain hash), base36. Client-only.
export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : canonical(x))).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
}
export function hash53(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed; let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
export const recordHash = (v: unknown) => hash53(canonical(v));

// CSV-I6
export function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

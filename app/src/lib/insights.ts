// Feature algorithms: Follow the money (§7.5), Subscriptions (§7.7), Wealth (§7.6), CSV (§9.1).
import { addMonths, addWeeks, addYears, differenceInCalendarDays, format } from 'date-fns';
import { dayKey, fnv1a, investmentValue, normalizeTitle, parseDay, walletBalance } from './core';
import type {
  AccountKind, Category, Cycle, Debt, Receivable, SubCategory, Subscription, Transaction, Wallet, WealthAccount, WealthSnapshot,
} from '../store/store';

// ---------- Follow the money ----------
export interface FlowLeaf { key: string; label: string; amount: number; txId?: string; rest?: number }
export interface FlowBranch { key: string; categoryId: string; label: string; amount: number; leaves: FlowLeaf[] }
export interface FlowTree { root: 'in' | 'out'; income: number; spent: number; leftOver: number; sources: FlowLeaf[]; branches: FlowBranch[] }

interface PlaceAgg { key: string; label: string; amount: number; newest: string; count: number }
function places(txs: Transaction[]): PlaceAgg[] {
  const m = new Map<string, PlaceAgg>();
  for (const t of txs) {
    const key = normalizeTitle(t.title);
    const p = m.get(key) ?? { key, label: t.title?.trim() ?? '', amount: 0, newest: '', count: 0 };
    p.amount += t.amount; p.count += 1;
    if (t.date > p.newest) { p.newest = t.date; p.label = t.title?.trim() ?? ''; } // newest title wins
    m.set(key, p);
  }
  return [...m.values()].sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label));
}

// Keep up to `max` items with share >= minShare; one overflow item stays as itself (FM-1).
function capItems<T extends { amount: number }>(items: T[], total: number, max: number, minShare: number): { kept: T[]; rest: T[] } {
  const kept: T[] = []; const rest: T[] = [];
  for (const it of items) (kept.length < max && total > 0 && it.amount / total >= minShare ? kept : rest).push(it);
  if (rest.length === 1) { kept.push(rest[0]); rest.length = 0; }
  return { kept, rest };
}

function leavesFor(txs: Transaction[], total: number, maxLeaves: number, minShare: number): FlowLeaf[] {
  const ps = places(txs);
  const { kept, rest } = capItems(ps, total, maxLeaves, minShare);
  const leaves: FlowLeaf[] = kept.map((p) => ({ key: p.key || '_noname', label: p.label, amount: p.amount }));
  if (rest.length) leaves.push({ key: '_rest', label: '', amount: rest.reduce((a, p) => a + p.amount, 0), rest: rest.length });
  return leaves;
}

export function moneyFlow(txs: Transaction[], opts: { includeIncome: boolean; maxBranches?: number; minBranchShare?: number; maxLeaves?: number; minLeafShare?: number; maxSources?: number }): FlowTree {
  const { includeIncome, maxBranches = 7, minBranchShare = 0.03, maxLeaves = 3, minLeafShare = 0.08, maxSources = 4 } = opts;
  const expenses = txs.filter((t) => t.type === 'expense');
  const incomes = includeIncome ? txs.filter((t) => t.type === 'income') : [];
  const spent = expenses.reduce((a, t) => a + t.amount, 0);
  const income = incomes.reduce((a, t) => a + t.amount, 0);

  const byCat = new Map<string, Transaction[]>();
  for (const t of expenses) { const k = t.categoryId ?? ''; byCat.set(k, [...(byCat.get(k) ?? []), t]); }
  const cats = [...byCat.entries()].map(([categoryId, list]) => ({ categoryId, list, amount: list.reduce((a, t) => a + t.amount, 0) }))
    .sort((a, b) => b.amount - a.amount);
  const { kept, rest } = capItems(cats, spent, maxBranches, minBranchShare);
  const branches: FlowBranch[] = kept.map((c) => ({ key: c.categoryId || '_uncat', categoryId: c.categoryId, label: '', amount: c.amount, leaves: leavesFor(c.list, c.amount, maxLeaves, minLeafShare) }));
  if (rest.length) {
    const list = rest.flatMap((c) => c.list); const amount = rest.reduce((a, c) => a + c.amount, 0);
    branches.push({ key: 'other', categoryId: 'other', label: '', amount, leaves: leavesFor(list, amount, maxLeaves, minLeafShare) });
  }

  const sources: FlowLeaf[] = [];
  if (includeIncome) { // FM-3
    const byInc = new Map<string, number>();
    for (const t of incomes) byInc.set(t.categoryId ?? '', (byInc.get(t.categoryId ?? '') ?? 0) + t.amount);
    const inc = [...byInc.entries()].map(([k, amount]) => ({ key: k || '_uncat', label: '', amount })).sort((a, b) => b.amount - a.amount);
    sources.push(...inc.slice(0, maxSources));
    const other = inc.slice(maxSources).reduce((a, x) => a + x.amount, 0);
    if (other > 0) sources.push({ key: '_otherIncome', label: '', amount: other });
    if (spent > income) sources.push({ key: '_savings', label: '', amount: spent - income });
  }
  const root = includeIncome && income >= spent && income > 0 ? 'in' : 'out'; // FM-4
  return { root, income, spent, leftOver: includeIncome ? income - spent : 0, sources, branches };
}

// FM-7: drill into one category; branches = places, leaves = transactions.
export function focusFlow(txs: Transaction[], opts: { maxBranches?: number; minShare?: number; maxLeaves?: number; leafShare?: number } = {}) {
  const { maxBranches = 6, minShare = 0.04, maxLeaves = 3, leafShare = 0.05 } = opts;
  const total = txs.reduce((a, t) => a + t.amount, 0);
  const byPlace = new Map<string, Transaction[]>();
  for (const t of txs) { const k = normalizeTitle(t.title); byPlace.set(k, [...(byPlace.get(k) ?? []), t]); }
  const ps = places(txs).map((p) => ({ ...p, list: byPlace.get(p.key) ?? [] }));
  const { kept, rest } = capItems(ps, total, maxBranches, minShare);
  const toBranch = (key: string, label: string, list: Transaction[]): FlowBranch => {
    const amount = list.reduce((a, t) => a + t.amount, 0);
    const sorted = [...list].sort((a, b) => b.amount - a.amount);
    const keptTx = sorted.filter((t, i) => i < maxLeaves && amount > 0 && t.amount / amount >= leafShare);
    const restTx = sorted.filter((t) => !keptTx.includes(t));
    const leaves: FlowLeaf[] = keptTx.map((t) => ({ key: t.id, txId: t.id, label: `${format(new Date(t.date), 'd MMM')}${t.note ? ` · ${t.note}` : ''}`, amount: t.amount }));
    if (restTx.length) leaves.push({ key: '_rest', label: '', amount: restTx.reduce((a, t) => a + t.amount, 0), rest: restTx.length });
    return { key, categoryId: '', label, amount, leaves };
  };
  const branches = kept.map((p) => toBranch(p.key || '_noname', p.label, p.list));
  if (rest.length) branches.push(toBranch('_restPlaces', '', rest.flatMap((p) => p.list)));
  return { total, branches, restPlaces: rest.length };
}

export const topPlaces = (txs: Transaction[], n = 8) => places(txs.filter((t) => t.type === 'expense')).slice(0, n);
export const biggestExpenses = (txs: Transaction[], n = 5) => txs.filter((t) => t.type === 'expense').sort((a, b) => b.amount - a.amount).slice(0, n);

// ---------- Subscriptions ----------
export function perMonth(s: Pick<Subscription, 'amount' | 'cycle'>): number { // SU-1
  switch (s.cycle) {
    case 'weekly': return (s.amount * 52) / 12;
    case 'monthly': return s.amount;
    case 'quarterly': return s.amount / 3;
    case 'yearly': return s.amount / 12;
  }
}
const step = (d: Date, c: Cycle, n: number) => (c === 'weekly' ? addWeeks(d, n) : c === 'monthly' ? addMonths(d, n) : c === 'quarterly' ? addMonths(d, 3 * n) : addYears(d, n));

// SU-3: bill dates from anchor stepping by cycle, never before since/anchor.
export function billsBetween(s: Subscription, from: Date, to: Date): string[] {
  const anchor = parseDay(s.anchor);
  const floor = s.since && s.since > s.anchor ? parseDay(s.since) : anchor;
  const out: string[] = [];
  let n = 0;
  // Walk forward from anchor (anchor is the first bill).
  for (let d = anchor; d < to && n < 2000; n++, d = step(anchor, s.cycle, n)) {
    if (d >= from && d >= floor) out.push(dayKey(d));
  }
  return out;
}
export function nextBill(s: Subscription, now = new Date()): string | undefined {
  const today = parseDay(dayKey(now));
  return billsBetween(s, today, addYears(today, 2))[0];
}
export function subscriptionSummary(subs: Subscription[], now = new Date()) { // SU-2
  const active = subs.filter((s) => s.active);
  const monthly = Math.round(active.reduce((a, s) => a + perMonth(s), 0));
  const next = active.map((s) => ({ s, date: nextBill(s, now) })).filter((x) => x.date)
    .sort((a, b) => a.date!.localeCompare(b.date!) || b.s.amount - a.s.amount)[0];
  return { count: active.length, monthly, yearly: Math.round(monthly * 12), next };
}

// Catalog authored for this clone (names + aliases only; no third-party logos).
export interface Service { id: string; name: string; category: SubCategory; aliases: string[]; /** Typical IDR price per cycle, prefilled in the add form. */ price?: number }
export const SERVICES: Service[] = [
  { id: 'netflix', name: 'Netflix', category: 'streaming', aliases: ['netflix'], price: 120000 },
  { id: 'spotify', name: 'Spotify', category: 'music', aliases: ['spotify'], price: 59900 },
  { id: 'youtube', name: 'YouTube Premium', category: 'streaming', aliases: ['youtube premium', 'youtube'], price: 69000 },
  { id: 'disney', name: 'Disney+ Hotstar', category: 'streaming', aliases: ['disney', 'hotstar', 'disney+'], price: 65000 },
  { id: 'icloud', name: 'iCloud+', category: 'storage', aliases: ['icloud', 'apple.com/bill'], price: 15000 },
  { id: 'vidio', name: 'Vidio', category: 'streaming', aliases: ['vidio'], price: 49000 },
  { id: 'viu', name: 'Viu', category: 'streaming', aliases: ['viu'], price: 30000 },
  { id: 'primevideo', name: 'Prime Video', category: 'streaming', aliases: ['prime video', 'amazon prime'] },
  { id: 'appletv', name: 'Apple TV+', category: 'streaming', aliases: ['apple tv'] },
  { id: 'applemusic', name: 'Apple Music', category: 'music', aliases: ['apple music'] },
  { id: 'googleone', name: 'Google One', category: 'storage', aliases: ['google one', 'google storage'], price: 32000 },
  { id: 'chatgpt', name: 'ChatGPT Plus', category: 'ai', aliases: ['chatgpt', 'openai'], price: 366000 },
  { id: 'claude', name: 'Claude', category: 'ai', aliases: ['claude', 'anthropic'] },
  { id: 'canva', name: 'Canva', category: 'productivity', aliases: ['canva'], price: 95000 },
  { id: 'notion', name: 'Notion', category: 'productivity', aliases: ['notion'] },
  { id: 'github', name: 'GitHub', category: 'developer', aliases: ['github'] },
  { id: 'nordvpn', name: 'NordVPN', category: 'security', aliases: ['nordvpn'] },
  { id: 'xbox', name: 'Xbox Game Pass', category: 'gaming', aliases: ['game pass', 'xbox'] },
  { id: 'duolingo', name: 'Duolingo', category: 'learning', aliases: ['duolingo'] },
  { id: 'gym', name: 'Gym membership', category: 'health', aliases: ['gym', 'fitness'] },
  { id: 'pln', name: 'Electricity (PLN)', category: 'utilities', aliases: ['pln', 'listrik', 'token listrik'], price: 300000 },
  { id: 'indihome', name: 'Internet', category: 'utilities', aliases: ['indihome', 'biznet', 'first media', 'internet'], price: 350000 },
  { id: 'telkomsel', name: 'Phone plan', category: 'utilities', aliases: ['telkomsel', 'xl', 'indosat', 'pulsa', 'paket data'], price: 100000 },
];

// SU-5 matching tiers: exact alias > alias prefix > first word > long phrase.
export function matchService(title: string): { service: Service; strong: boolean } | undefined {
  const t = normalizeTitle(title); if (!t) return;
  for (const s of SERVICES) if (s.aliases.includes(t)) return { service: s, strong: true };
  for (const s of SERVICES) if (s.aliases.some((a) => t.startsWith(a))) return { service: s, strong: false };
  const first = t.split(' ')[0];
  for (const s of SERVICES) if (s.aliases.some((a) => a.split(' ')[0] === first && first.length >= 4)) return { service: s, strong: false };
  for (const s of SERVICES) if (s.aliases.some((a) => a.length >= 6 && t.includes(a))) return { service: s, strong: false };
}

export interface Suggestion { key: string; service?: Service; name: string; amount: number; cycle: Cycle; anchor: string; count: number; category: SubCategory }
export function detectSubscriptions(txs: Transaction[], existing: Subscription[], hidden: Record<string, boolean>, now = new Date()): Suggestion[] {
  const since = new Date(now.getTime() - 400 * 864e5); const recent = new Date(now.getTime() - 60 * 864e5);
  const groups = new Map<string, { service?: Service; strong: boolean; list: Transaction[] }>();
  for (const t of txs) {
    if (t.type !== 'expense' || new Date(t.date) < since) continue;
    const m = matchService(t.title ?? '');
    if (!m) continue;
    const g = groups.get(m.service.id) ?? { service: m.service, strong: false, list: [] };
    g.list.push(t); if (m.strong && new Date(t.date) >= recent) g.strong = true;
    groups.set(m.service.id, g);
  }
  const taken = new Set(existing.map((s) => s.service ?? normalizeTitle(s.name)));
  const out: Suggestion[] = [];
  for (const [key, g] of groups) {
    if (taken.has(key) || hidden[key]) continue;
    const days = [...new Set(g.list.map((t) => dayKey(t.date)))].sort();
    if (days.length < 2 && !g.strong) continue;
    const gaps = days.slice(1).map((d, i) => differenceInCalendarDays(parseDay(d), parseDay(days[i])));
    const med = gaps.length ? [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : 30;
    const cycle: Cycle = med <= 10 ? 'weekly' : med <= 45 ? 'monthly' : med <= 120 ? 'quarterly' : 'yearly';
    const latest = [...g.list].sort((a, b) => b.date.localeCompare(a.date))[0];
    out.push({ key, service: g.service, name: g.service?.name ?? latest.title ?? '', amount: latest.amount, cycle, anchor: dayKey(latest.date), count: g.list.length, category: g.service?.category ?? 'other' });
  }
  return out.sort((a, b) => b.count - a.count);
}

// SU-7
export function defaultSubCategoryId(categories: Category[], service?: Service): string | undefined {
  const exp = categories.filter((c) => c.kind === 'expense');
  const sub = exp.find((c) => /langganan|subscri/i.test(c.name));
  if (sub) return sub.id;
  if (service && ['streaming', 'music', 'gaming'].includes(service.category)) return exp.find((c) => /hiburan|entertain/i.test(c.name))?.id;
  if (service?.category === 'utilities') return exp.find((c) => /tagihan|bill/i.test(c.name))?.id;
}

// ---------- Wealth ----------
export const ASSET_CLASSES = ['cash', 'invest', 'crypto', 'gold', 'property', 'goods', 'collectibles', 'pension', 'other'] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];
export const KIND_CLASS: Record<AccountKind, AssetClass> = {
  bank: 'cash', ewallet: 'cash', deposit: 'cash', broker: 'invest', fund: 'invest', bonds: 'invest',
  crypto_exchange: 'crypto', crypto_wallet: 'crypto', gold: 'gold', pension: 'pension', property: 'property', other: 'other',
};
export const ACCOUNT_KINDS = Object.keys(KIND_CLASS) as AccountKind[];

export interface WealthInput { wallets: Wallet[]; txs: Transaction[]; accounts: WealthAccount[]; receivables: Receivable[]; debts: Debt[] }

export function walletCashAndCards(wallets: Wallet[], txs: Transaction[]) {
  let cash = 0; let cards = 0;
  for (const w of wallets) {
    const b = walletBalance(w.id, txs);
    if (w.type === 'credit') cards += Math.max(0, -b); else cash += b;
  }
  return { cash, cards };
}

export function netWorthBreakdown(inp: WealthInput) { // WE-1
  const byClass = Object.fromEntries(ASSET_CLASSES.map((c) => [c, 0])) as Record<AssetClass, number>;
  const { cash, cards } = walletCashAndCards(inp.wallets, inp.txs);
  byClass.cash += cash;
  for (const a of inp.accounts) if (!a.archived) byClass[KIND_CLASS[a.kind] ?? 'other'] += a.balance;
  const receivables = inp.receivables.reduce((s, r) => s + (r.status === 'paid' ? 0 : Math.max(r.amount - r.paid, 0)), 0);
  const debts = inp.debts.reduce((s, d) => s + d.outstanding, 0) + cards;
  const assets = ASSET_CLASSES.reduce((s, c) => s + byClass[c], 0) + receivables;
  return { byClass, receivables, debts, cards, assets, total: assets - debts };
}
void investmentValue;

// WE-5
export function snapshotValueAt(snaps: WealthSnapshot[], accountId: string, date: string): number {
  let best: WealthSnapshot | undefined;
  for (const s of snaps) if (s.accountId === accountId && s.date <= date && (!best || s.date > best.date)) best = s;
  return best?.value ?? 0;
}

// WE-3..WE-6: daily series of net worth, down-sampled to <= 90 points.
export function wealthSeries(inp: WealthInput & { snapshots: WealthSnapshot[] }, days: number | 'all', now = new Date()) {
  const firstDates = [...inp.snapshots.map((s) => s.date), ...inp.txs.map((t) => dayKey(t.date))].sort();
  const today = parseDay(dayKey(now));
  const start = days === 'all' ? (firstDates[0] ? parseDay(firstDates[0]) : today) : new Date(today.getTime() - (days - 1) * 864e5);
  const total = Math.max(1, differenceInCalendarDays(today, start) + 1);
  const stepDays = Math.max(1, Math.ceil(total / 90));
  const live = inp.accounts.filter((a) => !a.archived);
  const debts = inp.debts.reduce((s, d) => s + d.outstanding, 0);
  const points: Array<{ date: string; value: number }> = [];
  for (let i = 0; i < total; i += stepDays) {
    const d = new Date(start.getTime() + i * 864e5); const key = dayKey(d);
    const end = new Date(d.getTime() + 864e5);
    const txs = inp.txs.filter((t) => new Date(t.date) < end);
    const { cash, cards } = walletCashAndCards(inp.wallets, txs);
    const acc = live.reduce((s, a) => s + snapshotValueAt(inp.snapshots, a.id, key), 0);
    points.push({ date: key, value: cash + acc - cards - debts });
  }
  const last = dayKey(today);
  if (points[points.length - 1]?.date !== last) points.push({ date: last, value: netWorthBreakdown(inp).total });
  return points;
}

export const isStale = (a: WealthAccount, now = new Date()) => differenceInCalendarDays(now, parseDay(a.balanceAt)) > 30; // WE-7

// ---------- CSV (§9.1) ----------
export const TEMPLATE_COLUMNS = ['date', 'type', 'merchant', 'amount', 'currency', 'category', 'payment_method', 'recurrence', 'tag', 'notes', 'wallet_source', 'reference', 'subcategory'] as const;

const q = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export function exportCsv(txs: Transaction[], ctx: { currency: string; categoryName: (id?: string) => string; walletName: (id: string) => string }): string {
  const rows = txs.filter((t) => t.type !== 'transfer').sort((a, b) => a.date.localeCompare(b.date)).map((t) => [
    format(new Date(t.date), 'yyyy-MM-dd HH:mm'), t.type, t.title ?? '', String(t.amount), ctx.currency, ctx.categoryName(t.categoryId),
    '', t.recurringId ? 'recurring' : '', '', t.note ?? '', ctx.walletName(t.walletId), t.id, '',
  ]);
  return '﻿' + [TEMPLATE_COLUMNS.join(','), ...rows.map((r) => r.map(q).join(','))].join('\r\n');
}

export function sniffDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).slice(0, 5).join('\n');
  const counts = [',', ';', '\t'].map((d) => [d, lines.split(d).length - 1] as const);
  return counts.sort((a, b) => b[1] - a[1])[0][1] > 0 ? counts[0][0] : ',';
}

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, ''); const d = sniffDelimiter(src);
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let inQ = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') inQ = false; else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === d) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

// CSV-I4
export function readAmount(raw: string): number {
  let s = raw.trim(); let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.startsWith('-')) { neg = true; s = s.slice(1); }
  if (/\s*D(B)?$/i.test(s)) { neg = true; s = s.replace(/\s*D(B)?$/i, ''); }
  s = s.replace(/[^\d.,]/g, '');
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  const n = last >= 0 && s.length - last - 1 <= 2 ? Number(s.slice(0, last).replace(/[.,]/g, '') + '.' + s.slice(last + 1)) : Number(s.replace(/[.,]/g, ''));
  return (neg ? -1 : 1) * (Number.isFinite(n) ? n : 0);
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, mei: 4, jun: 5, jul: 6, aug: 7, agu: 7, agt: 7, sep: 8, oct: 9, okt: 9, nov: 10, dec: 11, des: 11 };
// CSV-I5
export function readDate(raw: string): { date: Date; hasTime: boolean } | undefined {
  const s = raw.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return { date: new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)), hasTime: !!m[4] };
  m = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (m) return { date: new Date(+m[1], +m[2] - 1, +m[3]), hasTime: false };
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (m) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return { date: new Date(y, +m[2] - 1, +m[1], +(m[4] ?? 0), +(m[5] ?? 0)), hasTime: !!m[4] }; }
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/);
  if (m && MONTHS[m[2].toLowerCase()] !== undefined) return { date: new Date(+m[3], MONTHS[m[2].toLowerCase()], +m[1]), hasTime: false };
}

export interface CsvRow { date: string; hasTime: boolean; type: 'expense' | 'income' | 'adjustment'; title: string; amount: number; category: string; wallet: string; notes: string; reference: string; externalRef: string }

export function csvRows(text: string): { rows: CsvRow[]; skipped: number } {
  const table = parseCsv(text); if (!table.length) return { rows: [], skipped: 0 };
  const alias: Record<string, string> = { title: 'merchant', wallet: 'wallet_source', note: 'notes' };
  const header = table[0].map((h) => { const k = h.trim().toLowerCase(); return alias[k] ?? k; });
  const col = (r: string[], k: string) => (header.indexOf(k) >= 0 ? (r[header.indexOf(k)] ?? '').trim() : '');
  const seen = new Map<string, number>(); const rows: CsvRow[] = []; let skipped = 0;
  for (const r of table.slice(1)) {
    const typeRaw = col(r, 'type').toLowerCase();
    if (typeRaw.startsWith('trans')) { skipped++; continue; } // CSV-I3
    const type = typeRaw.startsWith('inc') || typeRaw === 'pemasukan' ? 'income' : typeRaw.startsWith('adj') ? 'adjustment' : 'expense';
    const d = readDate(col(r, 'date')); const amt = readAmount(col(r, 'amount'));
    if (!d || !amt) { skipped++; continue; }
    const base = [dayKey(d.date), type, Math.abs(amt), col(r, 'merchant'), col(r, 'wallet_source'), col(r, 'reference')].join('|');
    const occ = seen.get(base) ?? 0; seen.set(base, occ + 1);
    const key = `${base}|${occ}`;
    rows.push({ date: d.date.toISOString(), hasTime: d.hasTime, type, title: col(r, 'merchant'), amount: Math.abs(amt), category: col(r, 'category'), wallet: col(r, 'wallet_source'), notes: col(r, 'notes'), reference: col(r, 'reference'), externalRef: `csv:${fnv1a(key).toString(36)}:${key.length.toString(36)}` });
  }
  return { rows, skipped };
}

// CSV-I6 duplicate check against existing transactions.
export function isDuplicate(row: CsvRow, existing: Transaction[], walletId: string): boolean {
  return existing.some((t) => t.externalRef === row.externalRef || (row.reference && t.id === row.reference)
    || (t.type === row.type && t.walletId === walletId && t.amount === row.amount && normalizeTitle(t.title) === normalizeTitle(row.title)
      && (row.hasTime ? t.date.slice(0, 16) === row.date.slice(0, 16) : dayKey(t.date) === dayKey(row.date))));
}

// Local-first store (ARC-1). Persisted to localStorage; sync layer reads/writes it.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AddWay, Appearance } from '../lib/settingsModel';
import {
  Frequency, Lang, TxType, clampStartDay, dayKey, nextOccurrence, periodContaining, inRange, round2, uid, walletBalance,
} from '../lib/core';

export type TrackingMode = 'expense' | 'cashflow';
export type WalletType = 'cash' | 'bank' | 'ewallet' | 'credit';
export type Cycle = 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export type TxSource = 'manual' | 'voice' | 'scan' | 'gmail' | 'notification' | 'import' | 'chat' | 'recurring' | 'shortcut' | 'island' | 'goal';
export type AccountKind = 'bank' | 'ewallet' | 'deposit' | 'broker' | 'fund' | 'bonds' | 'crypto_exchange' | 'crypto_wallet' | 'gold' | 'pension' | 'property' | 'other';
export const SUB_CATEGORIES = ['streaming', 'music', 'ai', 'productivity', 'developer', 'storage', 'security', 'gaming', 'learning', 'health', 'utilities', 'social', 'finance', 'travel', 'other'] as const;
export type SubCategory = (typeof SUB_CATEGORIES)[number];

interface Rec { id: string; createdAt: string; updatedAt: string }
interface SpaceRec extends Rec { spaceId: string }

// Who records new transactions (household attribution). Kept in step with the signed-in user by sync.ts.
let recorder: string | undefined;
export const setRecorder = (id: string | undefined) => { recorder = id; };
const by = (): { createdBy?: string } => (recorder ? { createdBy: recorder } : {});
export interface Space extends Rec { name: string; emoji: string; currency: string; trackingMode: TrackingMode; features: Record<string, boolean>; sample?: boolean;
  /** Day close ritual (oyenza /day/:date): dayKey → ISO time the day was closed. */
  closedDays?: Record<string, string> }
export interface Wallet extends SpaceRec { name: string; type: WalletType; emoji: string; color: string; currency?: string; favorite?: boolean; archived?: boolean }
export interface Category extends SpaceRec { kind: 'expense' | 'income'; name: string; emoji: string; color: string; budget?: number }
export interface Transaction extends SpaceRec {
  type: TxType; amount: number; title?: string; categoryId?: string; walletId: string; toWalletId?: string; toDebtId?: string;
  note?: string; date: string; source: TxSource; externalRef?: string; importId?: string; recurringId?: string;
  /** Set when the user confirmed the category is right (day review / "Looks right"). */
  checkedAt?: string;
  /** Auth user id of whoever recorded it (household attribution). Absent for entries made while signed out. */
  createdBy?: string;
}
export interface Recurring extends SpaceRec { type: TxType; amount: number; walletId: string; categoryId?: string; title: string; frequency: Frequency; startDate: string; nextDate: string; active: boolean; anchor?: string }
export interface Subscription extends SpaceRec { name: string; service?: string; amount: number; cycle: Cycle; anchor: string; since?: string; category: SubCategory; notes?: string; active: boolean; recurringId?: string | null }
export interface WealthAccount extends SpaceRec { name: string; kind: AccountKind; institution?: string; balance: number; balanceAt: string; archived: boolean }
export interface WealthSnapshot extends SpaceRec { accountId: string; date: string; value: number }
export interface Receivable extends SpaceRec { name: string; amount: number; paid: number; status: 'unpaid' | 'partial' | 'paid'; dueDate?: string }
export interface Debt extends SpaceRec { type: 'loan' | 'credit_card' | 'paylater' | 'other'; name: string; outstanding: number; dueDate?: string }
export interface ImportBatch extends SpaceRec { source: string; fileName: string; kind: 'csv'; totals: { count: number }; from?: string; to?: string; skipped: number; undoneAt?: string }
export interface Notice { id: string; title: string; body: string; at: string; read: boolean }

export interface Settings {
  language: Lang; budgetStartDay: number; tagsEnabled: boolean; subcategoriesEnabled: boolean; hideAmounts: boolean;
  cloudSync: boolean; onboarded: boolean; seenTips: Record<string, boolean>; profileName: string; glanceView: string;
  hiddenSuggestions: Record<string, boolean>; updatedAt: string;
  // Device-local (§10.2). Optional: stores saved before these existed lack them (see settingsModel.appearanceOf).
  appearance?: Appearance; addWay?: AddWay;
}

export const SYNCED_COLLECTIONS = ['spaces', 'wallets', 'categories', 'transactions', 'recurring', 'subscriptions', 'wealthAccounts', 'wealthSnapshots', 'receivables', 'debts', 'imports'] as const;
export type Collection = (typeof SYNCED_COLLECTIONS)[number];
// §10.2 subset that exists in this clone.
export const SYNCED_SETTINGS = ['profileName', 'language', 'budgetStartDay', 'tagsEnabled', 'subcategoriesEnabled'] as const;

export interface Data {
  spaces: Space[]; wallets: Wallet[]; categories: Category[]; transactions: Transaction[]; recurring: Recurring[];
  subscriptions: Subscription[]; wealthAccounts: WealthAccount[]; wealthSnapshots: WealthSnapshot[];
  receivables: Receivable[]; debts: Debt[]; imports: ImportBatch[];
  notifications: Notice[]; settings: Settings; activeSpaceId: string | null;
}

const now = () => new Date().toISOString();
const deviceLang = (): Lang => (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('id') ? 'id' : 'en');

export const DEFAULT_SETTINGS = (): Settings => ({
  language: deviceLang(), budgetStartDay: 1, tagsEnabled: false, subcategoriesEnabled: false, hideAmounts: false,
  cloudSync: false, onboarded: false, seenTips: {}, profileName: '', glanceView: 'categories', hiddenSuggestions: {}, updatedAt: now(),
  appearance: 'light', // §10.1
});

// §3.4
export const WALLET_DEFAULTS: Record<WalletType, { emoji: string; color: string }> = {
  cash: { emoji: '💵', color: '#22C55E' }, bank: { emoji: '🏦', color: '#3B82F6' },
  ewallet: { emoji: '📱', color: '#0EA5E9' }, credit: { emoji: '💳', color: '#F97316' },
};

// §3.6 starter set (emoji chosen for this clone).
const STARTER: Array<[Category['kind'], string, string, string, string]> = [
  ['expense', 'Food & Drink', 'Makan & Minum', '#0EA5E9', '🍜'], ['expense', 'Coffee', 'Kopi', '#B07A4F', '☕'],
  ['expense', 'Transport', 'Transportasi', '#6366F1', '🚌'], ['expense', 'Groceries', 'Belanja Harian', '#14B8A6', '🛒'],
  ['expense', 'Bills & Utilities', 'Tagihan', '#A78BFA', '🧾'], ['expense', 'Shopping', 'Belanja', '#EC4899', '🛍️'],
  ['expense', 'Health', 'Kesehatan', '#F2555A', '💊'], ['expense', 'Entertainment', 'Hiburan', '#8B5CF6', '🎬'],
  ['expense', 'Education', 'Pendidikan', '#F59E0B', '📚'], ['expense', 'Housing', 'Tempat Tinggal', '#3B82F6', '🏠'],
  ['income', 'Salary', 'Gaji', '#22C55E', '💼'], ['income', 'Freelance', 'Freelance', '#14B8A6', '🧑‍💻'],
  ['income', 'Gift', 'Hadiah', '#EC4899', '🎁'], ['income', 'Investment', 'Investasi', '#3B82F6', '📈'],
  ['income', 'Other Income', 'Pemasukan Lain', '#A1A1AA', '➕'],
];

export function starterCategories(spaceId: string, lang: Lang): Category[] {
  const t = now();
  return STARTER.map(([kind, en, id, color, emoji]) => ({ id: uid(), spaceId, createdAt: t, updatedAt: t, kind, name: lang === 'id' ? id : en, emoji, color }));
}

export function freshData(): Data {
  const settings = DEFAULT_SETTINGS();
  const t = now();
  const space: Space = { id: uid(), name: settings.language === 'id' ? 'Pribadi' : 'Personal', emoji: '🐱', currency: 'IDR', trackingMode: 'cashflow', features: { arus: true, langganan: true, kekayaan: false }, createdAt: t, updatedAt: t };
  const wallet: Wallet = { id: uid(), spaceId: space.id, name: settings.language === 'id' ? 'Tunai' : 'Cash', type: 'cash', ...WALLET_DEFAULTS.cash, createdAt: t, updatedAt: t };
  return {
    spaces: [space], wallets: [wallet], categories: starterCategories(space.id, settings.language), transactions: [], recurring: [],
    subscriptions: [], wealthAccounts: [], wealthSnapshots: [], receivables: [], debts: [], imports: [], notifications: [],
    settings, activeSpaceId: space.id,
  };
}

// FG-1 defaults (U-13).
export const FEATURE_DEFAULTS: Record<string, boolean> = { arus: true, langganan: true, kekayaan: false };
export const isOn = (space: Space | undefined, id: string) => !!space && (space.features[id] ?? FEATURE_DEFAULTS[id] ?? false);

type Undo = () => void;
export interface Actions {
  createSpace(fields: Pick<Space, 'name' | 'emoji' | 'currency' | 'trackingMode'>, starter?: boolean): string;
  updateSpace(id: string, patch: Partial<Space>): void;
  setActiveSpace(id: string): void;
  deleteSpace(id: string): void;
  setFeature(id: string, on: boolean): void;
  addWallet(w: Pick<Wallet, 'name' | 'type'> & Partial<Wallet>, opening?: number): string;
  updateWallet(id: string, patch: Partial<Wallet>): void;
  deleteWallet(id: string): void;
  reconcileWallet(id: string, actual: number, lang: Lang): void;
  addCategory(c: Pick<Category, 'kind' | 'name' | 'emoji' | 'color'> & Partial<Category>): string;
  updateCategory(id: string, patch: Partial<Category>): void;
  deleteCategory(id: string): void;
  addTransaction(tx: Omit<Transaction, keyof SpaceRec | 'source'> & { source?: TxSource }): string;
  updateTransaction(id: string, patch: Partial<Transaction>): void;
  deleteTransactions(ids: string[]): Undo;
  addRecurring(r: Omit<Recurring, keyof SpaceRec>): string;
  updateRecurring(id: string, patch: Partial<Recurring>): void;
  runRecurring(): number;
  addSubscription(s: Omit<Subscription, keyof SpaceRec>, log?: { walletId: string; categoryId?: string }): string;
  updateSubscription(id: string, patch: Partial<Subscription>, log?: { walletId: string; categoryId?: string } | null): void;
  deleteSubscription(id: string): void;
  addWealthAccount(a: Omit<WealthAccount, keyof SpaceRec | 'archived'>): string;
  updateWealthAccount(id: string, patch: Partial<WealthAccount>): void;
  recordBalance(accountId: string, value: number, date: string): void;
  deleteSnapshot(id: string): void;
  addReceivable(r: Omit<Receivable, keyof SpaceRec>): void;
  addDebt(d: Omit<Debt, keyof SpaceRec>): void;
  payDebt(debtId: string, walletId: string, amount: number): void;
  importTransactions(rows: Array<Omit<Transaction, keyof SpaceRec | 'source' | 'importId'>>, meta: { fileName: string; skipped: number }): string;
  undoImport(id: string): void;
  pushNotification(title: string, body: string): void;
  markAllRead(): void;
  updateSettings(patch: Partial<Settings>): void;
  markTipSeen(key: string): void;
  applyRemote(collection: Collection | 'settings', id: string, data: unknown | null): void;
  replaceAll(d: Partial<Data>): void;
  resetAll(): void;
}

export type State = Data & Actions;

export const useStore = create<State>()(persist((set, get) => {
  const sid = () => get().activeSpaceId ?? get().spaces[0]?.id ?? '';
  const stamp = <T extends object>(o: T) => ({ ...o, updatedAt: now() });
  const patchIn = <K extends Collection>(k: K, id: string, patch: object) =>
    set((s) => ({ [k]: (s[k] as Rec[]).map((r) => (r.id === id ? stamp({ ...r, ...patch }) : r)) } as Partial<Data>));

  // BP-4: 80% / 100% budget alerts, de-duplicated via seenTips.
  const budgetAlert = (categoryId?: string) => {
    const s = get();
    const cat = s.categories.find((c) => c.id === categoryId);
    if (!cat?.budget) return;
    const period = periodContaining(new Date(), s.settings.budgetStartDay);
    const spent = s.transactions.filter((t) => t.type === 'expense' && t.categoryId === cat.id && inRange(t.date, period)).reduce((a, t) => a + t.amount, 0);
    const ratio = spent / cat.budget;
    const level = ratio >= 1 ? 100 : ratio >= 0.8 ? 80 : 0;
    if (!level) return;
    const key = `budget-${cat.id}-${dayKey(period.start)}-${level}`;
    if (s.settings.seenTips[key]) return;
    get().markTipSeen(key);
    const id = s.settings.language === 'id';
    get().pushNotification(
      level === 100 ? (id ? `Anggaran ${cat.name} habis` : `${cat.name} budget used up`) : (id ? `Anggaran ${cat.name} 80%` : `${cat.name} budget at 80%`),
      id ? `Terpakai ${Math.round(ratio * 100)}% periode ini.` : `${Math.round(ratio * 100)}% used this period.`,
    );
  };

  const linkRecurring = (sub: Subscription, log: { walletId: string; categoryId?: string }): string => {
    const nextBill = sub.anchor + 'T09:00:00';
    const base = { type: 'expense' as TxType, amount: sub.amount, walletId: log.walletId, categoryId: log.categoryId, title: sub.name, frequency: sub.cycle as Frequency, startDate: new Date(sub.since ?? sub.anchor).toISOString(), nextDate: new Date(nextBill).toISOString(), active: sub.active, anchor: sub.anchor };
    if (sub.recurringId && get().recurring.some((r) => r.id === sub.recurringId)) { get().updateRecurring(sub.recurringId, base); return sub.recurringId; }
    return get().addRecurring(base);
  };

  return {
    ...freshData(),

    createSpace(fields, starter = true) {
      const t = now(); const id = uid();
      set((s) => ({ spaces: [...s.spaces, { ...fields, id, features: { ...FEATURE_DEFAULTS }, createdAt: t, updatedAt: t }], activeSpaceId: id, categories: starter ? [...s.categories, ...starterCategories(id, s.settings.language)] : s.categories }));
      return id;
    },
    updateSpace: (id, patch) => patchIn('spaces', id, patch),
    setActiveSpace: (id) => set({ activeSpaceId: id }),
    deleteSpace(id) {
      set((s) => {
        const keep = <T extends { spaceId: string }>(xs: T[]) => xs.filter((x) => x.spaceId !== id);
        const spaces = s.spaces.filter((x) => x.id !== id);
        return {
          spaces, activeSpaceId: s.activeSpaceId === id ? spaces[0]?.id ?? null : s.activeSpaceId,
          wallets: keep(s.wallets), categories: keep(s.categories), transactions: keep(s.transactions), recurring: keep(s.recurring),
          subscriptions: keep(s.subscriptions), wealthAccounts: keep(s.wealthAccounts), wealthSnapshots: keep(s.wealthSnapshots),
          receivables: keep(s.receivables), debts: keep(s.debts), imports: keep(s.imports),
        };
      });
    },
    setFeature(fid, on) { const sp = get().spaces.find((x) => x.id === sid()); if (sp) patchIn('spaces', sp.id, { features: { ...sp.features, [fid]: on } }); },

    addWallet(w, opening = 0) {
      const t = now(); const id = uid();
      const wallet: Wallet = { ...WALLET_DEFAULTS[w.type], ...w, id, spaceId: sid(), createdAt: t, updatedAt: t };
      set((s) => ({ wallets: [...s.wallets, wallet] }));
      if (opening) get().addTransaction({ type: 'adjustment', amount: opening, walletId: id, title: get().settings.language === 'id' ? 'Saldo awal' : 'Opening balance', date: t });
      return id;
    },
    updateWallet: (id, patch) => patchIn('wallets', id, patch),
    deleteWallet: (id) => set((s) => ({ wallets: s.wallets.filter((w) => w.id !== id) })),
    reconcileWallet(id, actual, lang) {
      const delta = round2(actual - walletBalance(id, get().transactions));
      if (delta !== 0) get().addTransaction({ type: 'adjustment', amount: delta, walletId: id, title: lang === 'id' ? 'Penyesuaian saldo' : 'Balance adjustment', date: now() });
    },

    addCategory(c) { const t = now(); const id = uid(); set((s) => ({ categories: [...s.categories, { ...c, id, spaceId: sid(), createdAt: t, updatedAt: t }] })); return id; },
    updateCategory: (id, patch) => patchIn('categories', id, patch),
    deleteCategory(id) {
      const t = now();
      const unlink = <T extends { categoryId?: string; updatedAt: string }>(list: T[]) => list.map((x) => (x.categoryId === id ? { ...x, categoryId: undefined, updatedAt: t } : x));
      set((s) => ({ categories: s.categories.filter((c) => c.id !== id), transactions: unlink(s.transactions), recurring: unlink(s.recurring) })); // TX-5
    },

    addTransaction(tx) {
      const t = now(); const id = uid();
      set((s) => ({ transactions: [...s.transactions, { source: 'manual', ...by(), ...tx, id, spaceId: sid(), createdAt: t, updatedAt: t }] }));
      if (tx.type === 'expense') budgetAlert(tx.categoryId);
      return id;
    },
    updateTransaction(id, patch) { patchIn('transactions', id, patch); const tx = get().transactions.find((x) => x.id === id); if (tx?.type === 'expense') budgetAlert(tx.categoryId); },
    deleteTransactions(ids) {
      const set1 = new Set(ids);
      const removed = get().transactions.filter((t) => set1.has(t.id));
      set((s) => ({ transactions: s.transactions.filter((t) => !set1.has(t.id)) }));
      return () => set((s) => ({ transactions: [...s.transactions, ...removed.map((r) => ({ ...r, updatedAt: now() }))] })); // TX-4
    },

    addRecurring(r) { const t = now(); const id = uid(); set((s) => ({ recurring: [...s.recurring, { ...r, id, spaceId: sid(), createdAt: t, updatedAt: t }] })); return id; },
    updateRecurring: (id, patch) => patchIn('recurring', id, patch),
    // RC-1: materialise due occurrences, 400-iteration cap.
    runRecurring() {
      let made = 0; const nowMs = Date.now();
      const s = get(); const newTx: Transaction[] = []; const updated = new Map<string, Recurring>();
      for (const r of s.recurring) {
        if (!r.active) continue;
        let next = r.nextDate; let i = 0;
        while (new Date(next).getTime() <= nowMs && i < 400) {
          if (!r.anchor || dayKey(next) >= r.anchor) {
            const t = now();
            newTx.push({ id: uid(), spaceId: r.spaceId, createdAt: t, updatedAt: t, type: r.type, amount: r.amount, walletId: r.walletId, categoryId: r.categoryId, title: r.title, date: next, source: 'recurring', recurringId: r.id, ...by() });
            made++;
          }
          next = nextOccurrence(next, r.frequency); i++;
        }
        if (next !== r.nextDate) updated.set(r.id, { ...r, nextDate: next, updatedAt: now() });
      }
      if (made || updated.size) set((st) => ({ transactions: [...st.transactions, ...newTx], recurring: st.recurring.map((r) => updated.get(r.id) ?? r) }));
      return made;
    },

    addSubscription(sub, log) {
      const t = now(); const id = uid();
      const rec: Subscription = { ...sub, id, spaceId: sid(), createdAt: t, updatedAt: t };
      if (log) rec.recurringId = linkRecurring(rec, log);
      set((s) => ({ subscriptions: [...s.subscriptions, rec] }));
      return id;
    },
    updateSubscription(id, patch, log) {
      const cur = get().subscriptions.find((x) => x.id === id); if (!cur) return;
      const next: Subscription = { ...cur, ...patch };
      if (log) next.recurringId = linkRecurring(next, log);
      else if (log === null) { if (cur.recurringId) get().updateRecurring(cur.recurringId, { active: false }); next.recurringId = null; } // SB-1
      else if (cur.recurringId) get().updateRecurring(cur.recurringId, { active: next.active, amount: next.amount, title: next.name });
      patchIn('subscriptions', id, next);
    },
    deleteSubscription(id) { // SB-2
      const cur = get().subscriptions.find((x) => x.id === id);
      if (cur?.recurringId) get().updateRecurring(cur.recurringId, { active: false });
      set((s) => ({ subscriptions: s.subscriptions.filter((x) => x.id !== id) }));
    },

    addWealthAccount(a) { // WS-1, WE-9
      const t = now(); const id = uid(); const balanceAt = a.balanceAt > dayKey(new Date()) ? dayKey(new Date()) : a.balanceAt;
      set((s) => ({ wealthAccounts: [...s.wealthAccounts, { ...a, balanceAt, archived: false, id, spaceId: sid(), createdAt: t, updatedAt: t }] }));
      if (a.balance > 0) get().recordBalance(id, a.balance, balanceAt);
      return id;
    },
    updateWealthAccount: (id, patch) => patchIn('wealthAccounts', id, patch),
    recordBalance(accountId, value, date) { // WS-2
      const t = now(); const id = `${accountId}:${date}`;
      set((s) => {
        const snap: WealthSnapshot = { id, accountId, date, value, spaceId: sid(), createdAt: t, updatedAt: t };
        const acc = s.wealthAccounts.find((a) => a.id === accountId);
        return {
          wealthSnapshots: [...s.wealthSnapshots.filter((x) => x.id !== id), snap],
          wealthAccounts: acc && date >= acc.balanceAt ? s.wealthAccounts.map((a) => (a.id === accountId ? { ...a, balance: value, balanceAt: date, updatedAt: t } : a)) : s.wealthAccounts,
        };
      });
    },
    deleteSnapshot(id) { // WS-3
      set((s) => {
        const snap = s.wealthSnapshots.find((x) => x.id === id); if (!snap) return {};
        const rest = s.wealthSnapshots.filter((x) => x.id !== id);
        const latest = rest.filter((x) => x.accountId === snap.accountId).sort((a, b) => b.date.localeCompare(a.date))[0];
        return { wealthSnapshots: rest, wealthAccounts: s.wealthAccounts.map((a) => (a.id === snap.accountId ? { ...a, balance: latest?.value ?? 0, balanceAt: latest?.date ?? a.balanceAt, updatedAt: now() } : a)) };
      });
    },
    addReceivable(r) { const t = now(); set((s) => ({ receivables: [...s.receivables, { ...r, id: uid(), spaceId: sid(), createdAt: t, updatedAt: t }] })); },
    addDebt(d) { const t = now(); set((s) => ({ debts: [...s.debts, { ...d, id: uid(), spaceId: sid(), createdAt: t, updatedAt: t }] })); },
    payDebt(debtId, walletId, amount) { // DB-1
      const debt = get().debts.find((d) => d.id === debtId); if (!debt) return;
      get().addTransaction({ type: 'transfer', amount, walletId, toDebtId: debtId, title: debt.name, date: now() });
      patchIn('debts', debtId, { outstanding: Math.max(0, debt.outstanding - amount) });
    },

    importTransactions(rows, meta) { // CSV-I8
      const t = now(); const importId = uid(); const space = sid();
      const txs: Transaction[] = rows.map((r) => ({ ...r, ...by(), id: uid(), spaceId: space, createdAt: t, updatedAt: t, source: 'import', importId }));
      const dates = rows.map((r) => r.date).sort();
      set((s) => ({ transactions: [...s.transactions, ...txs], imports: [...s.imports, { id: importId, spaceId: space, createdAt: t, updatedAt: t, source: 'CSV', fileName: meta.fileName, kind: 'csv', totals: { count: txs.length }, from: dates[0], to: dates[dates.length - 1], skipped: meta.skipped }] }));
      return importId;
    },
    undoImport(id) { set((s) => ({ transactions: s.transactions.filter((t) => t.importId !== id), imports: s.imports.map((i) => (i.id === id ? { ...i, undoneAt: now(), updatedAt: now() } : i)) })); },

    pushNotification(title, body) { set((s) => ({ notifications: [{ id: uid(), title, body, at: now(), read: false }, ...s.notifications].slice(0, 100) })); },
    markAllRead: () => set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) })),
    updateSettings(patch) { set((s) => ({ settings: { ...s.settings, ...patch, budgetStartDay: clampStartDay(patch.budgetStartDay ?? s.settings.budgetStartDay), updatedAt: now() } })); },
    markTipSeen(key) { set((s) => ({ settings: { ...s.settings, seenTips: { ...s.settings.seenTips, [key]: true } } })); },

    applyRemote(collection, id, data) {
      if (collection === 'settings') { if (data) set((s) => ({ settings: { ...s.settings, ...(data as Partial<Settings>) } })); return; }
      set((s) => {
        const list = s[collection] as Rec[];
        const rest = list.filter((r) => r.id !== id);
        return { [collection]: data ? [...rest, data as Rec] : rest } as Partial<Data>;
      });
      if (collection === 'spaces' && !get().spaces.some((x) => x.id === get().activeSpaceId)) set({ activeSpaceId: get().spaces[0]?.id ?? null });
    },
    replaceAll(d) { set({ ...d }); },
    resetAll() { set(freshData()); },
  };
}, {
  name: 'reoyenza-store',
  version: 1,
  partialize: (s) => {
    const { spaces, wallets, categories, transactions, recurring, subscriptions, wealthAccounts, wealthSnapshots, receivables, debts, imports, notifications, settings, activeSpaceId } = s;
    return { spaces, wallets, categories, transactions, recurring, subscriptions, wealthAccounts, wealthSnapshots, receivables, debts, imports, notifications, settings, activeSpaceId };
  },
}));


// ---- Selectors scoped to the active space (§8.2) ----
export function useSpace(): Space | undefined {
  return useStore((s) => s.spaces.find((x) => x.id === s.activeSpaceId) ?? s.spaces[0]);
}
export function scoped<T extends { spaceId: string }>(xs: T[], spaceId: string | null | undefined): T[] {
  return xs.filter((x) => x.spaceId === spaceId);
}
export const freshDataForTests = freshData;

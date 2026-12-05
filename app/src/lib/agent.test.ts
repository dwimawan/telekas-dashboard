// buildSnapshot: the compact space copy each Ask Oyenza turn sends (AO-7 in the clone).
import { describe, expect, it } from 'vitest';
import { buildSnapshot } from './agent';
import { readSnapshot } from '../../server/agent';

const rec = { createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
const data = {
  spaces: [{ ...rec, id: 's1', name: 'Me', emoji: '🐱', currency: 'IDR', trackingMode: 'cashflow', features: {} }],
  wallets: [
    { ...rec, id: 'w1', spaceId: 's1', name: 'Cash', type: 'cash', emoji: '💵', color: '#0a0' },
    { ...rec, id: 'w2', spaceId: 's1', name: 'Bank', type: 'bank', emoji: '🏦', color: '#00a', favorite: true },
    { ...rec, id: 'w3', spaceId: 's1', name: 'Old', type: 'cash', emoji: '', color: '', archived: true },
    { ...rec, id: 'wx', spaceId: 's2', name: 'Other space', type: 'cash', emoji: '', color: '' },
  ],
  categories: [
    { ...rec, id: 'c1', spaceId: 's1', kind: 'expense', name: 'Food', emoji: '🍜', color: '#f00', budget: 500000 },
    { ...rec, id: 'c2', spaceId: 's1', kind: 'income', name: 'Salary', emoji: '💼', color: '#0f0' },
    { ...rec, id: 'cx', spaceId: 's2', kind: 'expense', name: 'Hidden', emoji: '', color: '' },
  ],
  transactions: [
    { ...rec, id: 't1', spaceId: 's1', type: 'expense', amount: 25000, title: 'Kopi', categoryId: 'c1', walletId: 'w1', date: '2026-12-05T08:05:00', source: 'manual' },
    { ...rec, id: 't2', spaceId: 's1', type: 'income', amount: 100000, walletId: 'w1', date: '2026-12-01', source: 'manual' },
    { ...rec, id: 'tx', spaceId: 's2', type: 'expense', amount: 1, walletId: 'wx', date: '2026-12-05', source: 'manual' },
  ],
  subscriptions: [
    { ...rec, id: 'sub1', spaceId: 's1', name: 'Netflix', amount: 186000, cycle: 'monthly', anchor: '2026-11-08', category: 'streaming', active: true },
    { ...rec, id: 'sub2', spaceId: 's1', name: 'Gone', amount: 1, cycle: 'monthly', anchor: '2026-11-08', category: 'other', active: false },
  ],
  settings: { budgetStartDay: 1 },
} as unknown as Parameters<typeof buildSnapshot>[0];

describe('buildSnapshot', () => {
  const now = new Date(2026, 11, 5, 10, 0); // Saturday
  const s = buildSnapshot(data, 's1', now);
  it('covers only the active space', () => {
    expect(s.categories.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(s.transactions.map((t) => t.id)).toEqual(['t1', 't2']);
    expect(s.wallets.map((w) => w.id)).toEqual(['w1', 'w2']); // archived left out
  });
  it('dates: today, Monday week start, inclusive period end', () => {
    expect(s.today).toBe('2026-12-05');
    expect(s.weekStart).toBe('2026-11-30');
    expect(s.period).toEqual({ start: '2026-12-01', end: '2026-12-31' });
  });
  it('favourite wallet is the default; balances come from transactions', () => {
    expect(s.defaultWalletId).toBe('w2');
    expect(s.wallets[0].balance).toBe(75000);
  });
  it('transactions newest first with local day and time only when the date has one', () => {
    expect(s.transactions[0]).toMatchObject({ id: 't1', day: '2026-12-05', time: '08:05', title: 'Kopi' });
    expect(s.transactions[1]).toMatchObject({ id: 't2', day: '2026-12-01', time: undefined, title: '' });
  });
  it('only active subscriptions, with monthly cost and next bill', () => {
    expect(s.subscriptions).toEqual([expect.objectContaining({ name: 'Netflix', monthly: 186000, next: '2026-12-08' })]);
  });
  it('round-trips through the server validator unchanged in substance', () => {
    const back = readSnapshot(JSON.parse(JSON.stringify(s)));
    expect(back.transactions).toHaveLength(2);
    expect(back.categories[0]).toMatchObject({ id: 'c1', budget: 500000 });
    expect(back.defaultWalletId).toBe('w2');
  });
});

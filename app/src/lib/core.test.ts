import { describe, expect, it } from 'vitest';
import { formatMoney, formatShort, heatLevels, parseAmountInput, pctChange, paceCompare, periodContaining, periodForMonth, walletDelta, dayKey } from './core';
import { billsBetween, csvRows, moneyFlow, perMonth, readAmount, readDate } from './insights';
import type { Subscription, Transaction } from '../store/store';

const tx = (p: Partial<Transaction>): Transaction => ({ id: Math.random().toString(36), spaceId: 's', createdAt: '', updatedAt: '', type: 'expense', amount: 1, walletId: 'w', date: '2026-12-01T10:00:00.000Z', source: 'manual', ...p });

describe('core money rules', () => {
  it('parses amounts per FMT-4', () => {
    expect(parseAmountInput('1.234.567')).toBe(1234567);
    expect(parseAmountInput('12,50')).toBe(12.5);
    expect(parseAmountInput('1,234')).toBe(1234);
    expect(parseAmountInput('Rp 25.000')).toBe(25000);
  });
  it('formats money by locale', () => {
    expect(formatMoney(1234567, 'IDR', 'id')).toBe('Rp 1.234.567');
    expect(formatMoney(12.5, 'USD', 'en')).toBe('$ 12.50');
    expect(formatMoney(5, 'IDR', 'id', true)).toBe('Rp •••');
    expect(formatShort(2_500_000, 'id')).toBe('2,5 jt');
    expect(formatShort(2_500, 'en')).toBe('2.5k');
  });
  it('pctChange / paceCompare edge cases', () => {
    expect(pctChange(0, 0)).toBe(0);
    expect(pctChange(5, 0)).toBe(100);
    expect(paceCompare(104, 100)).toBe('same');
    expect(paceCompare(120, 100)).toBe('more');
  });
  it('wallet delta handles transfers', () => {
    const t = tx({ type: 'transfer', amount: 50, walletId: 'a', toWalletId: 'b' });
    expect(walletDelta(t, 'a')).toBe(-50);
    expect(walletDelta(t, 'b')).toBe(50);
  });
  it('budget period with start day > 15 starts in previous month', () => {
    const r = periodForMonth(new Date(2026, 11, 1), 25);
    expect(dayKey(r.start)).toBe('2026-11-25');
    expect(dayKey(r.end)).toBe('2026-12-25');
    expect(dayKey(periodContaining(new Date(2026, 11, 2), 1).start)).toBe('2026-12-01');
  });
  it('heat levels scale against p90', () => {
    expect(heatLevels([0, 10, 10, 10])).toEqual([0, 4, 4, 4]);
  });
});

describe('insights', () => {
  it('moneyFlow keeps a single overflow item as itself', () => {
    const txs = [tx({ categoryId: 'a', amount: 900 }), tx({ categoryId: 'b', amount: 99 }), tx({ categoryId: 'c', amount: 1 })];
    const f = moneyFlow(txs, { includeIncome: false });
    expect(f.branches.map((b) => b.categoryId)).toEqual(['a', 'b', 'c']);
    expect(f.root).toBe('out');
  });
  it('moneyFlow adds left over and savings sources', () => {
    const f = moneyFlow([tx({ type: 'income', categoryId: 'sal', amount: 1000 }), tx({ amount: 400, categoryId: 'x' })], { includeIncome: true });
    expect(f.root).toBe('in');
    expect(f.leftOver).toBe(600);
    const g = moneyFlow([tx({ type: 'income', amount: 100 }), tx({ amount: 400 })], { includeIncome: true });
    expect(g.sources.some((s) => s.key === '_savings' && s.amount === 300)).toBe(true);
  });
  it('subscription per-month and bills', () => {
    expect(perMonth({ amount: 120, cycle: 'yearly' })).toBe(10);
    expect(perMonth({ amount: 12, cycle: 'weekly' })).toBe(52);
    const sub = { anchor: '2026-01-31', cycle: 'monthly' } as Subscription;
    expect(billsBetween(sub, new Date(2026, 1, 1), new Date(2026, 3, 1))).toEqual(['2026-02-28', '2026-03-31']);
  });
  it('csv amount/date parsing and transfer skip', () => {
    expect(readAmount('(1.500,00)')).toBe(-1500);
    expect(readAmount('25.000 DB')).toBe(-25000);
    expect(readDate('5 Mei 2026')?.date.getMonth()).toBe(4);
    const { rows, skipped } = csvRows('date;type;merchant;amount\n2026-12-01;expense;Kopi;25.000\n2026-12-01;transfer;x;10\n2026-12-01;pemasukan;Gaji;5.000.000');
    expect(rows.length).toBe(2);
    expect(skipped).toBe(1);
    expect(rows[1].type).toBe('income');
    expect(rows[0].externalRef).toMatch(/^csv:[0-9a-z]+:[0-9a-z]+$/);
  });
});

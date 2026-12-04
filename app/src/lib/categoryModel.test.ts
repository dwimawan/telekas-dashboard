import { describe, expect, it } from 'vitest';
import { useStore } from '../store/store';
import { categoryNameError, categoryUsage, firstEmoji } from './categoryModel';

const cats = [
  { id: 'a', kind: 'expense' as const, name: 'Coffee' },
  { id: 'b', kind: 'income' as const, name: 'Gift' },
];

describe('categoryNameError', () => {
  it('rejects a blank name', () => {
    expect(categoryNameError('   ', 'expense', cats)).toBe('empty');
  });
  it('rejects a name already used by the same kind, ignoring case and spaces', () => {
    expect(categoryNameError(' coffee ', 'expense', cats)).toBe('duplicate');
  });
  it('allows the same name under the other kind', () => {
    expect(categoryNameError('Coffee', 'income', cats)).toBeUndefined();
  });
  it('lets a category keep its own name while editing', () => {
    expect(categoryNameError('COFFEE', 'expense', cats, 'a')).toBeUndefined();
  });
  it('does not block editing a category whose unchanged name is already doubled (imported data)', () => {
    expect(categoryNameError('Coffee', 'expense', [...cats, { id: 'c', kind: 'expense', name: 'coffee' }], 'a')).toBeUndefined();
  });
});

describe('firstEmoji', () => {
  it('keeps only the first grapheme, including joined sequences', () => {
    expect(firstEmoji('🧑‍💻🍜')).toBe('🧑‍💻');
    expect(firstEmoji('  ☕ x')).toBe('☕');
    expect(firstEmoji('  ')).toBe('');
  });
});

describe('categoryUsage', () => {
  it('counts the transactions and recurring rules that point at the category', () => {
    expect(categoryUsage('a', [{ categoryId: 'a' }, { categoryId: 'b' }, {}], [{ categoryId: 'a' }])).toEqual({ transactions: 1, recurring: 1 });
  });
});

describe('deleteCategory (TX-5)', () => {
  it('removes the category and unlinks it from transactions and recurring rules without deleting them', () => {
    useStore.getState().resetAll();
    const walletId = useStore.getState().wallets[0].id;
    const categoryId = useStore.getState().addCategory({ kind: 'expense', name: 'Pets', emoji: '🐶', color: '#22C55E' });
    const txId = useStore.getState().addTransaction({ type: 'expense', amount: 10, walletId, categoryId, date: new Date().toISOString() });
    useStore.setState((st) => ({
      recurring: [{ id: 'r1', spaceId: st.activeSpaceId!, createdAt: 'x', updatedAt: 'x', type: 'expense', amount: 5, walletId, categoryId, title: 'Food', frequency: 'monthly', startDate: 'x', nextDate: 'x', active: true }],
    }));

    useStore.getState().deleteCategory(categoryId);

    const after = useStore.getState();
    expect(after.categories.some((c) => c.id === categoryId)).toBe(false);
    expect(after.transactions.find((t) => t.id === txId)).toMatchObject({ amount: 10, categoryId: undefined });
    expect(after.recurring).toHaveLength(1);
    expect(after.recurring[0].categoryId).toBeUndefined();
    expect(after.recurring[0].updatedAt).not.toBe('x');
  });
});

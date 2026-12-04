import { describe, expect, it } from 'vitest';
import { closable, closeState, dayItems, dayPeek, peekCaption, placePeek, rangeLabel } from './day';

const tx = (id: string, date: string, amount: number, categoryId?: string, type = 'expense') => ({ id, type, amount, date, categoryId });
const copy = { payments: (n: number) => (n === 1 ? '1 payment' : `${n} payments`), mostOn: (c: string) => `most on ${c}`, allOn: (c: string) => `all on ${c}` };

describe('dayItems', () => {
  it('drops adjustments, sorts newest first, counts expenses only', () => {
    const r = dayItems([tx('a', '2026-12-02T09:00:00', 5), tx('b', '2026-12-02T21:00:00', 7), tx('c', '2026-12-02T10:00:00', 9, undefined, 'income'),
      tx('d', '2026-12-02T11:00:00', 1, undefined, 'adjustment'), tx('e', '2026-12-03T10:00:00', 3)], '2026-12-02');
    expect(r.list.map((x) => x.id)).toEqual(['b', 'c', 'a']);
    expect(r.payments).toBe(2);
    expect(r.spent).toBe(12);
  });
});

describe('dayPeek + peekCaption', () => {
  it('picks the category with the most spend; ties go to more payments', () => {
    const p = dayPeek([tx('a', '2026-12-02T09:00:00', 100, 'bills'), tx('b', '2026-12-02T09:10:00', 37, 'edu'), tx('c', '2026-12-02T09:20:00', 5, 'food')], '2026-12-02');
    expect(p.top).toEqual({ categoryId: 'bills', amount: 100, all: false });
    expect(peekCaption(p, 'Bills', copy)).toBe('3 payments · most on Bills');
    const tie = dayPeek([tx('a', '2026-12-02T09:00:00', 10, 'x'), tx('b', '2026-12-02T09:10:00', 5, 'y'), tx('c', '2026-12-02T09:20:00', 5, 'y')], '2026-12-02');
    expect(tie.top?.categoryId).toBe('y');
  });
  it('one payment names the category; one category says "all on"; no spend is empty', () => {
    expect(peekCaption(dayPeek([tx('a', '2026-12-02T09:00:00', 5, 'food')], '2026-12-02'), 'Food', copy)).toBe('1 payment · Food');
    expect(peekCaption(dayPeek([tx('a', '2026-12-02T09:00:00', 5, 'food'), tx('b', '2026-12-02T10:00:00', 5, 'food')], '2026-12-02'), 'Food', copy)).toBe('2 payments · all on Food');
    expect(peekCaption(dayPeek([], '2026-12-02'), 'Food', copy)).toBe('');
  });
});

describe('placePeek', () => {
  it('clamps inside the calendar and flips below in the first week', () => {
    const p = placePeek({ x: 0, y: 100, width: 50, height: 40 }, 400, { firstWeek: false, fitsAbove: true });
    expect(p.left).toBe(4); expect(p.side).toBe('above'); expect(p.caret).toBe(24);
    expect(placePeek({ x: 0, y: 0, width: 50, height: 40 }, 400, { firstWeek: true, fitsAbove: true }).side).toBe('below');
  });
});

describe('closable / closeState', () => {
  it('allows open days within a week, never future or closed days', () => {
    expect(closable({}, '2026-12-04', '2026-12-04')).toBe(true);
    expect(closable({ '2026-12-02': 'x' }, '2026-12-02', '2026-12-04')).toBe(false);
    expect(closable({}, '2026-12-05', '2026-12-04')).toBe(false);
    expect(closable({}, '2026-11-26', '2026-12-04')).toBe(false);
    expect(closable({}, '2026-11-27', '2026-12-04')).toBe(true);
  });
  it('yesterday before noon is on time, later is filled', () => {
    expect(closeState('2026-12-03', new Date(2026, 11, 4, 9))).toBe('closed');
    expect(closeState('2026-12-03', new Date(2026, 11, 4, 13))).toBe('filled');
  });
});

describe('rangeLabel', () => {
  it('formats same-month, cross-month and cross-year ranges', () => {
    expect(rangeLabel(new Date(2026, 11, 1), new Date(2026, 11, 3))).toBe('Dec 1–3, 2026');
    expect(rangeLabel(new Date(2026, 10, 28), new Date(2026, 11, 3))).toBe('Nov 28 – Dec 3, 2026');
    expect(rangeLabel(new Date(2025, 11, 30), new Date(2026, 0, 2))).toBe('Dec 30, 2025 – Jan 2, 2026');
  });
});

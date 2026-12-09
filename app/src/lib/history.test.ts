import { describe, expect, it } from 'vitest';
import { resumeDate, sourceGroup } from './history';

describe('sourceGroup', () => {
  it('groups the entry methods shown in the Source filter', () => {
    expect(['manual', 'chat', 'voice', 'scan', 'import', 'recurring'].map((s) => sourceGroup(s as never)))
      .toEqual(['typed', 'typed', 'voice', 'receipt', 'import', 'recurring']);
  });
});

describe('resumeDate', () => {
  const now = new Date('2026-12-09T05:00:00Z').getTime();
  it('skips every occurrence missed while paused', () => {
    expect(resumeDate('2026-09-28T02:00:00.000Z', 'monthly', now).slice(0, 10)).toBe('2026-12-28');
  });
  it('keeps a date that is still ahead', () => {
    expect(resumeDate('2026-12-25T02:00:00.000Z', 'monthly', now)).toBe('2026-12-25T02:00:00.000Z');
  });
});

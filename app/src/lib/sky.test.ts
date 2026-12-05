import { describe, expect, it } from 'vitest';
import { skyPeriod } from './sky';

describe('skyPeriod', () => {
  it.each([[0, 'night'], [4, 'night'], [5, 'morning'], [10, 'morning'], [11, 'day'], [17, 'day'], [18, 'night'], [23, 'night']])('hour %i is %s', (hour, period) => {
    expect(skyPeriod(hour as number)).toBe(period);
  });
});

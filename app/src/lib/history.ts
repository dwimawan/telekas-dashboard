// History helpers (§7.2): the "Source" filter groups and resuming a paused recurring rule.
import { nextOccurrence, type Frequency } from './core';
import type { TxSource } from '../store/store';

export const SOURCE_GROUPS = ['typed', 'voice', 'receipt', 'import', 'recurring'] as const;
export type SourceGroup = (typeof SOURCE_GROUPS)[number];

const GROUP_OF: Partial<Record<TxSource, SourceGroup>> = {
  manual: 'typed', chat: 'typed', shortcut: 'typed', voice: 'voice', scan: 'receipt', import: 'import', gmail: 'import', recurring: 'recurring',
};
export const sourceGroup = (source: TxSource): SourceGroup | undefined => GROUP_OF[source];

/** First occurrence after `now`: switching a rule back on must not log the bills skipped while it was off. */
export function resumeDate(nextDate: string, frequency: Frequency, now = Date.now()): string {
  let next = nextDate;
  for (let i = 0; i < 4000 && new Date(next).getTime() <= now; i++) next = nextOccurrence(next, frequency);
  return next;
}

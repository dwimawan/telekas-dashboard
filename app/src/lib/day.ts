// Day review + close (oyenza /day/:date) and the Reports day peek card.
// Rules recovered from oyenza's shipped bundle (dayItems / dayPeek / peekCaption / placePeek / closable); this is a local-only port:
// the streak, coins and server-side close are not part of the clone, so "closable" uses a local window instead of the server's grace/fill lists.
import { addDays, format, parseISO, type Locale } from 'date-fns';
import { dayKey } from './core';

interface DayTx { id: string; type: string; amount: number; date: string; categoryId?: string; checkedAt?: string }

/** Everything logged on a day except balance adjustments, newest first; payments = expense count, spent = expense sum. */
export function dayItems<T extends DayTx>(txs: T[], day: string) {
  const list = txs.filter((t) => t.type !== 'adjustment' && dayKey(t.date) === day).sort((a, b) => b.date.localeCompare(a.date));
  const exp = list.filter((t) => t.type === 'expense');
  return { list, payments: exp.length, spent: exp.reduce((s, t) => s + t.amount, 0) };
}

export interface Peek { spent: number; payments: number; top?: { categoryId: string | null; amount: number; all: boolean } }

/** Peek card numbers: day spend, payment count and the category with the most spend (ties go to the one with more payments). */
export function dayPeek(txs: DayTx[], day: string): Peek {
  const { list, payments, spent } = dayItems(txs, day);
  const by = new Map<string | null, { amount: number; count: number }>();
  for (const t of list) {
    if (t.type !== 'expense') continue;
    const k = t.categoryId ?? null; const o = by.get(k) ?? { amount: 0, count: 0 };
    by.set(k, { amount: o.amount + t.amount, count: o.count + 1 });
  }
  let top: Peek['top']; let topCount = 0;
  for (const [categoryId, { amount, count }] of by) {
    if (top && (amount < top.amount || (amount === top.amount && count <= topCount))) continue;
    top = { categoryId, amount, all: by.size === 1 }; topCount = count;
  }
  return { spent, payments, top };
}

export interface PeekCopy { payments: (n: number) => string; mostOn: (c: string) => string; allOn: (c: string) => string }

/** "3 payments · most on 🧾 Bills" — one payment shows the category alone; a single category reads "all on …". */
export function peekCaption(p: Peek, category: string | undefined, copy: PeekCopy, sep = ' · '): string {
  if (!p.spent || !p.payments) return '';
  const nb = (s: string) => s.replace(/ /g, ' ');
  const head = nb(copy.payments(p.payments));
  if (!category || !p.top?.categoryId) return head;
  const tail = p.payments === 1 ? category : p.top.all ? copy.allOn(category) : copy.mostOn(category);
  return `${head}${sep}${nb(tail)}`;
}

export const PEEK = { width: 240, margin: 4, gap: 5, caret: 8, caretInset: 24 };

/** Popover placement over a calendar cell: 240px wide, clamped inside the calendar, caret over the cell; above unless first week or no room. */
export function placePeek(cell: { x: number; y: number; width: number; height: number }, calendarWidth: number, o: { firstWeek: boolean; fitsAbove: boolean }) {
  const width = Math.max(0, Math.min(PEEK.width, calendarWidth - 2 * PEEK.margin));
  const cx = cell.x + cell.width / 2;
  const left = Math.min(Math.max(cx - width / 2, PEEK.margin), calendarWidth - PEEK.margin - width);
  const caret = Math.min(Math.max(cx - left, PEEK.caretInset), width - PEEK.caretInset);
  const above = !o.firstWeek && o.fitsAbove;
  return { side: above ? 'above' as const : 'below' as const, left, width, caret, edge: above ? cell.y - PEEK.gap - PEEK.caret : cell.y + cell.height + PEEK.gap + PEEK.caret };
}

export const addDaysKey = (day: string, n: number) => dayKey(addDays(parseISO(day), n));

/** Days you can still close: not closed yet, not in the future, at most a week back (oyenza: today, yesterday's grace, missed-day fill-ins). */
export const CLOSE_WINDOW = 7;
export function closable(closed: Record<string, string> | undefined, day: string, today = dayKey(new Date())): boolean {
  if (!day || closed?.[day] || day > today) return false;
  return day >= addDaysKey(today, -CLOSE_WINDOW);
}

/** Closing today, or yesterday before noon, is on time ("closed"); any older day is filled in late ("filled"). */
export function closeState(day: string, now = new Date()): 'closed' | 'filled' {
  const today = dayKey(now);
  if (day === today) return 'closed';
  return day === addDaysKey(today, -1) && now.getHours() < 12 ? 'closed' : 'filled';
}

/** "Dec 1–3, 2026" / "Nov 28 – Dec 3, 2026" / "Dec 30, 2025 – Jan 2, 2026" for an inclusive day range. */
export function rangeLabel(first: Date, last: Date, locale?: Locale): string {
  const o = locale ? { locale } : undefined;
  if (dayKey(first) === dayKey(last)) return format(first, 'MMM d, yyyy', o);
  if (first.getFullYear() !== last.getFullYear()) return `${format(first, 'MMM d, yyyy', o)} – ${format(last, 'MMM d, yyyy', o)}`;
  if (first.getMonth() !== last.getMonth()) return `${format(first, 'MMM d', o)} – ${format(last, 'MMM d, yyyy', o)}`;
  return `${format(first, 'MMM d', o)}–${format(last, 'd, yyyy', o)}`;
}

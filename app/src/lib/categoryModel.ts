/// <reference lib="es2022.intl" />
// Rules behind Settings → Category & Budget: create, edit and delete categories (CLONE_SPEC §3.6, TX-5).
import type { Category } from '../store/store';

export const CATEGORY_NAME_MAX = 40;
export const CATEGORY_COLORS = ['#0EA5E9', '#3B82F6', '#6366F1', '#8B5CF6', '#A78BFA', '#EC4899', '#F2555A', '#F97316', '#F59E0B', '#B07A4F', '#22C55E', '#14B8A6', '#A1A1AA'];
export const CATEGORY_EMOJIS = ['🍜', '☕', '🚌', '🛒', '🧾', '🛍️', '💊', '🎬', '📚', '🏠', '💼', '🧑‍💻', '🎁', '📈', '➕', '⛽', '🚗', '✈️', '🐶', '👶', '💄', '👕', '📱', '💡', '🎮', '🏋️', '🙏', '💰', '🔧', '🏷️'];

export type CategoryNameError = 'empty' | 'duplicate';

const norm = (s: string) => s.trim().toLowerCase();

/** `list` must be the categories of one space. Names are unique per kind; `selfId` is the category being edited. */
export function categoryNameError(name: string, kind: Category['kind'], list: Array<Pick<Category, 'id' | 'kind' | 'name'>>, selfId?: string): CategoryNameError | undefined {
  const n = norm(name);
  if (!n) return 'empty';
  const self = list.find((c) => c.id === selfId);
  if (self && norm(self.name) === n) return undefined;
  return list.some((c) => c.id !== selfId && c.kind === kind && norm(c.name) === n) ? 'duplicate' : undefined;
}

/** First user-perceived character, so a joined emoji such as 🧑‍💻 stays whole. */
export function firstEmoji(input: string): string {
  const s = input.trim();
  if (!s) return '';
  return new Intl.Segmenter().segment(s)[Symbol.iterator]().next().value?.segment ?? '';
}

export function categoryUsage(id: string, transactions: Array<{ categoryId?: string }>, recurring: Array<{ categoryId?: string }>) {
  const count = (list: Array<{ categoryId?: string }>) => list.filter((x) => x.categoryId === id).length;
  return { transactions: count(transactions), recurring: count(recurring) };
}

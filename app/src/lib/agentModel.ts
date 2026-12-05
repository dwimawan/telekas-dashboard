// Ask Oyenza (spec §7.9): the pure rules behind the chat screen, kept apart from React so they can be tested.
// Thread/item shapes and the SSE event contract follow oyenza's M1483/M2765/M2766 (AO-8, AO-9).
import type { AgentItem, AgentThread, ActionItem, ToolItem, Card } from '../../server/agent';
import type { Lang } from './core';

export type { AgentItem, AgentThread, ActionItem, ToolItem, Card };

export const EMPTY_THREAD: AgentThread = { id: '', spaceId: '', title: '', status: 'idle', items: [] };
export const ASK_MAX = 500; // AO-2, AO-T1
export const FOCUS_LINGER_MS = 250; // AO-T3
export const HERO_MATCHES = 3; // AO-T3
export const STICK_PX = 80; // AO-5

// ---------- AO-1 / AO-T6: where an entry point sends the user ----------
export interface AskTarget { pathname: '/assistant'; search: string }
export function askTarget(text?: string): AskTarget {
  const t = text?.trim();
  return { pathname: '/assistant', search: t ? `?${new URLSearchParams({ ask: t, send: '1' })}` : '' };
}
/** Opening without `send` only pre-fills the composer (tx detail, AO-T6). */
export function prefillTarget(text: string): AskTarget {
  return { pathname: '/assistant', search: `?${new URLSearchParams({ ask: text })}` };
}

// AO-2: how the screen starts from its params.
export function startFromParams(ask: string | null, send: string | null): { composer: string; autoSend: string | null } {
  const q = (ask ?? '').slice(0, ASK_MAX);
  if (send === '1') return { composer: '', autoSend: q.trim() ? q : null };
  return { composer: q, autoSend: null };
}

// AO-T6: the date in "About {title} ({amount}, {date}): " gains the year outside the current year.
export function askLeadDate(date: Date, now = new Date()): string {
  return date.getFullYear() === now.getFullYear() ? 'd MMM' : 'd MMM yyyy';
}

// ---------- AO-T4: launcher rows ----------
/** The ask row is first for an empty query and last after the matches otherwise. */
export function launcherOrder<T>(matches: T[], query: string, ask: T): T[] {
  return query.trim() ? [...matches, ask] : [ask, ...matches];
}

// ---------- welcome greeting (AO-5) ----------
export type GreetingKey = 'night' | 'morning' | 'midday' | 'afternoon' | 'evening';
export const greetingKey = (hour: number): GreetingKey =>
  hour < 4 ? 'night' : hour < 11 ? 'morning' : hour < 15 ? 'midday' : hour < 18 ? 'afternoon' : 'evening';

// ---------- AO-8: SSE ----------
export interface SseEvent { event: string; data: string }
/** Splits complete events off a text buffer; the unfinished tail comes back as `rest`. */
export function readSse(buf: string): { events: SseEvent[]; rest: string } {
  const blocks = buf.split(/\r?\n\r?\n/);
  const rest = blocks.pop() ?? '';
  const events: SseEvent[] = [];
  for (const block of blocks) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (!line || line.startsWith(':')) continue;
      const i = line.indexOf(':');
      const field = i < 0 ? line : line.slice(0, i);
      const value = i < 0 ? '' : line.slice(i + 1).replace(/^ /, '');
      if (field === 'event') event = value;
      else if (field === 'data') data.push(value);
    }
    if (data.length) events.push({ event, data: data.join('\n') });
  }
  return { events, rest };
}

export type LiveEvent =
  | { type: 'thread'; id: string }
  | { type: 'item'; item: AgentItem }
  | { type: 'text'; id: string; text: string }
  | { type: 'drop'; id: string };

export function agentEvent(e: SseEvent): LiveEvent | 'done' | 'error' | undefined {
  let d: Record<string, unknown>;
  try { d = JSON.parse(e.data); } catch { return undefined; }
  if (typeof d !== 'object' || d === null) return undefined;
  const id = typeof d.id === 'string' ? d.id : '';
  switch (e.event) {
    case 'thread': return id ? { type: 'thread', id } : undefined;
    case 'item': return id && typeof d.kind === 'string' ? { type: 'item', item: d as unknown as AgentItem } : undefined;
    case 'text': return id && typeof d.text === 'string' ? { type: 'text', id, text: d.text } : undefined;
    case 'drop': return id ? { type: 'drop', id } : undefined;
    case 'done': case 'error': return e.event;
    default: return undefined;
  }
}

const put = <T>(list: T[], i: number, v: T) => [...list.slice(0, i), v, ...list.slice(i + 1)];

export function applyEvent(th: AgentThread, ev: LiveEvent): AgentThread {
  switch (ev.type) {
    case 'thread': return th.id ? th : { ...th, id: ev.id };
    case 'item': {
      const at = th.items.findIndex((x) => x.id === ev.item.id);
      if (at >= 0) return { ...th, items: put(th.items, at, ev.item) };
      if (ev.item.kind === 'user') {
        const local = th.items.findIndex((x) => x.kind === 'user' && x.id.startsWith('local-'));
        if (local >= 0) return { ...th, items: put(th.items, local, ev.item) };
      }
      return { ...th, items: [...th.items, ev.item] };
    }
    case 'text': {
      const at = th.items.findIndex((x) => x.id === ev.id);
      if (at < 0) return { ...th, items: [...th.items, { kind: 'assistant', id: ev.id, text: ev.text, at: new Date().toISOString() }] };
      const it = th.items[at];
      return it.kind === 'assistant' ? { ...th, items: put(th.items, at, { ...it, text: it.text + ev.text }) } : th;
    }
    case 'drop': return { ...th, items: th.items.filter((x) => x.id !== ev.id) };
  }
}

// ---------- AO-10: timeline entries ----------
export type Entry = Exclude<AgentItem, ToolItem> | { kind: 'tools'; id: string; items: ToolItem[] };
export function entriesOf(items: AgentItem[]): Entry[] {
  const out: Entry[] = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (it.kind !== 'tool') out.push(it);
    else if (last?.kind === 'tools') last.items.push(it);
    else out.push({ kind: 'tools', id: it.id, items: [it] });
  }
  return out;
}
/** Lead line of a tool trail: the latest label while running or when there is one; else a count. */
export const trailLead = (items: ToolItem[], running: boolean): { label: string } | { count: number } =>
  running || items.length <= 1 ? { label: items[items.length - 1].label } : { count: items.length };

/** Typing dots show while running unless the last item already is non-blank assistant text. */
export function showTyping(items: AgentItem[], running: boolean): boolean {
  const last = items[items.length - 1];
  return running && !(last?.kind === 'assistant' && last.text.trim());
}

/** AO-10 typewriter: characters shown after the next frame. */
export const typedStep = (shown: number, total: number) => Math.min(total, shown + Math.max(2, Math.ceil((total - shown) / 6)));

// ---------- AO-14: action result line ----------
export function resultText(r: unknown): string {
  if (r == null) return '';
  if (typeof r === 'string' || typeof r === 'number') return String(r);
  if (typeof r !== 'object') return '';
  const o = r as Record<string, unknown>;
  return typeof o.error === 'string' ? o.error : typeof o.added === 'number' ? `+${o.added}` : typeof o.rows === 'number' ? `${o.rows} rows` : '';
}
export function resultUrl(r: unknown): string | undefined {
  const u = r && typeof r === 'object' ? (r as Record<string, unknown>).url : undefined;
  return typeof u === 'string' && /^https:\/\//.test(u) ? u : undefined;
}
export type StatusTone = 'good' | 'bad' | 'plain';
export const statusTone = (s: ActionItem['status']): StatusTone => (s === 'done' || s === 'approved' ? 'good' : s === 'failed' ? 'bad' : 'plain');

// ---------- AO-12: error → copy key ----------
export type AgentErrorKey = 'agent.err.rateLimited' | 'agent.err.busy' | 'agent.err.noConnection' | 'agent.err.generic';
export function errorKey(code: string): AgentErrorKey {
  return code === 'rate_limited' ? 'agent.err.rateLimited' : code === 'busy' ? 'agent.err.busy' : code === 'network' ? 'agent.err.noConnection' : 'agent.err.generic';
}

// ---------- AO-11: inline markdown ----------
export function closedBold(t: string): string {
  if ((t.match(/\*\*/g)?.length ?? 0) % 2 === 0) return t;
  const i = t.lastIndexOf('**');
  return t.slice(0, i) + t.slice(i + 2);
}
export function closedLinks(t: string): string {
  const i = t.lastIndexOf('[');
  if (i < 0) return t;
  const tail = t.slice(i);
  if (/^\[[^\]\n]*\]\([^)\s]*\)/.test(tail)) return t;
  return /^\[[^\]\n]*(\](\([^)\s]*)?)?$/.test(tail) ? t.slice(0, i) : t;
}
/** Only Google Maps links become tappable. */
export function mapsLink(raw: string): string | undefined {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return undefined;
    if (u.host === 'maps.google.com' || u.host === 'maps.app.goo.gl') return u.toString();
    return (u.host === 'www.google.com' || u.host === 'google.com') && u.pathname.startsWith('/maps') ? u.toString() : undefined;
  } catch { return undefined; }
}
export function mapsLabel(raw: string): string | undefined {
  try {
    const u = new URL(raw);
    return (u.searchParams.get('query') ?? u.searchParams.get('destination') ?? '').split(',')[0].trim() || undefined;
  } catch { return undefined; }
}
export interface Span { text: string; bold?: boolean; url?: string }
export function spansOf(line: string): Span[] {
  return line.split(/(\*\*[^*]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s)\]]+)/).flatMap((part): Span[] => {
    if (!part) return [];
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return [{ text: part.slice(2, -2), bold: true }];
    const md = /^\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(part);
    if (md) { const url = mapsLink(md[2]); return [url ? { text: md[1], url } : { text: md[1] }]; }
    if (/^https?:\/\//.test(part)) {
      const punct = /[.,;:!?]+$/.exec(part)?.[0] ?? '';
      const bare = punct ? part.slice(0, -punct.length) : part;
      const url = mapsLink(bare);
      const label = url && mapsLabel(url);
      return [...(url && label ? [{ text: label, url }] : [{ text: bare }]), ...(punct ? [{ text: punct }] : [])];
    }
    return [{ text: part }];
  });
}
const BULLET = /^\s*[-•*]\s+/;
export const isBullet = (line: string) => BULLET.test(line);
export const stripBullet = (line: string) => line.replace(BULLET, '');
export function linkLine(line: string): { label: string; url: string; note: string } | undefined {
  const spans = spansOf(stripBullet(line));
  const links = spans.filter((s) => s.url);
  if (links.length !== 1) return undefined;
  const rest = spans.filter((s) => !s.url).map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
  const label = links[0].text.trim();
  const note = rest.replace(label, '').replace(/^[\s:–—-]+|[\s:–—-]+$/g, '').replace(/^\((.*)\)$/, '$1').trim();
  return note.length > 60 ? undefined : { label, url: links[0].url!, note };
}
/** Lines to render: partial markdown closed, trimmed, runs of blank lines kept to one. */
export function richLines(text: string): string[] {
  return closedLinks(closedBold(text)).trim().split('\n').filter((l, i, all) => !!l.trim() || (i > 0 && !!all[i - 1].trim()));
}

// ---------- AO-13: card date range ----------
const MONTHS: Record<Lang, string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  id: ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'],
};
function dayLabel(key: string, lang: Lang, now: Date): string {
  const [y, m, d] = key.split('-').map(Number);
  return `${d} ${MONTHS[lang][m - 1]}${y === now.getFullYear() ? '' : ` ${y}`}`;
}
export function rangeText(start: string, end: string, lang: Lang, now = new Date()): string {
  if (start === end) return dayLabel(start, lang, now);
  if (start.slice(0, 7) === end.slice(0, 7)) return `${Number(start.slice(8))}–${dayLabel(end, lang, now)}`;
  return `${dayLabel(start, lang, now)} – ${dayLabel(end, lang, now)}`;
}

// ---------- thread helpers ----------
export const localUserItem = (text: string, now = Date.now()): AgentItem => ({ kind: 'user', id: `local-${now}`, text, at: new Date(now).toISOString() });
export const withItem = (th: AgentThread | null, item: AgentItem): AgentThread => ({ ...(th ?? EMPTY_THREAD), items: [...(th?.items ?? []), item] });

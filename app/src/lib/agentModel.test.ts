// Tests derived from the recovered Ask Oyenza rules (CLONE_SPEC §7.9). Rule ids in each title.
import { describe, expect, it } from 'vitest';
import {
  ASK_MAX, EMPTY_THREAD, agentEvent, applyEvent, askLeadDate, askTarget, closedBold, closedLinks, entriesOf, errorKey, greetingKey,
  launcherOrder, linkLine, localUserItem, mapsLink, prefillTarget, rangeText, readSse, resultText, resultUrl, richLines, showTyping,
  spansOf, startFromParams, statusTone, trailLead, typedStep, withItem, type AgentItem, type ToolItem,
} from './agentModel';

const tool = (id: string, label = id): ToolItem => ({ kind: 'tool', id, label, at: '2026-12-05T00:00:00Z' } as ToolItem);
const user = (id: string, text = 'hi'): AgentItem => ({ kind: 'user', id, text, at: '2026-12-05T00:00:00Z' });
const asst = (id: string, text: string): AgentItem => ({ kind: 'assistant', id, text, at: '2026-12-05T00:00:00Z' });

describe('AO-1 / AO-T6 entry targets', () => {
  it('asks open /assistant with ask + send=1', () => {
    expect(askTarget('How much this week?')).toEqual({ pathname: '/assistant', search: '?ask=How+much+this+week%3F&send=1' });
  });
  it('an empty or blank ask opens the chat with no params', () => {
    expect(askTarget()).toEqual({ pathname: '/assistant', search: '' });
    expect(askTarget('   ')).toEqual({ pathname: '/assistant', search: '' });
  });
  it('tx detail only pre-fills (no send)', () => {
    const t = prefillTarget('About Kopi (Rp25.000, 5 Dec): ');
    expect(new URLSearchParams(t.search).get('ask')).toBe('About Kopi (Rp25.000, 5 Dec): ');
    expect(new URLSearchParams(t.search).has('send')).toBe(false);
  });
  it('the lead date gains a year outside the current year', () => {
    const now = new Date(2026, 11, 5);
    expect(askLeadDate(new Date(2026, 0, 3), now)).toBe('d MMM');
    expect(askLeadDate(new Date(2025, 11, 31), now)).toBe('d MMM yyyy');
  });
});

describe('AO-2 / AO-4 start from params', () => {
  it('send=1 auto-sends and leaves the composer empty', () => {
    expect(startFromParams('hello', '1')).toEqual({ composer: '', autoSend: 'hello' });
  });
  it('without send the text pre-fills the composer', () => {
    expect(startFromParams('About x: ', null)).toEqual({ composer: 'About x: ', autoSend: null });
  });
  it('blank auto-send does nothing; ask is cut to 500 characters', () => {
    expect(startFromParams('  ', '1').autoSend).toBeNull();
    expect(startFromParams('a'.repeat(900), null).composer).toHaveLength(ASK_MAX);
    expect(startFromParams(null, null)).toEqual({ composer: '', autoSend: null });
  });
});

describe('AO-T4 launcher order', () => {
  it('ask first while empty, last once typed', () => {
    expect(launcherOrder(['a', 'b'], '', 'ASK')).toEqual(['ASK', 'a', 'b']);
    expect(launcherOrder(['a', 'b'], 'x', 'ASK')).toEqual(['a', 'b', 'ASK']);
    expect(launcherOrder([], '  ', 'ASK')).toEqual(['ASK']);
  });
});

describe('AO-5 welcome greeting thresholds', () => {
  it.each([[0, 'night'], [3, 'night'], [4, 'morning'], [10, 'morning'], [11, 'midday'], [14, 'midday'], [15, 'afternoon'], [17, 'afternoon'], [18, 'evening'], [23, 'evening']] as const)(
    'hour %i → %s', (h, k) => expect(greetingKey(h)).toBe(k));
});

describe('AO-8 SSE parsing', () => {
  it('splits complete events and keeps the tail', () => {
    const { events, rest } = readSse('event: thread\ndata: {"id":"t1"}\n\nevent: text\ndata: {"id":"a","te');
    expect(events).toEqual([{ event: 'thread', data: '{"id":"t1"}' }]);
    expect(rest).toBe('event: text\ndata: {"id":"a","te');
  });
  it('ignores comments, joins multi-line data, handles CRLF, defaults to message', () => {
    const { events } = readSse(': ping\r\n\r\ndata: a\r\ndata: b\r\n\r\n');
    expect(events).toEqual([{ event: 'message', data: 'a\nb' }]);
  });
  it('maps known events and rejects malformed ones', () => {
    expect(agentEvent({ event: 'thread', data: '{"id":"t1"}' })).toEqual({ type: 'thread', id: 't1' });
    expect(agentEvent({ event: 'text', data: '{"id":"a","text":"Hi"}' })).toEqual({ type: 'text', id: 'a', text: 'Hi' });
    expect(agentEvent({ event: 'drop', data: '{"id":"a"}' })).toEqual({ type: 'drop', id: 'a' });
    expect(agentEvent({ event: 'done', data: '{}' })).toBe('done');
    expect(agentEvent({ event: 'error', data: '{"error":"x"}' })).toBe('error');
    expect(agentEvent({ event: 'item', data: '{"id":"x"}' })).toBeUndefined(); // no kind
    expect(agentEvent({ event: 'thread', data: '{}' })).toBeUndefined();
    expect(agentEvent({ event: 'text', data: 'not json' })).toBeUndefined();
    expect(agentEvent({ event: 'text', data: 'null' })).toBeUndefined();
    expect(agentEvent({ event: 'unknown', data: '{"id":"a"}' })).toBeUndefined();
  });
});

describe('AO-9 applying events to the thread', () => {
  it('thread sets the id once', () => {
    const th = applyEvent(EMPTY_THREAD, { type: 'thread', id: 't1' });
    expect(th.id).toBe('t1');
    expect(applyEvent(th, { type: 'thread', id: 't2' }).id).toBe('t1');
  });
  it("the server's user item replaces the local bubble", () => {
    const th = withItem(null, localUserItem('hi', 1));
    const next = applyEvent(th, { type: 'item', item: user('u1') });
    expect(next.items.map((x) => x.id)).toEqual(['u1']);
  });
  it('an item with a known id is replaced in place; new ones append', () => {
    let th = withItem(null, asst('a', 'x'));
    th = applyEvent(th, { type: 'item', item: asst('a', 'y') });
    th = applyEvent(th, { type: 'item', item: tool('t') });
    expect(th.items).toHaveLength(2);
    expect((th.items[0] as { text: string }).text).toBe('y');
  });
  it('text appends to the assistant item, creating it if needed; drop removes', () => {
    let th = applyEvent(EMPTY_THREAD, { type: 'text', id: 'a', text: 'Hel' });
    th = applyEvent(th, { type: 'text', id: 'a', text: 'lo' });
    expect((th.items[0] as { text: string }).text).toBe('Hello');
    expect(applyEvent(th, { type: 'drop', id: 'a' }).items).toEqual([]);
  });
  it('text for a non-assistant item is ignored', () => {
    const th = withItem(null, tool('t'));
    expect(applyEvent(th, { type: 'text', id: 't', text: 'x' })).toBe(th);
  });
});

describe('AO-10 timeline', () => {
  it('groups consecutive tools into one trail', () => {
    const e = entriesOf([user('u'), tool('t1'), tool('t2'), asst('a', 'x'), tool('t3')]);
    expect(e.map((x) => x.kind)).toEqual(['user', 'tools', 'assistant', 'tools']);
    expect((e[1] as { items: ToolItem[] }).items).toHaveLength(2);
  });
  it('trail lead: latest label while running or alone, else a count', () => {
    expect(trailLead([tool('a', 'A'), tool('b', 'B')], true)).toEqual({ label: 'B' });
    expect(trailLead([tool('a', 'A')], false)).toEqual({ label: 'A' });
    expect(trailLead([tool('a', 'A'), tool('b', 'B')], false)).toEqual({ count: 2 });
  });
  it('typing dots show while running until assistant text arrives', () => {
    expect(showTyping([user('u')], true)).toBe(true);
    expect(showTyping([user('u'), asst('a', '  ')], true)).toBe(true);
    expect(showTyping([user('u'), asst('a', 'Hi')], true)).toBe(false);
    expect(showTyping([user('u')], false)).toBe(false);
  });
  it('typewriter step: at least 2, a sixth of the rest, never past the end', () => {
    expect(typedStep(0, 60)).toBe(10);
    expect(typedStep(0, 6)).toBe(2);
    expect(typedStep(59, 60)).toBe(60);
  });
});

describe('AO-14 action results', () => {
  it('result line', () => {
    expect(resultText(undefined)).toBe('');
    expect(resultText('ok')).toBe('ok');
    expect(resultText(3)).toBe('3');
    expect(resultText({ error: 'gone' })).toBe('gone');
    expect(resultText({ added: 2 })).toBe('+2');
    expect(resultText({ rows: 4 })).toBe('4 rows');
    expect(resultText({ other: 1 })).toBe('');
  });
  it('only https result links open', () => {
    expect(resultUrl({ url: 'https://docs.google.com/x' })).toBe('https://docs.google.com/x');
    expect(resultUrl({ url: 'http://x' })).toBeUndefined();
    expect(resultUrl({ url: 'javascript:alert(1)' })).toBeUndefined();
  });
  it('status tone', () => {
    expect(statusTone('done')).toBe('good');
    expect(statusTone('approved')).toBe('good');
    expect(statusTone('failed')).toBe('bad');
    expect(statusTone('declined')).toBe('plain');
  });
});

describe('AO-12 error copy', () => {
  it.each([['rate_limited', 'agent.err.rateLimited'], ['busy', 'agent.err.busy'], ['network', 'agent.err.noConnection'], ['ai_failed', 'agent.err.generic'], ['', 'agent.err.generic']] as const)(
    '%s → %s', (code, key) => expect(errorKey(code)).toBe(key));
});

describe('AO-11 inline markdown', () => {
  it('drops an unclosed ** and a half-written link while streaming', () => {
    expect(closedBold('a **b** c **d')).toBe('a **b** c d');
    expect(closedBold('**a**')).toBe('**a**');
    expect(closedLinks('see [Kopi Ka')).toBe('see ');
    expect(closedLinks('see [Kopi](https://maps.g')).toBe('see ');
    expect(closedLinks('see [Kopi](https://maps.google.com/?q=1) ok')).toBe('see [Kopi](https://maps.google.com/?q=1) ok');
  });
  it('only Google Maps links are tappable', () => {
    expect(mapsLink('https://maps.google.com/?q=x')).toBeDefined();
    expect(mapsLink('https://www.google.com/maps/search/?api=1&query=x')).toBeDefined();
    expect(mapsLink('https://maps.app.goo.gl/abc')).toBeDefined();
    expect(mapsLink('https://example.com/maps')).toBeUndefined();
    expect(mapsLink('http://maps.google.com/')).toBeUndefined();
    expect(spansOf('[Shop](https://evil.example)')).toEqual([{ text: 'Shop' }]);
  });
  it('bold spans and bare maps urls with trailing punctuation', () => {
    expect(spansOf('a **b** c')).toEqual([{ text: 'a ' }, { text: 'b', bold: true }, { text: ' c' }]);
    const s = spansOf('Go https://www.google.com/maps/search/?api=1&query=Kopi%20Kenangan,Jakarta.');
    expect(s[1]).toMatchObject({ text: 'Kopi Kenangan', url: expect.stringContaining('google.com/maps') });
    expect(s[2]).toEqual({ text: '.' });
    expect(spansOf('see https://example.com/x, ok')).toEqual([{ text: 'see ' }, { text: 'https://example.com/x' }, { text: ',' }, { text: ' ok' }]);
  });
  it('a line holding one maps link becomes a link row (note ≤ 60 chars)', () => {
    expect(linkLine('- [Kopi Ka](https://maps.google.com/?q=1) (open till 10)')).toEqual({ label: 'Kopi Ka', url: 'https://maps.google.com/?q=1', note: 'open till 10' });
    expect(linkLine(`[K](https://maps.google.com/?q=1) ${'x'.repeat(61)}`)).toBeUndefined();
    expect(linkLine('no link here')).toBeUndefined();
  });
  it('blank-line runs collapse to one and the text is trimmed', () => {
    expect(richLines('\n\na\n\n\n\nb\n')).toEqual(['a', '', 'b']);
  });
});

describe('AO-13 card date range', () => {
  const now = new Date(2026, 11, 5);
  it('same day, same month, across months, other year', () => {
    expect(rangeText('2026-12-05', '2026-12-05', 'en', now)).toBe('5 Dec');
    expect(rangeText('2026-12-01', '2026-12-05', 'en', now)).toBe('1–5 Dec');
    expect(rangeText('2026-11-28', '2026-12-05', 'en', now)).toBe('28 Nov – 5 Dec');
    expect(rangeText('2025-12-01', '2025-12-31', 'id', now)).toBe('1–31 Des 2025');
    expect(rangeText('2026-05-01', '2026-08-31', 'id', now)).toBe('1 Mei – 31 Agu');
  });
});

// Ask Oyenza server: contract tests (CLONE_SPEC §7.9 AO-7…AO-9, AO-12, AO-14…AO-17). The model is a fake fetch.
import { describe, expect, it, vi } from 'vitest';
import { handleAgentRequest, money, proposeAction, rangeText, readHistory, readSnapshot, readTurn, runTool, runTurn, systemPrompt, type Snapshot } from './agent';
import { readSse } from '../src/lib/agentModel';

const snap: Snapshot = {
  spaceId: 's1', currency: 'IDR', mode: 'cashflow', today: '2026-12-05', weekStart: '2026-11-30',
  period: { start: '2026-12-01', end: '2026-12-31' }, defaultWalletId: 'w1',
  categories: [
    { id: 'food', name: 'Food', kind: 'expense', emoji: '🍜', budget: 100_000 },
    { id: 'move', name: 'Transport', kind: 'expense', budget: 1_000_000 },
    { id: 'pay', name: 'Salary', kind: 'income' },
  ],
  wallets: [{ id: 'w1', name: 'Cash', type: 'cash', balance: 50_000 }, { id: 'w2', name: 'GoPay', type: 'ewallet', balance: -10_000 }],
  transactions: [
    { id: 't1', day: '2026-12-05', time: '08:10', type: 'expense', amount: 25_000, title: 'Kopi', categoryId: 'food', walletId: 'w1' },
    { id: 't2', day: '2026-12-04', type: 'expense', amount: 60_000, title: 'Lunch', categoryId: 'food', walletId: 'w2' },
    { id: 't3', day: '2026-12-02', type: 'expense', amount: 30_000, title: 'Grab', categoryId: 'move', walletId: 'w2' },
    { id: 't4', day: '2026-12-01', type: 'income', amount: 8_000_000, title: 'Gaji', categoryId: 'pay', walletId: 'w1' },
    { id: 't5', day: '2026-11-20', type: 'expense', amount: 99_000, title: 'Old', categoryId: 'food', walletId: 'w1' },
  ],
  subscriptions: [
    { name: 'Netflix', amount: 186_000, cycle: 'monthly', monthly: 186_000, next: '2026-12-08' },
    { name: 'iCloud', amount: 150_000, cycle: 'yearly', monthly: 12_500, next: '2027-03-01' },
  ],
};

// ---------- validation ----------
describe('readSnapshot / readHistory / readTurn (client data is untrusted)', () => {
  it('needs today and the period', () => {
    expect(() => readSnapshot({})).toThrow();
    expect(() => readSnapshot({ today: '2026-12-05' })).toThrow();
    expect(() => readSnapshot(null)).toThrow();
  });
  it('drops junk rows, clamps types and defaults the currency', () => {
    const s = readSnapshot({
      today: '2026-12-05', period: { start: '2026-12-01', end: '2026-12-31' }, currency: 'idr; drop',
      categories: [{ id: 'c', name: 'Food', kind: 'expense', budget: '5000' }, { id: 'x', name: 'Bad', kind: 'nope' }],
      transactions: [{ id: 't', day: '2026-12-05', amount: -5000, time: '9:00' }, { id: 'u', day: 'bad', amount: 1 }, { id: 'v', day: '2026-12-01', amount: 'NaN' }],
    });
    expect(s.currency).toBe('IDR');
    expect(s.categories).toEqual([{ id: 'c', name: 'Food', kind: 'expense', budget: 5000, emoji: undefined, color: undefined }]);
    expect(s.transactions).toHaveLength(1);
    expect(s.transactions[0]).toMatchObject({ amount: 5000, type: 'expense', time: undefined });
    expect(s.weekStart).toBe('2026-12-05');
  });
  it('history keeps the last 40 known items and strips action payloads', () => {
    const many = Array.from({ length: 45 }, (_, i) => ({ kind: 'user', id: `u${i}`, text: 'x', at: '' }));
    expect(readHistory(many)).toHaveLength(40);
    expect(readHistory([{ kind: 'evil', id: 'e' }, { kind: 'user' }])).toEqual([]);
    const [a] = readHistory([{ kind: 'action', id: 'a', tool: 'set_budget', title: 'T', status: 'weird', payload: { tool: 'set_budget' }, result: { added: 2, junk: 1 } }]);
    expect(a).toEqual({ kind: 'action', id: 'a', tool: 'set_budget', title: 'T', detail: undefined, status: 'pending', result: { added: 2 } });
  });
  it('a turn needs text or a decision; text is cut to 500', () => {
    expect(() => readTurn({ snapshot: snap })).toThrow();
    expect(readTurn({ snapshot: snap, text: 'y'.repeat(900) }).text).toHaveLength(500);
    const d = readTurn({ snapshot: snap, decision: { actionId: 'a1', approve: 'yes' } });
    expect(d.decision).toEqual({ actionId: 'a1', approve: false, result: undefined }); // only `true` approves
    expect(readTurn({ snapshot: snap, text: 'hi', lang: 'fr' }).lang).toBe('en');
  });
});

describe('systemPrompt reply language (U-22: the clone follows the language the user wrote in)', () => {
  it('tells the model to answer in the latest message language, app language only as fallback', () => {
    const en = systemPrompt(snap, 'en');
    const id = systemPrompt(snap, 'id');
    for (const p of [en, id]) expect(p).toContain("Reply in the language of the user's latest message");
    expect(en).toContain('use English');
    expect(id).toContain('use Indonesian');
    expect(en).not.toContain('Reply in English');
  });
});

describe('formatting', () => {
  it('money per language', () => {
    expect(money(25000, 'IDR', 'id')).toBe('Rp25.000');
    expect(money(1234.5, 'USD', 'en')).toBe('$1,234.50');
    expect(money(-1000, 'IDR', 'en')).toBe('-Rp1,000');
  });
  it('rangeText', () => {
    expect(rangeText('2026-12-01', '2026-12-05', 'en', '2026-12-05')).toBe('1–5 Dec');
    expect(rangeText('2025-11-28', '2026-01-02', 'id', '2026-12-05')).toBe('28 Nov 2025 – 2 Jan');
  });
});

// ---------- read tools ----------
describe('runTool', () => {
  it('spending_breakdown defaults to this period up to today, by category', () => {
    const r = runTool('spending_breakdown', {}, snap, 'en');
    expect(r.label).toBe('Checked spending by category, 1–5 Dec');
    expect(r.card).toMatchObject({ kind: 'categories', total: 115_000, count: 3, start: '2026-12-01', end: '2026-12-05' });
    expect((r.card as { rows: Array<{ name: string; total: number }> }).rows.map((x) => [x.name, x.total])).toEqual([['Food', 85_000], ['Transport', 30_000]]);
  });
  it('breakdown by merchant and swapped dates', () => {
    const r = runTool('spending_breakdown', { by: 'merchants', from: '2026-12-05', to: '2026-11-01' }, snap, 'id');
    expect(r.label).toBe('Cek pengeluaran per merchant, 1 Nov – 5 Des');
    expect((r.card as { rows: unknown[] }).rows).toHaveLength(4);
  });
  it('no rows → no card', () => {
    expect(runTool('spending_breakdown', { from: '2020-01-01', to: '2020-01-02' }, snap, 'en').card).toBeUndefined();
  });
  it('list_transactions: newest first, filters, limit clamp', () => {
    const r = runTool('list_transactions', { category: 'food' }, snap, 'en');
    const data = r.data as { transactions: Array<{ id: string }>; count: number };
    expect(data.transactions.map((t) => t.id)).toEqual(['t1', 't2']);
    expect(r.card).toMatchObject({ kind: 'transactions', title: 'Food', more: 0 });
    const lim = runTool('list_transactions', { from: '2026-01-01', limit: 999 }, snap, 'en').data as { transactions: unknown[] };
    expect(lim.transactions.length).toBeLessThanOrEqual(50);
    expect((runTool('list_transactions', { search: 'grab' }, snap, 'en').data as { count: number }).count).toBe(1);
  });
  it('spending_trend: days up to 31, weeks start Monday, future buckets flagged', () => {
    const days = runTool('spending_trend', { from: '2026-12-01', to: '2026-12-07' }, snap, 'en');
    expect(days.card).toMatchObject({ kind: 'days', sum: 115_000 });
    const bars = (days.card as { bars: Array<{ start: string; future?: boolean }> }).bars;
    expect(bars).toHaveLength(7);
    expect(bars[5].future).toBe(true);
    const weeks = runTool('spending_trend', { from: '2026-10-01', to: '2026-12-05' }, snap, 'en');
    expect(weeks.card?.kind).toBe('weeks');
    expect((weeks.card as { bars: Array<{ start: string }> }).bars[0].start).toBe('2026-09-28'); // a Monday
    expect(runTool('spending_trend', { from: '2026-01-01', to: '2026-12-05' }, snap, 'en').card?.kind).toBe('months');
  });
  it('subscriptions sorted by next bill, monthly total and due this week', () => {
    const r = runTool('subscriptions', {}, snap, 'en');
    expect(r.card).toMatchObject({ kind: 'subscriptions', monthly: 198_500, active: 2, due: 1 });
  });
  it('budgets: over / near (≥80%) / ok for this period', () => {
    const r = runTool('budgets', {}, snap, 'en');
    const rows = (r.card as { rows: Array<{ name: string; status: string; left: number }>; day: number; days: number });
    expect(rows.rows.map((x) => [x.name, x.status])).toEqual([['Food', 'near'], ['Transport', 'ok']]);
    expect([rows.day, rows.days]).toEqual([5, 31]);
    const over = runTool('budgets', {}, { ...snap, categories: [{ ...snap.categories[0], budget: 50_000 }] }, 'en');
    expect((over.card as { rows: Array<{ status: string; left: number }> }).rows[0]).toMatchObject({ status: 'over', left: -35_000 });
  });
  it('balances: total in cash-flow spaces, a note in expense spaces', () => {
    expect(runTool('balances', {}, snap, 'en').card).toMatchObject({ kind: 'balances', total: 40_000 });
    const e = runTool('balances', {}, { ...snap, mode: 'expense' }, 'en');
    expect(e.card).toBeUndefined();
    expect(e.data).toHaveProperty('note');
  });
});

// ---------- action proposals ----------
describe('proposeAction (AO-14: cards only propose)', () => {
  it('add_transactions resolves names, defaults wallet and clamps future dates', () => {
    const p = proposeAction('add_transactions', { transactions: [
      { type: 'expense', amount: 20000, title: 'Bakso', category: 'food', date: '2027-01-01' },
      { type: 'income', amount: 5, title: 'Tip', wallet: 'gopay' },
      { type: 'expense', amount: -1, title: 'bad' },
    ] }, snap, 'en');
    if ('error' in p) throw new Error(p.error);
    expect(p.title).toBe('Log 2 transactions');
    expect(p.payload).toEqual({ tool: 'add_transactions', transactions: [
      { type: 'expense', amount: 20000, title: 'Bakso', categoryId: 'food', walletId: 'w1', date: '2026-12-05', note: undefined },
      { type: 'income', amount: 5, title: 'Tip', categoryId: undefined, walletId: 'w2', date: '2026-12-05', note: undefined },
    ] });
    expect(p.detail.split('\n')[0]).toBe('Bakso · Rp20,000 · 5 Dec · Food · Cash');
  });
  it('income becomes expense in an expense-only space', () => {
    const p = proposeAction('add_transactions', { transactions: [{ type: 'income', amount: 5, title: 'x' }] }, { ...snap, mode: 'expense' }, 'en');
    expect('payload' in p && p.payload.tool === 'add_transactions' && p.payload.transactions[0].type).toBe('expense');
  });
  it('nothing valid → error for the model', () => {
    expect(proposeAction('add_transactions', { transactions: [] }, snap, 'en')).toHaveProperty('error');
    expect(proposeAction('add_transactions', { transactions: [{ amount: 5 }] }, { ...snap, defaultWalletId: '' }, 'en')).toHaveProperty('error');
  });
  it('update_transactions needs known ids and a real change', () => {
    const p = proposeAction('update_transactions', { changes: [{ id: 't1', category: 'Transport' }, { id: 'nope', title: 'x' }, { id: 't2', title: 'Lunch' }] }, snap, 'en');
    if ('error' in p) throw new Error(p.error);
    expect(p.title).toBe('Change 1 transaction');
    expect(p.payload).toEqual({ tool: 'update_transactions', changes: [{ id: 't1', patch: { categoryId: 'move' } }] });
    expect(proposeAction('update_transactions', { changes: [{ id: 'nope' }] }, snap, 'en')).toHaveProperty('error');
  });
  it('set_budget: expense category only, 0 removes', () => {
    expect(proposeAction('set_budget', { category: 'Food', amount: 200000 }, snap, 'en')).toMatchObject({ title: 'Set the Food budget to Rp200,000 a period', payload: { categoryId: 'food', amount: 200000 } });
    expect(proposeAction('set_budget', { category: 'Food', amount: 0 }, snap, 'id')).toMatchObject({ title: 'Hapus anggaran Food' });
    expect(proposeAction('set_budget', { category: 'Salary', amount: 1 }, snap, 'en')).toHaveProperty('error');
    expect(proposeAction('set_budget', { category: 'Food', amount: -1 }, snap, 'en')).toHaveProperty('error');
  });
});

// ---------- the turn ----------
type Reply = { content?: string; tool_calls?: Array<{ id: string; name: string; args: unknown }> } | { status: number };
function fakeModel(replies: Reply[]) {
  const bodies: Array<Record<string, unknown>> = [];
  const f = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    const r = replies.shift() ?? { content: '' };
    if ('status' in r) return new Response('{}', { status: r.status });
    return new Response(JSON.stringify({ choices: [{ message: { content: r.content ?? null, tool_calls: r.tool_calls?.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) } }] }), { status: 200 });
  });
  return { f: f as unknown as typeof fetch, bodies, calls: f };
}
const env = { DEEPSEEK_API_KEY: 'k' };
async function turn(input: Parameters<typeof runTurn>[0], replies: Reply[]) {
  const events: Array<[string, Record<string, unknown>]> = [];
  const m = fakeModel(replies);
  await runTurn(input, (e, d) => events.push([e, d as Record<string, unknown>]), { env, f: m.f, provider: 'deepseek', now: () => new Date('2026-12-05T10:00:00Z') });
  return { events, ...m };
}
const base = { history: [], snapshot: snap, lang: 'en' as const };

describe('runTurn (AO-8 event order)', () => {
  it('thread → user → tool → assistant with visuals → done', async () => {
    const { events, bodies } = await turn({ ...base, text: 'How much this week?' }, [
      { tool_calls: [{ id: 'c1', name: 'spending_breakdown', args: { from: '2026-11-30' } }] },
      { content: 'You spent **Rp115,000** this week.' },
    ]);
    expect(events.map(([e, d]) => (e === 'item' ? `item:${d.kind}` : e))).toEqual(['thread', 'item:user', 'item:tool', 'item:assistant', 'done']);
    expect(events[2][1].label).toBe('Checked spending by category, 30 Nov – 5 Dec');
    expect((events[3][1].visuals as unknown[])).toHaveLength(1);
    expect(events[4][1].id).toBe(events[0][1].id);
    expect(bodies[0]).toMatchObject({ temperature: 0.3, thinking: { type: 'disabled' }, tool_choice: 'auto' });
    expect((bodies[1].messages as Array<{ role: string }>).map((x) => x.role)).toEqual(['system', 'user', 'assistant', 'tool']);
  });
  it('keeps the thread id it was given', async () => {
    const { events } = await turn({ ...base, threadId: 'th_1', text: 'hi' }, [{ content: 'Hello!' }]);
    expect(events[0]).toEqual(['thread', { id: 'th_1' }]);
  });
  it('action cards come after the answer, pending, with a payload', async () => {
    const { events } = await turn({ ...base, text: 'log bakso 20k' }, [
      { tool_calls: [{ id: 'c1', name: 'add_transactions', args: { transactions: [{ type: 'expense', amount: 20000, title: 'Bakso', category: 'Food' }] } }] },
      { content: 'Here it is — confirm to save.' },
    ]);
    const kinds = events.map(([e, d]) => (e === 'item' ? d.kind : e));
    expect(kinds).toEqual(['thread', 'user', 'assistant', 'action', 'done']);
    expect(events[3][1]).toMatchObject({ status: 'pending', title: 'Log 1 transaction', tool: 'add_transactions' });
    expect(events[3][1].payload).toBeDefined();
  });
  it('only the last card of each kind is shown, at most three', async () => {
    const { events } = await turn({ ...base, text: 'everything' }, [
      { tool_calls: [{ id: 'a', name: 'spending_breakdown', args: {} }, { id: 'b', name: 'spending_breakdown', args: { by: 'categories', category: 'Food' } }] },
      { tool_calls: [{ id: 'c', name: 'subscriptions', args: {} }, { id: 'd', name: 'budgets', args: {} }, { id: 'e', name: 'balances', args: {} }] },
      { content: 'Done.' },
    ]);
    const assistant = events.find(([e, d]) => e === 'item' && d.kind === 'assistant')![1];
    expect((assistant.visuals as Array<{ kind: string }>).map((c) => c.kind)).toEqual(['subscriptions', 'budgets', 'balances']);
  });
  it('stops offering tools after five rounds', async () => {
    const loop = Array.from({ length: 5 }, (_, i) => ({ tool_calls: [{ id: `c${i}`, name: 'budgets', args: {} }] }));
    const { bodies, events } = await turn({ ...base, text: 'loop' }, [...loop, { content: 'ok' }]);
    expect(bodies).toHaveLength(6);
    expect(bodies[5].tools).toBeUndefined();
    expect(events.at(-1)![0]).toBe('done');
  });
  it('an empty model answer gets the fallback line', async () => {
    const { events } = await turn({ ...base, lang: 'id', text: 'hm' }, [{ content: '  ' }]);
    expect(events[2][1].text).toBe('Aku belum bisa menjawabnya. Coba tanya dengan cara lain.');
  });
  it('unknown tools are answered with an error, not run', async () => {
    const { events, bodies } = await turn({ ...base, text: 'x' }, [{ tool_calls: [{ id: 'c', name: 'read_gmail', args: {} }] }, { content: 'I can’t read email.' }]);
    expect(events.filter(([e, d]) => e === 'item' && d.kind === 'tool')).toHaveLength(0);
    expect(JSON.stringify(bodies[1].messages)).toContain('No tool named read_gmail');
  });
  it('AO-12: 429 → rate_limited error event; other failures → ai_failed; fetch failure → network', async () => {
    expect((await turn({ ...base, text: 'x' }, [{ status: 429 }])).events.at(-1)).toEqual(['error', { error: 'rate_limited' }]);
    expect((await turn({ ...base, text: 'x' }, [{ status: 500 }])).events.at(-1)).toEqual(['error', { error: 'ai_failed' }]);
    const events: Array<[string, unknown]> = [];
    await runTurn({ ...base, text: 'x' }, (e, d) => events.push([e, d]), { env, f: (async () => { throw new TypeError('down'); }) as unknown as typeof fetch, provider: 'deepseek' });
    expect(events.at(-1)).toEqual(['error', { error: 'network' }]);
  });
  it('no key → ai_not_configured', async () => {
    const events: Array<[string, unknown]> = [];
    await runTurn({ ...base, text: 'x' }, (e, d) => events.push([e, d]), { env: {}, f: fetch, provider: 'deepseek' });
    expect(events.at(-1)).toEqual(['error', { error: 'ai_not_configured' }]);
  });
});

describe('runTurn decision path (AO-15)', () => {
  const card = { kind: 'action' as const, id: 'act1', tool: 'set_budget', title: 'Set the Food budget', status: 'pending' as const };
  it('confirm → done item, then a short reply, no tools offered', async () => {
    const { events, bodies } = await turn({ ...base, threadId: 'th', decision: { actionId: 'act1', approve: true }, history: [card] }, [{ content: 'Saved!' }]);
    expect(events.map(([e, d]) => (e === 'item' ? `${d.kind}:${d.status ?? ''}` : e))).toEqual(['thread', 'action:done', 'assistant:', 'done']);
    expect(bodies[0].tools).toBeUndefined();
  });
  it('cancel → declined; an error result → failed', async () => {
    expect((await turn({ ...base, decision: { actionId: 'act1', approve: false }, history: [card] }, [{ content: 'ok' }])).events[1][1].status).toBe('declined');
    const failed = await turn({ ...base, decision: { actionId: 'act1', approve: true, result: { error: 'gone' } }, history: [card] }, [{ content: 'ok' }]);
    expect(failed.events[1][1]).toMatchObject({ status: 'failed', result: { error: 'gone' } });
  });
  it('an unknown card → not_found error', async () => {
    const { events } = await turn({ ...base, decision: { actionId: 'zzz', approve: true }, history: [card] }, []);
    expect(events.at(-1)).toEqual(['error', { error: 'not_found' }]);
  });
});

// ---------- HTTP ----------
describe('handleAgentRequest', () => {
  const post = (body: unknown, headers: Record<string, string> = {}) => new Request('http://x/api/agent/turn', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  it('status reports whether a key exists (AO-3)', async () => {
    const on = await handleAgentRequest(new Request('http://x/api/agent/status'), env, fetch, { requireAuth: false });
    expect(await on.json()).toEqual({ enabled: true, followUps: false });
    const off = await handleAgentRequest(new Request('http://x/api/agent/status'), {}, fetch, { requireAuth: false });
    expect(await off.json()).toEqual({ enabled: false, followUps: false });
  });
  it('requires sign-in by default (deployed)', async () => {
    const r = await handleAgentRequest(new Request('http://x/api/agent/status'), env);
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: 'signed_out' });
  });
  it('rejects wrong methods, routes, content types and bodies', async () => {
    const o = { requireAuth: false };
    expect((await handleAgentRequest(new Request('http://x/api/agent/turn'), env, fetch, o)).status).toBe(405);
    expect((await handleAgentRequest(new Request('http://x/api/agent/other'), env, fetch, o)).status).toBe(404);
    expect((await handleAgentRequest(new Request('http://x/api/agent/turn', { method: 'POST', body: 'x' }), env, fetch, o)).status).toBe(415);
    expect((await handleAgentRequest(post({ text: 'hi' }), env, fetch, o)).status).toBe(400); // no snapshot
  });
  it('streams the turn as SSE', async () => {
    const m = fakeModel([{ content: 'Hello!' }]);
    const r = await handleAgentRequest(post({ text: 'hi', snapshot: snap, history: [] }), env, m.f, { requireAuth: false });
    expect(r.headers.get('content-type')).toContain('text/event-stream');
    expect(r.headers.get('cache-control')).toBe('no-store');
    const { events, rest } = readSse(await r.text());
    expect(rest).toBe('');
    expect(events.map((e) => e.event)).toEqual(['thread', 'item', 'item', 'done']);
    expect(JSON.parse(events[2].data)).toMatchObject({ kind: 'assistant', text: 'Hello!' });
  });
});

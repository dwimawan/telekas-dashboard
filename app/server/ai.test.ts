import { describe, expect, it, vi } from 'vitest';
import { handleAi, notePrompt, readContext, textProvider, toDrafts, type AiContext } from './ai';
import { encodeWav } from '../src/lib/ai';

const ctx: AiContext = {
  lang: 'id', currency: 'IDR', today: '2026-12-02',
  categories: [
    { id: 'c1', name: 'Coffee', kind: 'expense' }, { id: 'c2', name: 'Transport', kind: 'expense' }, { id: 'c3', name: 'Salary', kind: 'income' },
  ],
  wallets: [{ id: 'w1', name: 'Cash', type: 'cash' }, { id: 'w2', name: 'GoPay', type: 'ewallet' }],
};
const body = (extra: Record<string, unknown>) => ({ ...ctx, ...extra });
const geminiReply = (json: unknown) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'thinking…', thought: true }, { text: JSON.stringify(json) }] } }] }), { status: 200 });

describe('toDrafts (model output is untrusted)', () => {
  it('maps names to ids, clamps dates, rounds and drops junk', () => {
    const out = toDrafts([
      { type: 'expense', amount: 20000.4, title: 'Kopi', category: 'coffee', wallet: 'gopay', date: '2026-12-01' },
      { type: 'income', amount: '8000000', title: 'Gaji', category: 'Coffee', wallet: 'Bank X', date: '2027-01-01' },
      { type: 'weird', amount: -5, title: '  Parkir\n', category: 'Transport', date: 'kemarin' },
      { type: 'expense', amount: null, title: '' },
      'not an object',
    ], ctx);
    expect(out).toEqual([
      { type: 'expense', amount: 20000, title: 'Kopi', categoryId: 'c1', walletId: 'w2', date: '2026-12-01' },
      { type: 'income', amount: 8000000, title: 'Gaji', categoryId: undefined, walletId: undefined, date: '2026-12-02' }, // expense category never on income; future date → today
      { type: 'expense', amount: null, title: 'Parkir', categoryId: 'c2', walletId: undefined, date: '2026-12-02' },
    ]);
  });
  it('keeps cents for decimal currencies and caps the list at 20', () => {
    expect(toDrafts([{ type: 'expense', amount: 4.567, title: 'Tea' }], { ...ctx, currency: 'USD' })[0].amount).toBe(4.57);
    expect(toDrafts(Array.from({ length: 30 }, () => ({ title: 'x', amount: 1 })), ctx)).toHaveLength(20);
  });
});

describe('readContext and prompt', () => {
  it('sanitises the request context', () => {
    const c = readContext({ lang: 'fr', currency: 'idr', today: '2026-02-30', categories: [{ id: 'a', name: 'A', kind: 'bogus' }, 3], wallets: [{ id: 'w', name: 'W' }] });
    expect(c.lang).toBe('en');
    expect(c.currency).toBe('IDR');
    expect(c.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(c.today).not.toBe('2026-02-30');
    expect(c.categories).toEqual([]);
    expect(c.wallets).toEqual([{ id: 'w', name: 'W', type: '' }]);
  });
  it('lists categories per type and today', () => {
    const p = notePrompt(ctx);
    expect(p).toContain('Today is 2026-12-02 (Wednesday)');
    expect(p).toContain('Expense: ["Coffee","Transport"]');
    expect(p).toContain('Income: ["Salary"]');
  });
});

describe('handleAi', () => {
  const env = { GEMINI_API_KEY: 'g-key', DEEPSEEK_API_KEY: 'd-key' };

  it('parses a note with Gemini, skipping thought parts', async () => {
    const f = vi.fn(async () => geminiReply({ transactions: [{ type: 'expense', amount: 5000, title: 'Parkir', category: 'Transport', wallet: '', date: '2026-12-02' }] }));
    const r = await handleAi('parse', body({ text: 'parkir 5rb' }), env, f as unknown as typeof fetch);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ provider: 'gemini', drafts: [{ type: 'expense', amount: 5000, title: 'Parkir', categoryId: 'c2', walletId: undefined, date: '2026-12-02' }] });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('g-key');
    expect(JSON.parse(String(init.body)).contents[0].parts[0].text).toBe('parkir 5rb');
  });

  it('uses DeepSeek for text when chosen', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"transactions":[]}' } }] })));
    const r = await handleAi('parse', body({ text: 'halo' }), { ...env, AI_PROVIDER: 'deepseek' }, f as unknown as typeof fetch);
    expect(r).toEqual({ status: 200, json: { drafts: [], provider: 'deepseek' } });
    expect(String((f.mock.calls[0] as unknown as [string])[0])).toContain('api.deepseek.com/chat/completions');
  });

  it('maps provider failures to stable codes', async () => {
    const reply = (status: number) => vi.fn(async () => new Response('{}', { status })) as unknown as typeof fetch;
    expect(await handleAi('parse', body({ text: 'x' }), env, reply(429))).toEqual({ status: 429, json: { error: 'ai_rate_limited' } });
    expect(await handleAi('parse', body({ text: 'x' }), env, reply(403))).toEqual({ status: 502, json: { error: 'ai_key_rejected' } });
    const offline = vi.fn(async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    expect(await handleAi('parse', body({ text: 'x' }), env, offline)).toEqual({ status: 502, json: { error: 'ai_unreachable' } });
    const garbage = vi.fn(async () => geminiReply('nope')) as unknown as typeof fetch;
    expect(await handleAi('parse', body({ text: 'x' }), env, garbage)).toEqual({ status: 502, json: { error: 'ai_unreadable' } });
  });

  it('rejects bad input before calling any provider', async () => {
    const f = vi.fn() as unknown as typeof fetch;
    expect((await handleAi('parse', body({ text: '' }), env, f)).status).toBe(400);
    expect((await handleAi('parse', body({ text: 'x'.repeat(1001) }), env, f)).status).toBe(400);
    expect((await handleAi('receipt', body({ image: 'abc', mimeType: 'text/html' }), env, f)).status).toBe(400);
    expect((await handleAi('receipt', body({ image: 'not base64!', mimeType: 'image/jpeg' }), env, f)).status).toBe(400);
    expect((await handleAi('transcribe', { audio: 'AAAA', mimeType: 'audio/webm' }, env, f)).status).toBe(400);
    expect((await handleAi('nope', {}, env, f)).status).toBe(404);
    expect(f).not.toHaveBeenCalled();
  });

  it('needs Gemini for receipts and audio', async () => {
    const f = vi.fn() as unknown as typeof fetch;
    expect(await handleAi('receipt', body({ image: 'AAAA', mimeType: 'image/jpeg' }), { DEEPSEEK_API_KEY: 'd' }, f)).toEqual({ status: 503, json: { error: 'ai_not_configured' } });
    expect(await handleAi('transcribe', { audio: 'AAAA', mimeType: 'audio/wav' }, {}, f)).toEqual({ status: 503, json: { error: 'ai_not_configured' } });
  });

  it('sends receipt images inline and returns drafts', async () => {
    const f = vi.fn(async () => geminiReply({ transactions: [{ type: 'expense', amount: 87500, title: 'Indomaret', category: 'Coffee', wallet: 'Cash', date: '2026-11-30' }] }));
    const r = await handleAi('receipt', body({ image: 'AAAA', mimeType: 'image/jpeg' }), env, f as unknown as typeof fetch);
    expect(r.json).toEqual({ provider: 'gemini', drafts: [{ type: 'expense', amount: 87500, title: 'Indomaret', categoryId: 'c1', walletId: 'w1', date: '2026-11-30' }] });
    const sent = JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(sent.contents[0].parts[0]).toEqual({ inlineData: { mimeType: 'image/jpeg', data: 'AAAA' } });
  });

  it('returns the transcript', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '  kopi dua puluh ribu \n' }] } }] })));
    expect(await handleAi('transcribe', { audio: 'AAAA', mimeType: 'audio/wav', lang: 'id' }, env, f as unknown as typeof fetch))
      .toEqual({ status: 200, json: { text: 'kopi dua puluh ribu' } });
    const silent = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '00:00' }] } }] })));
    expect(await handleAi('transcribe', { audio: 'AAAA', mimeType: 'audio/wav' }, env, silent as unknown as typeof fetch))
      .toEqual({ status: 200, json: { text: '' } });
  });
});

describe('textProvider', () => {
  const both = { GEMINI_API_KEY: 'g', DEEPSEEK_API_KEY: 'd' };
  it("puts the app owner's choice before AI_PROVIDER and the key default", () => {
    expect(textProvider(both)).toBe('gemini');
    expect(textProvider({ ...both, AI_PROVIDER: 'deepseek' })).toBe('deepseek');
    expect(textProvider({ ...both, AI_PROVIDER: 'deepseek' }, 'gemini')).toBe('gemini');
    expect(textProvider(both, 'deepseek')).toBe('deepseek');
  });
  it('falls back to the provider that has a key', () => {
    expect(textProvider({ GEMINI_API_KEY: 'g' }, 'deepseek')).toBe('gemini');
    expect(textProvider({ DEEPSEEK_API_KEY: 'd' }, 'gemini')).toBe('deepseek');
    expect(textProvider({}, 'deepseek')).toBe('deepseek'); // nothing configured: report it for the chosen one
  });
});

describe('voice route', () => {
  const env = { GEMINI_API_KEY: 'g-key', DEEPSEEK_API_KEY: 'd-key' };
  const audio = { audio: 'AAAA', mimeType: 'audio/wav', voiceLang: 'id' };

  it('transcribes with Gemini, then parses with the chosen provider, in one call', async () => {
    const f = vi.fn(async (url: RequestInfo | URL) => String(url).includes('deepseek')
      ? new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ transactions: [{ type: 'expense', amount: 20000, title: 'Kopi', category: 'Coffee', wallet: '', date: '2026-12-02' }] }) } }] }))
      : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'kopi dua puluh ribu' }] } }] })));
    const r = await handleAi('voice', body(audio), env, f as unknown as typeof fetch, { provider: 'deepseek' });
    expect(r).toEqual({ status: 200, json: { text: 'kopi dua puluh ribu', provider: 'deepseek', drafts: [{ type: 'expense', amount: 20000, title: 'Kopi', categoryId: 'c1', walletId: undefined, date: '2026-12-02' }] } });
    const urls = f.mock.calls.map((c) => String(c[0]));
    expect(urls[0]).toContain('generativelanguage.googleapis.com');
    expect(urls[1]).toContain('api.deepseek.com');
    const sent = JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(sent.contents[0].parts[1].text).toContain('Indonesian');
  });

  it('skips parsing when nothing was said', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '00:00' }] } }] })));
    expect(await handleAi('voice', body(audio), env, f as unknown as typeof fetch)).toEqual({ status: 200, json: { text: '', drafts: [] } });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('rejects non-WAV audio before calling any provider', async () => {
    const f = vi.fn() as unknown as typeof fetch;
    expect((await handleAi('voice', body({ ...audio, mimeType: 'audio/webm' }), env, f)).status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('encodeWav', () => {
  it('writes a 16-bit mono PCM header', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1]), 16000);
    const v = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.subarray(8, 12))).toBe('WAVE');
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(16000);
    expect(v.getUint32(40, true)).toBe(6);
    expect([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true)]).toEqual([0, 32767, -32768]);
  });
});

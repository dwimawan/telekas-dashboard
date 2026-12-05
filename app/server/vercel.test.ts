import { describe, expect, it, vi } from 'vitest';
import { handleAiRequest } from './vercel';

const env = { VITE_SUPABASE_URL: 'https://p.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'pk', DEEPSEEK_API_KEY: 'k', GEMINI_API_KEY: 'g' };
const req = (headers: Record<string, string>, route = 'parse') =>
  new Request(`https://app.test/api/ai/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ text: 'kopi 25rb' }) });
const deepseekEmpty = () => new Response(JSON.stringify({ choices: [{ message: { content: '{"transactions":[]}' } }] }));
const geminiEmpty = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"transactions":[]}' }] } }] }));

describe('handleAiRequest', () => {
  it('rejects a call without a token and never reaches a provider', async () => {
    const f = vi.fn();
    const res = await handleAiRequest(req({}), env, f);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'ai_auth' });
    expect(f).not.toHaveBeenCalled();
  });

  it('rejects a token Supabase does not accept', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 401 }));
    expect((await handleAiRequest(req({ Authorization: 'Bearer bad' }), env, f)).status).toBe(401);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("checks the token and reads the owner's provider in one Supabase call", async () => {
    const f = vi.fn(async (url: RequestInfo | URL) =>
      String(url).endsWith('/rest/v1/rpc/ai_settings') ? new Response('{"provider":"deepseek","owner":false}') : deepseekEmpty());
    const res = await handleAiRequest(req({ Authorization: 'Bearer good' }), env, f);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ drafts: [], provider: 'deepseek' }); // env alone would pick Gemini
    expect(f).toHaveBeenCalledTimes(2);
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)['Content-Profile']).toBe('reoyenza');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer good');
  });

  it('falls back to the plain token check before the migration is applied', async () => {
    const f = vi.fn(async (url: RequestInfo | URL) => {
      const u = String(url);
      if (u.endsWith('/rest/v1/rpc/ai_settings')) return new Response('{"code":"PGRST202"}', { status: 404 });
      if (u.endsWith('/auth/v1/user')) return new Response('{}');
      return geminiEmpty();
    });
    const res = await handleAiRequest(req({ Authorization: 'Bearer good' }), env, f);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ drafts: [], provider: 'gemini' });
  });
});

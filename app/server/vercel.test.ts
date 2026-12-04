import { describe, expect, it, vi } from 'vitest';
import { handleAiRequest } from './vercel';

const env = { VITE_SUPABASE_URL: 'https://p.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'pk', DEEPSEEK_API_KEY: 'k' };
const req = (headers: Record<string, string>, route = 'parse') =>
  new Request(`https://app.test/api/ai/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ text: 'kopi 25rb' }) });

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

  it('forwards a signed-in call to the route named in the path', async () => {
    const f = vi.fn(async (url: RequestInfo | URL) =>
      String(url).endsWith('/auth/v1/user')
        ? new Response('{}')
        : new Response(JSON.stringify({ choices: [{ message: { content: '{"transactions":[]}' } }] })));
    const res = await handleAiRequest(req({ Authorization: 'Bearer good' }), env, f);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ drafts: [], provider: 'deepseek' });
  });
});

// Production entry for the AI endpoints (api/ai/[route].ts on Vercel).
// A public deployment must not let strangers spend the API quota, so every call
// needs a valid Supabase access token.
import { asProvider, handleAi, type AiEnv, type AiProvider } from './ai.js';

type Fetch = typeof fetch;

const reply = (status: number, json: unknown) =>
  new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export type Caller = { signedIn: false } | { signedIn: true; provider?: AiProvider };

// One round trip to Supabase: reoyenza.ai_settings() only runs for a valid signed-in token, and returns the
// provider the app owner picked. Before that migration is applied the function is missing (404), so fall
// back to the plain token check and let env decide the provider.
export async function aiSettings(authorization: string | null | undefined, env: AiEnv, f: Fetch = fetch): Promise<Caller> {
  const url = env.VITE_SUPABASE_URL;
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !authorization?.startsWith('Bearer ')) return { signedIn: false };
  const headers = { apikey: key, Authorization: authorization };
  try {
    const res = await f(`${url}/rest/v1/rpc/ai_settings`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', 'Content-Profile': 'reoyenza' }, body: '{}', signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      const json = (await res.json().catch(() => null)) as { provider?: unknown } | null;
      return { signedIn: true, provider: asProvider(json?.provider) };
    }
    if (res.status !== 404) return { signedIn: false };
    const user = await f(`${url}/auth/v1/user`, { headers, signal: AbortSignal.timeout(10_000) });
    return user.ok ? { signedIn: true } : { signedIn: false };
  } catch {
    return { signedIn: false };
  }
}

export async function handleAiRequest(request: Request, env: AiEnv, f: Fetch = fetch): Promise<Response> {
  if (!(request.headers.get('content-type') ?? '').startsWith('application/json')) return reply(415, { error: 'bad_request' });
  const caller = await aiSettings(request.headers.get('authorization'), env, f);
  if (!caller.signedIn) return reply(401, { error: 'ai_auth' });
  let body: unknown;
  try { body = await request.json(); } catch { return reply(400, { error: 'bad_request' }); }
  const route = new URL(request.url).pathname.replace(/\/+$/, '').split('/').pop() ?? '';
  const result = await handleAi(route, body, env, f, { provider: caller.provider });
  return reply(result.status, result.json);
}

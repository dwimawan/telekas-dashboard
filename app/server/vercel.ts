// Production entry for the AI endpoints (api/ai/[route].ts on Vercel).
// A public deployment must not let strangers spend the API quota, so every call
// needs a valid Supabase access token.
import { handleAi, type AiEnv } from './ai.js';

type Fetch = typeof fetch;

const reply = (status: number, json: unknown) =>
  new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

async function signedIn(authorization: string | null, env: AiEnv, f: Fetch): Promise<boolean> {
  const url = env.VITE_SUPABASE_URL;
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !authorization?.startsWith('Bearer ')) return false;
  try {
    const res = await f(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: authorization }, signal: AbortSignal.timeout(10_000) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function handleAiRequest(request: Request, env: AiEnv, f: Fetch = fetch): Promise<Response> {
  if (!(request.headers.get('content-type') ?? '').startsWith('application/json')) return reply(415, { error: 'bad_request' });
  if (!(await signedIn(request.headers.get('authorization'), env, f))) return reply(401, { error: 'ai_auth' });
  let body: unknown;
  try { body = await request.json(); } catch { return reply(400, { error: 'bad_request' }); }
  const route = new URL(request.url).pathname.replace(/\/+$/, '').split('/').pop() ?? '';
  const result = await handleAi(route, body, env, f);
  return reply(result.status, result.json);
}

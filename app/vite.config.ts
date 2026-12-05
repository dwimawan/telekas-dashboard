import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { handleAi, type AiEnv } from './server/ai';
import { aiSettings } from './server/vercel';
import { handleAgentRequest } from './server/agent';

const MAX_BODY = 12 * 1024 * 1024;

// Mounts POST /api/ai/{parse,receipt,transcribe,voice} on the dev and preview servers.
// Keys come from non-VITE_ env vars, which Vite never exposes to the browser.
function aiApi(env: AiEnv): Plugin {
  const middleware: Connect.NextHandleFunction = (req, res) => {
    const reply = (status: number, json: unknown) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(json));
    };
    if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
    // JSON-only + same-origin: other sites cannot spend the API quota through this server.
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return reply(415, { error: 'bad_request' });
    const origin = req.headers.origin;
    if (origin) {
      let host = '';
      try { host = new URL(origin).host; } catch { /* invalid origin */ }
      if (host !== req.headers.host) return reply(403, { error: 'forbidden' });
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let aborted = false;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY && !aborted) { aborted = true; reply(413, { error: 'too_large' }); req.destroy(); return; }
      if (!aborted) chunks.push(c);
    });
    req.on('end', () => {
      if (aborted) return;
      let body: unknown;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(400, { error: 'bad_request' }); }
      const route = (req.url ?? '').split('?')[0].replace(/^\/+|\/+$/g, '');
      // Sign-in is optional here (local only), but a signed-in call follows the owner's AI provider choice.
      void aiSettings(req.headers.authorization, env)
        .then((caller) => handleAi(route, body, env, fetch, { provider: caller.signedIn ? caller.provider : undefined }))
        .then((r) => reply(r.status, r.json));
    });
  };
  return {
    name: 'reoyenza-ai-api',
    configureServer(server) { server.middlewares.use('/api/ai', middleware); },
    configurePreviewServer(server) { server.middlewares.use('/api/ai', middleware); },
  };
}

// Mounts Ask Oyenza (GET /api/agent/status, POST /api/agent/turn as SSE) on the dev and preview servers.
// Same-origin only; sign-in is optional locally, as for /api/ai.
function agentApi(env: AiEnv): Plugin {
  const middleware: Connect.NextHandleFunction = (req, res) => {
    const fail = (status: number, error: string) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ error })); };
    const origin = req.headers.origin;
    if (origin) {
      let host = '';
      try { host = new URL(origin).host; } catch { /* invalid origin */ }
      if (host !== req.headers.host) return fail(403, 'forbidden');
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => { size += c.length; if (size <= MAX_BODY) chunks.push(c); });
    req.on('end', () => {
      if (size > MAX_BODY) return fail(413, 'too_large');
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const request = new Request(`http://${req.headers.host}/api/agent${req.url ?? ''}`, { method: req.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined });
      void handleAgentRequest(request, env, fetch, { requireAuth: false }).then(async (r) => {
        res.statusCode = r.status;
        r.headers.forEach((v, k) => res.setHeader(k, v));
        if (!r.body) return res.end();
        const reader = r.body.getReader();
        for (;;) { const { done, value } = await reader.read(); if (done) break; res.write(value); }
        res.end();
      });
    });
  };
  return {
    name: 'reoyenza-agent-api',
    configureServer(server) { server.middlewares.use('/api/agent', middleware); },
    configurePreviewServer(server) { server.middlewares.use('/api/agent', middleware); },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), aiApi(env), agentApi(env)],
    server: { port: 5180 },
  };
});

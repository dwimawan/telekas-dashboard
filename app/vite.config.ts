import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { handleAi, type AiEnv } from './server/ai';
import { aiSettings } from './server/vercel';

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

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), aiApi(env)],
    server: { port: 5180 },
  };
});

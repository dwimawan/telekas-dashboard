# re-oyenza

Personal finance web app: Vite + React, Supabase sync (schema `reoyenza`), AI quick add.
Replaces the earlier Next.js TeleKas dashboard (see git history).

## Run locally

```bash
cd app
cp .env.example .env.local   # fill in the values
npm install
npm run dev                  # http://localhost:5180
```

## Deploy on Vercel

Set **Root Directory** to `app`. Framework, build output and rewrites come from `app/vercel.json`.

| Variable | Required | Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | yes | Built into the browser bundle |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | yes | Publishable key only, never the secret key |
| `GEMINI_API_KEY` | for AI | Text, receipt photos and voice |
| `DEEPSEEK_API_KEY` | optional | Text only |
| `AI_PROVIDER` | optional | `gemini` or `deepseek` for text |
| `GEMINI_MODEL`, `DEEPSEEK_MODEL` | optional | Override the default models |

The AI endpoints (`/api/ai/*`) require a signed-in Supabase user.

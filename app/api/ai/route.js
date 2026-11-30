import { AiError, parseTransactions, providerStatus, transcribeSpeech } from "@/lib/ai";
import { getSettings } from "@/lib/settings";
import { getUsername } from "@/lib/session";
import { json } from "@/lib/api";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_TEXT = 1000;
// 60 s of 16 kHz mono PCM is about 1.9 MB.
const MAX_AUDIO = 2.5 * 1024 * 1024;

// Which providers have an API key (booleans only).
export async function GET(request) {
  if (!getUsername(request)) return json({ error: "Unauthorized" }, 401);
  return json({ providers: providerStatus() });
}

async function transcribe(request) {
  const wav = Buffer.from(await request.arrayBuffer());
  if (wav.length > MAX_AUDIO) return json({ error: "Rekaman terlalu panjang (maks. 60 detik)" }, 413);
  if (wav.length <= 44 || wav.toString("latin1", 0, 4) !== "RIFF" || wav.toString("latin1", 8, 12) !== "WAVE") {
    return json({ error: "Rekaman tidak valid" }, 400);
  }
  const { settings } = await getSettings();
  return json(await transcribeSpeech(wav, settings));
}

// A WAV body -> its transcript; JSON { text } -> transaction drafts.
// Nothing is saved here: that goes through POST /api/transactions.
export async function POST(request) {
  try {
    if (!getUsername(request)) return json({ error: "Unauthorized" }, 401);
    if (request.headers.get("content-type") === "audio/wav") return await transcribe(request);
    const body = await request.json().catch(() => null);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text || text.length > MAX_TEXT) return json({ error: `Isi teks 1–${MAX_TEXT} karakter` }, 400);
    const { settings } = await getSettings();
    return json(await parseTransactions(text, settings));
  } catch (err) {
    if (err instanceof AiError) return json({ error: err.message }, err.status);
    console.error(err);
    return json({ error: "Gagal memproses input AI. Silakan coba kembali." }, 500);
  }
}

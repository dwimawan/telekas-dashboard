// Client side of quick add: talks to the app server's /api/ai/* (server/ai.ts).
// No API key here; the server holds it.
import type { AiDraft } from '../../server/ai';
import type { Lang } from './core';

export type { AiDraft };
export interface AiCtx {
  lang: Lang; currency: string; today: string;
  categories: Array<{ id: string; name: string; kind: 'expense' | 'income' }>;
  wallets: Array<{ id: string; name: string; type: string }>;
}

export class AiFailure extends Error {
  constructor(public code: string) { super(code); }
}

// The deployed AI endpoints require a signed-in user; main.tsx supplies the token.
let accessToken: () => Promise<string | undefined> = async () => undefined;
export function setAiToken(source: typeof accessToken) { accessToken = source; }
/** The same token for Ask Oyenza (lib/agent.ts). */
export const aiToken = () => accessToken();

async function call<T>(route: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    const token = await accessToken();
    res = await fetch(`/api/ai/${route}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(100_000), // §5.9: 100 s
    });
  } catch {
    throw new AiFailure('offline');
  }
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (res.status === 404 && !json?.error) throw new AiFailure('ai_no_server'); // static hosting without the AI server
  if (!res.ok || !json) throw new AiFailure(json?.error ?? 'ai_failed');
  return json;
}

export const parseNote = (text: string, ctx: AiCtx) => call<{ drafts: AiDraft[] }>('parse', { text, ...ctx }).then((r) => r.drafts);
// Transcribe and parse in one request: one upload and one sign-in check instead of two.
export const voiceNote = (audio: string, voiceLang: Lang, ctx: AiCtx) =>
  call<{ text: string; drafts: AiDraft[] }>('voice', { audio, mimeType: 'audio/wav', voiceLang, ...ctx });
export async function scanReceipt(file: File, ctx: AiCtx): Promise<AiDraft[]> {
  const { data, mimeType } = await imageForUpload(file);
  return call<{ drafts: AiDraft[] }>('receipt', { image: data, mimeType, ...ctx }).then((r) => r.drafts);
}

// ---------- encoding helpers ----------
export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// Receipts are downscaled to 1600 px JPEG; formats the browser cannot decode (e.g. HEIC) go as-is.
async function imageForUpload(file: File): Promise<{ data: string; mimeType: string }> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const url = canvas.toDataURL('image/jpeg', 0.85);
    return { data: url.slice(url.indexOf(',') + 1), mimeType: 'image/jpeg' };
  } catch {
    // Base64 adds a third, and Vercel rejects request bodies over 4.5 MB.
    if (file.size > 3_000_000) throw new AiFailure('too_large');
    return { data: bytesToBase64(new Uint8Array(await file.arrayBuffer())), mimeType: file.type || 'image/jpeg' };
  }
}

// 16-bit PCM WAV header + samples.
export function encodeWav(samples: Float32Array, rate: number): Uint8Array {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE');
  w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const x = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  return new Uint8Array(buf);
}

// MediaRecorder output (webm/ogg/mp4) → 16 kHz mono WAV, base64.
export async function recordingToWav(blob: Blob): Promise<string> {
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const rate = 16000;
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
    const src = off.createBufferSource();
    src.buffer = decoded; src.connect(off.destination); src.start();
    const mono = await off.startRendering();
    return bytesToBase64(encodeWav(mono.getChannelData(0), rate));
  } finally {
    void ctx.close();
  }
}

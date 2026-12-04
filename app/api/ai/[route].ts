/// <reference types="node" />
// Vercel Function for POST /api/ai/{parse,receipt,transcribe}. Logic lives in server/vercel.ts.
import { handleAiRequest } from '../../server/vercel.js';

export function POST(request: Request): Promise<Response> {
  return handleAiRequest(request, process.env);
}

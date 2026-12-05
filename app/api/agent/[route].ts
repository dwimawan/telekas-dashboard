/// <reference types="node" />
// Vercel Function for Ask Oyenza: GET /api/agent/status and POST /api/agent/turn (streamed). Logic lives in server/agent.ts.
import { handleAgentRequest } from '../../server/agent.js';

export function GET(request: Request): Promise<Response> {
  return handleAgentRequest(request, process.env);
}

export function POST(request: Request): Promise<Response> {
  return handleAgentRequest(request, process.env);
}

// Ask Oyenza client (spec §7.9): talks to the app server's /api/agent/* (server/agent.ts).
// Requests follow AO-7/AO-8 in spirit: sync first, stream the turn as SSE (45 s idle abort), and apply confirmed
// actions on this device, where the data lives (AO-17 in the clone).
import { addDays, startOfWeek } from 'date-fns';
import type { Snapshot } from '../../server/agent';
import { useStore, type Data } from '../store/store';
import { syncNow } from '../store/sync';
import { aiToken } from './ai';
import { agentEvent, readSse, type ActionItem, type AgentItem, type LiveEvent } from './agentModel';
import { dayKey, periodContaining, walletBalance } from './core';
import { nextBill, perMonth } from './insights';

export class AgentError extends Error {
  constructor(public code: string) { super(code); }
}

const IDLE_MS = 45_000; // NET-6
const TURN_MS = 180_000; // AO-8
const MAX_TX = 6000;

async function authHeaders(): Promise<Record<string, string>> {
  const token = await aiToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const codeOf = (status: number, body: { error?: unknown } | null) =>
  typeof body?.error === 'string' ? body.error : status === 429 ? 'rate_limited' : `http_${status}`;

/** AO-3: `enabled` false shows the "isn't available" gate. Static hosting without the server counts as off. */
export async function agentStatus(): Promise<{ enabled: boolean; followUps: boolean }> {
  let res: Response;
  try {
    res = await fetch('/api/agent/status', { headers: await authHeaders(), signal: AbortSignal.timeout(15_000) });
  } catch { throw new AgentError('network'); }
  const body = (await res.json().catch(() => null)) as { enabled?: unknown; followUps?: unknown; error?: unknown } | null;
  if (res.status === 404 && !body?.error) return { enabled: false, followUps: false };
  if (!res.ok || !body) throw new AgentError(codeOf(res.status, body));
  return { enabled: body.enabled === true, followUps: body.followUps === true };
}

type SnapData = Pick<Data, 'spaces' | 'wallets' | 'categories' | 'transactions' | 'subscriptions' | 'settings'>;
const hhmm = (iso: string) => {
  if (iso.length <= 10) return undefined;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? undefined : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** The compact copy of one space that the server's tools read. Days are local calendar days. */
export function buildSnapshot(data: SnapData, spaceId: string, now = new Date()): Snapshot {
  const space = data.spaces.find((s) => s.id === spaceId);
  const txs = data.transactions.filter((t) => t.spaceId === spaceId);
  const wallets = data.wallets.filter((w) => w.spaceId === spaceId && !w.archived);
  const period = periodContaining(now, data.settings.budgetStartDay);
  return {
    spaceId, currency: space?.currency ?? 'IDR', mode: space?.trackingMode ?? 'cashflow',
    today: dayKey(now), weekStart: dayKey(startOfWeek(now, { weekStartsOn: 1 })),
    period: { start: dayKey(period.start), end: dayKey(addDays(period.end, -1)) },
    defaultWalletId: wallets.find((w) => w.favorite)?.id ?? wallets[0]?.id ?? '',
    categories: data.categories.filter((c) => c.spaceId === spaceId).map((c) => ({ id: c.id, name: c.name, kind: c.kind, emoji: c.emoji, color: c.color, ...(c.budget ? { budget: c.budget } : {}) })),
    wallets: wallets.map((w) => ({ id: w.id, name: w.name, type: w.type, emoji: w.emoji, color: w.color, balance: walletBalance(w.id, txs) })),
    transactions: [...txs].sort((a, b) => b.date.localeCompare(a.date)).slice(0, MAX_TX).map((t) => ({
      id: t.id, day: dayKey(t.date), time: hhmm(t.date), type: t.type, amount: t.amount, title: t.title ?? '', categoryId: t.categoryId, walletId: t.walletId, note: t.note,
    })),
    subscriptions: data.subscriptions.filter((s) => s.spaceId === spaceId && s.active).map((s) => ({
      name: s.name, service: s.service, amount: s.amount, cycle: s.cycle, monthly: perMonth(s), next: nextBill(s, now),
    })),
  };
}

export interface TurnRequest {
  threadId?: string; text?: string;
  decision?: { actionId: string; approve: boolean; result?: unknown };
  /** The thread's items before this turn (without the local user bubble). */
  history: AgentItem[];
}

/** One streamed turn. Resolves on `done`; rejects with AgentError(code) otherwise. */
export async function streamTurn(req: TurnRequest, hear: (e: LiveEvent) => void): Promise<void> {
  await syncNow().catch(() => {}); // AO-7: the server reads fresh data
  const st = useStore.getState();
  const spaceId = st.activeSpaceId ?? '';
  const body = { ...req, lang: st.settings.language, snapshot: buildSnapshot(st, spaceId) };
  const ctrl = new AbortController();
  let idle = setTimeout(() => ctrl.abort(), IDLE_MS);
  const overall = setTimeout(() => ctrl.abort(), TURN_MS);
  const touch = () => { clearTimeout(idle); idle = setTimeout(() => ctrl.abort(), IDLE_MS); };
  try {
    let res: Response;
    try {
      res = await fetch('/api/agent/turn', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...(await authHeaders()) }, body: JSON.stringify(body), signal: ctrl.signal,
      });
    } catch { throw new AgentError('network'); }
    if (!(res.headers.get('content-type') ?? '').includes('text/event-stream') || !res.body) {
      const json = (await res.json().catch(() => null)) as { error?: unknown } | null;
      throw new AgentError(res.ok ? 'ai_failed' : codeOf(res.status, json));
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = ''; let done = false; let failed: string | null = null;
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try { chunk = await reader.read(); } catch { throw new AgentError('network'); }
      if (chunk.done) break;
      touch();
      buf += dec.decode(chunk.value, { stream: true });
      const { events, rest } = readSse(buf);
      buf = rest;
      for (const e of events) {
        const ev = agentEvent(e);
        if (ev === 'done') done = true;
        else if (ev === 'error') { try { failed = String(JSON.parse(e.data).error ?? 'ai_failed'); } catch { failed = 'ai_failed'; } }
        else if (ev) hear(ev);
      }
    }
    if (failed) throw new AgentError(failed);
    if (!done) throw new AgentError('network');
  } finally {
    clearTimeout(idle); clearTimeout(overall);
  }
}

/** Applies a confirmed action card to the active space and returns the card's result (AO-14 result line). */
export function applyAction(item: ActionItem): unknown {
  const p = item.payload;
  const st = useStore.getState();
  const sid = st.activeSpaceId;
  if (!p || !sid) return { error: 'nothing to apply' };
  if (p.tool === 'add_transactions') {
    const wallets = st.wallets.filter((w) => w.spaceId === sid && !w.archived);
    const fallback = wallets.find((w) => w.favorite)?.id ?? wallets[0]?.id;
    const cats = new Set(st.categories.filter((c) => c.spaceId === sid).map((c) => c.id));
    let added = 0;
    for (const t of p.transactions) {
      const walletId = wallets.some((w) => w.id === t.walletId) ? t.walletId : fallback;
      if (!walletId) continue;
      st.addTransaction({ type: t.type, amount: t.amount, title: t.title || undefined, categoryId: t.categoryId && cats.has(t.categoryId) ? t.categoryId : undefined, walletId, date: t.date, note: t.note, source: 'chat' });
      added += 1;
    }
    return added ? { added } : { error: 'no wallet in this space' };
  }
  if (p.tool === 'update_transactions') {
    let rows = 0;
    for (const c of p.changes) {
      const tx = st.transactions.find((x) => x.id === c.id && x.spaceId === sid);
      if (!tx) continue;
      st.updateTransaction(tx.id, c.patch);
      rows += 1;
    }
    return rows ? { rows } : { error: 'those transactions are gone' };
  }
  const cat = st.categories.find((c) => c.id === p.categoryId && c.spaceId === sid);
  if (!cat) return { error: 'that category is gone' };
  st.updateCategory(cat.id, { budget: p.amount > 0 ? p.amount : undefined });
  return undefined;
}

// Sync reset behaviour: a stale device (erase or household change) must drop its copy, never re-push it.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

interface Args { p_cursor: number; p_changes: Array<{ collection: string; id: string }>; p_epoch: string | null }
const rpc = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    rpc,
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
  }),
}));

const mem = new Map<string, string>();
let sync: typeof import('./sync');
let store: typeof import('./store');

beforeAll(async () => {
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  });
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  store = await import('./store');
  sync = await import('./sync');
});

const remoteSpace = { id: 'remote-space', name: 'Remote', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
const ok = (epoch: string, changes: unknown[] = []) => ({ data: { epoch, changes, cursor: changes.length, more: false, reset: false }, error: null });
const reset = (epoch: string) => ({ data: { epoch, changes: [], cursor: 0, more: false, reset: true }, error: null });

describe('sync reset', () => {
  let localIds: string[];
  beforeEach(() => {
    rpc.mockReset();
    store.useStore.getState().resetAll();
    localIds = store.useStore.getState().spaces.map((s) => s.id);
    mem.set('reoyenza.sync', JSON.stringify({ userId: 'u1', owner: 'u1', epoch: 'old', cursor: 7, hashes: {} }));
  });

  it('sends the stored epoch', async () => {
    rpc.mockResolvedValue(ok('old'));
    await sync.syncNow();
    expect((rpc.mock.calls[0][1] as Args).p_epoch).toBe('old');
  });

  it('drops the local copy and pulls the server one, without re-pushing stale records', async () => {
    rpc.mockResolvedValueOnce(reset('new'));
    rpc.mockResolvedValue(ok('new', [{ collection: 'spaces', id: remoteSpace.id, data: remoteSpace, deleted: false, updatedAt: remoteSpace.updatedAt }]));
    await sync.syncNow();

    const second = rpc.mock.calls[1][1] as Args;
    expect(second.p_epoch).toBe('new');
    expect(second.p_cursor).toBe(0);
    expect(second.p_changes.map((c) => c.collection)).toEqual(['settings']);
    expect(store.useStore.getState().spaces.map((s) => s.id)).toEqual([remoteSpace.id]);
  });

  it('seeds a fresh space when the server is empty after a reset', async () => {
    rpc.mockResolvedValueOnce(reset('new'));
    rpc.mockResolvedValue(ok('new'));
    await sync.syncNow();

    const spaces = store.useStore.getState().spaces;
    expect(spaces).toHaveLength(1);
    expect(localIds).not.toContain(spaces[0].id);
    const pushed = rpc.mock.calls.flatMap((c) => (c[1] as Args).p_changes).filter((c) => c.id === spaces[0].id);
    expect(pushed.length).toBeGreaterThan(0);
  });

  it('reports not_owner when a member tries to erase everywhere', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'not_owner', code: '42501' } });
    await expect(sync.eraseEverywhere()).resolves.toBe('not_owner');
    expect(store.useStore.getState().spaces.map((s) => s.id)).toEqual(localIds);
  });
});

describe('household invites', () => {
  beforeEach(() => {
    rpc.mockReset();
    store.useStore.getState().resetAll();
    mem.set('reoyenza.sync', JSON.stringify({ userId: 'u1', owner: 'u1', epoch: 'mine', cursor: 3, hashes: {} }));
  });
  const names = () => rpc.mock.calls.map((c) => c[0] as string);

  it('normalises and formats codes', () => {
    expect(sync.normalizeCode(' abc-2 34x9')).toBe('ABC234');
    expect(sync.formatCode('ABC234')).toBe('ABC 234');
  });

  it('pushes before joining, then resets into the new household', async () => {
    rpc.mockImplementation(async (fn: string, args: Args & { p_code?: string }) => {
      if (fn === 'accept_invite') return { data: { owner_id: 'o1', owner_email: 'o@x', joined: true }, error: null };
      if (args.p_epoch === 'mine' && names().includes('accept_invite')) return reset('owner');
      return ok(args.p_epoch ?? 'mine');
    });
    const r = await sync.acceptInvite('abc 234');
    expect(r).toEqual({ ok: true, value: { owner_id: 'o1', owner_email: 'o@x', joined: true } });
    expect(names()[0]).toBe('sync');
    expect(names().indexOf('accept_invite')).toBeGreaterThan(0);
    expect(rpc.mock.calls.find((c) => c[0] === 'accept_invite')![1]).toEqual({ p_code: 'ABC234' });
    expect(JSON.parse(mem.get('reoyenza.sync')!).epoch).toBe('owner');
  });

  it('does not join when the first push fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'TypeError: Failed to fetch' } });
    const r = await sync.acceptInvite('ABC234');
    expect(r).toEqual({ ok: false, error: 'network' });
    expect(names()).not.toContain('accept_invite');
  });

  it('returns a bad-code result from the payload', async () => {
    rpc.mockResolvedValue({ data: { error: 'invalid_code' }, error: null });
    await expect(sync.previewInvite('zzzzzz')).resolves.toEqual({ ok: false, error: 'invalid_code' });
  });

  it('maps raised codes by message, not by SQLSTATE', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'is_member', code: '42501' } });
    await expect(sync.createInvite()).resolves.toEqual({ ok: false, error: 'is_member' });
  });

  it('returns arrays as values', async () => {
    const members = [{ user_id: 'o1', email: 'o@x', role: 'owner', you: true }];
    rpc.mockResolvedValue({ data: members, error: null });
    await expect(sync.listMembers()).resolves.toEqual({ ok: true, value: members });
  });
});

describe('recorded by', () => {
  it('stamps new transactions with the signed-in user and stops when signed out', () => {
    store.useStore.getState().resetAll();
    const wallet = store.useStore.getState().wallets[0].id;
    const add = () => store.useStore.getState().addTransaction({ type: 'expense', amount: 1000, walletId: wallet, date: new Date().toISOString() });
    sync.useSync.setState({ userId: 'u-alex' });
    const a = add();
    sync.useSync.setState({ userId: undefined });
    const b = add();
    const txs = store.useStore.getState().transactions;
    expect(txs.find((x) => x.id === a)?.createdBy).toBe('u-alex');
    expect(txs.find((x) => x.id === b)?.createdBy).toBeUndefined();
  });

  it('labels a recorder by email local part', () => {
    const list = [{ user_id: 'o', email: 'alex@x.id', role: 'owner' as const, you: false }, { user_id: 'm', email: 'sam@x.id', role: 'member' as const, you: true }];
    expect(sync.recorderName('o', list)).toEqual({ you: false, name: 'alex' });
    expect(sync.recorderName('m', list)?.you).toBe(true);
    expect(sync.recorderName('zz', list)).toBeUndefined();
  });
});

describe('per-space privacy helpers', () => {
  const owner = { user_id: 'o', email: 'alex@x.test', role: 'owner' as const, you: true };
  const member = { user_id: 'm', email: 'sam@x.test', role: 'member' as const, you: false };

  it('busiestSpace picks the space with most transactions, earlier on ties', () => {
    const spaces = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(sync.busiestSpace({ spaces, transactions: [{ spaceId: 'b' }, { spaceId: 'c' }, { spaceId: 'c' }] })).toBe('c');
    expect(sync.busiestSpace({ spaces, transactions: [{ spaceId: 'b' }, { spaceId: 'c' }] })).toBe('b');
    expect(sync.busiestSpace({ spaces, transactions: [] })).toBe('a');
    expect(sync.busiestSpace({ spaces: [], transactions: [{ spaceId: 'x' }] })).toBeNull();
  });

  it('spaceSharing: solo, private, shared and sharedBy', () => {
    const access = [{ space_id: 'fam', member_id: 'm' }];
    expect(sync.spaceSharing('fam', access, undefined)).toEqual({ kind: 'solo' });
    expect(sync.spaceSharing('fam', access, [owner])).toEqual({ kind: 'solo' });
    expect(sync.spaceSharing('fam', access, [owner, member])).toEqual({ kind: 'shared', with: ['sam'] });
    expect(sync.spaceSharing('alex', access, [owner, member])).toEqual({ kind: 'private' });
    expect(sync.spaceSharing('alex', undefined, [owner, member])).toEqual({ kind: 'private' });
    const asMember = [{ ...owner, you: false }, { ...member, you: true }];
    expect(sync.spaceSharing('fam', [], asMember)).toEqual({ kind: 'sharedBy', owner: 'alex' });
  });
});

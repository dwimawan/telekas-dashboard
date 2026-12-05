// Supabase auth + delta sync (CLONE_SPEC §5.4–5.6, §11). Server side: schema `reoyenza`.
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { create } from 'zustand';
import { recordHash } from '../lib/core';
import { SYNCED_COLLECTIONS, SYNCED_SETTINGS, freshData, setRecorder, useStore, type Collection, type Data } from './store';

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const supabase: SupabaseClient<any, 'reoyenza', any> | null = URL && KEY ? createClient(URL, KEY, { db: { schema: 'reoyenza' } }) : null;

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error' | 'signedOut';
interface SyncUI { status: SyncStatus; error?: string; email?: string; userId?: string; ended?: { email: string; at: string }; pendingPlan?: boolean; lastSyncAt?: string }
export const useSync = create<SyncUI>(() => ({ status: 'signedOut' }));
// New transactions carry the signed-in user as createdBy; members list is per signed-in user.
useSync.subscribe((s, prev) => {
  if (s.userId === prev.userId) return;
  setRecorder(s.userId);
  useMembers.setState({ list: undefined });
  useSpaceAccess.setState({ list: undefined });
  useAiSettings.setState({ value: undefined });
});

type ColName = Collection | 'settings';
interface SyncState { userId: string | null; owner: string | null; epoch: string | null; cursor: number; hashes: Partial<Record<ColName, Record<string, string>>> }
interface Change { collection: ColName; id: string; data?: unknown; deleted?: boolean; updatedAt: string }
interface SyncResponse { epoch: string; changes: Change[]; cursor: number; more: boolean; reset?: boolean }

const STATE_KEY = 'reoyenza.sync';
const emptyState = (): SyncState => ({ userId: null, owner: null, epoch: null, cursor: 0, hashes: {} });
function loadState(): SyncState {
  try { return { ...emptyState(), ...JSON.parse(localStorage.getItem(STATE_KEY) ?? '{}') }; } catch { return emptyState(); }
}
function saveState(s: SyncState) { try { localStorage.setItem(STATE_KEY, JSON.stringify(s)); } catch { /* storage unavailable */ } }

const pickSettings = () => {
  const s = useStore.getState().settings;
  return Object.fromEntries(SYNCED_SETTINGS.map((k) => [k, s[k]]));
};

// SY-7: records in sample spaces are never pushed.
function localRecords(): Change[] {
  const s = useStore.getState();
  const sample = new Set(s.spaces.filter((x) => x.sample).map((x) => x.id));
  const out: Change[] = [];
  for (const col of SYNCED_COLLECTIONS) {
    for (const r of s[col] as Array<{ id: string; spaceId?: string; updatedAt?: string; createdAt: string }>) {
      if (col === 'spaces' ? sample.has(r.id) : r.spaceId && sample.has(r.spaceId)) continue;
      out.push({ collection: col, id: r.id, data: r, updatedAt: r.updatedAt ?? r.createdAt });
    }
  }
  out.push({ collection: 'settings', id: 'user', data: pickSettings(), updatedAt: s.settings.updatedAt });
  return out;
}

function findLocal(col: ColName, id: string): unknown {
  if (col === 'settings') return pickSettings();
  return (useStore.getState()[col] as Array<{ id: string }>).find((r) => r.id === id);
}

function classify(err: { message?: string; code?: string; status?: number } | Error): Error {
  const msg = (err as { message?: string }).message ?? '';
  const code = (err as { code?: string }).code ?? '';
  if (code === '28000' || code === 'PGRST301' || /jwt|expired|signed_out/i.test(msg)) return new Error('session_expired');
  if (['PGRST106', 'PGRST202', 'PGRST205', '3F000', '42P01', '42883'].includes(code) || /schema/i.test(msg)) return new Error('schema_missing');
  if (/fetch|network|load failed/i.test(msg)) return new Error('network');
  return new Error(code || msg || 'unknown');
}

async function rpcSync(cursor: number, changes: Change[], epoch: string | null = null): Promise<SyncResponse> {
  if (!supabase) throw new Error('not_configured');
  try {
    const { data, error } = await supabase.rpc('sync', { p_cursor: cursor, p_changes: changes, p_epoch: epoch });
    if (error) throw classify(error);
    return data as SyncResponse;
  } catch (e) {
    throw (e instanceof Error && ['session_expired', 'schema_missing', 'network', 'not_configured'].includes(e.message)) ? e : classify(e as Error);
  }
}

let applying = false;
function apply(col: ColName, id: string, data: unknown | null) {
  applying = true;
  try { useStore.getState().applyRemote(col, id, data); } finally { applying = false; }
}

function replaceLocal(d: Partial<Data>) {
  applying = true;
  try { useStore.getState().replaceAll(d); } finally { applying = false; }
}

const ts = (s: string) => new Date(s).getTime();
let running: Promise<void> | null = null;
let again = false;

export function syncNow(): Promise<void> {
  if (!supabase) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    try { do { again = false; await syncOnce(); } while (again); } finally { running = null; }
  })();
  return running;
}

async function syncOnce() {
  const { data: { session } } = await supabase!.auth.getSession();
  if (!session) { useSync.setState({ status: 'signedOut' }); return; }
  if (useSync.getState().pendingPlan) return;
  const st = loadState();
  useSync.setState({ status: 'syncing', error: undefined });
  try {
    let wiped = false;
    for (let guard = 0; guard < 100; guard++) {
      const local = localRecords();
      const seen = new Set(local.map((r) => `${r.collection}:${r.id}`));
      const changes: Change[] = [];
      for (const r of local) if (st.hashes[r.collection]?.[r.id] !== recordHash(r.data)) changes.push(r); // SY-3
      for (const col of Object.keys(st.hashes) as ColName[]) {
        for (const id of Object.keys(st.hashes[col] ?? {})) {
          if (!seen.has(`${col}:${id}`)) changes.push({ collection: col, id, deleted: true, updatedAt: new Date().toISOString() }); // SY-4
        }
      }
      const batch = changes.slice(0, 500); // SY-1
      const res = await rpcSync(st.cursor, batch, st.epoch);
      // SY-6, deliberately different from the spec: the server wrote nothing because our epoch is stale
      // (erase everywhere, or household changed). Drop the local copy instead of re-pushing it.
      if (res.reset) {
        replaceLocal(EMPTY);
        Object.assign(st, { epoch: res.epoch, cursor: 0, hashes: {} }); saveState(st); wiped = true; continue;
      }
      st.epoch = res.epoch;
      const pushing = new Map(batch.map((c) => [`${c.collection}:${c.id}`, c]));
      for (const c of res.changes) { // SY-5
        const key = `${c.collection}:${c.id}`;
        const mine = pushing.get(key);
        if (mine) {
          if (ts(c.updatedAt) <= ts(mine.updatedAt)) continue; // ours is newer; server keeps ours (LWW)
          pushing.delete(key); // server copy is newer: take it
        } else {
          const lr = findLocal(c.collection, c.id);
          const stored = st.hashes[c.collection]?.[c.id];
          if (lr !== undefined && stored !== undefined && recordHash(lr) !== stored) continue;
        }
        if (c.deleted) { apply(c.collection, c.id, null); delete st.hashes[c.collection]?.[c.id]; }
        else { apply(c.collection, c.id, c.data); (st.hashes[c.collection] ??= {})[c.id] = recordHash(c.data); }
      }
      for (const c of pushing.values()) {
        if (c.deleted) delete st.hashes[c.collection]?.[c.id];
        else (st.hashes[c.collection] ??= {})[c.id] = recordHash(c.data);
      }
      st.cursor = res.cursor;
      saveState(st);
      if (!res.more && changes.length <= 500) break; // SY-2
    }
    // A reset means the household may have changed (join, leave, removed, erase): follow the new owner's rows.
    if (wiped) { const uid = useSync.getState().userId; if (uid) void startRealtime(uid); }
    // After a reset (join, leave, access change) open the space with the most entries (SPACE_PRIVACY_DESIGN D8).
    if (wiped) { const id = busiestSpace(useStore.getState()); if (id) useStore.getState().setActiveSpace(id); void refreshSpaceAccess(); }
    if (wiped && useStore.getState().spaces.length === 0) { // server is empty too: start over with a default space
      const { settings: _settings, notifications: _notifications, ...seed } = freshData();
      replaceLocal(seed);
      again = true;
    }
    useSync.setState({ status: 'idle', lastSyncAt: new Date().toISOString() });
  } catch (e) {
    const code = (e as Error).message;
    if (code === 'session_expired') { // SY-10, AU-1
      const email = useSync.getState().email ?? '';
      await supabase!.auth.signOut({ scope: 'local' });
      useSync.setState({ status: 'signedOut', error: 'session_expired', ended: { email, at: new Date().toISOString() } });
    } else if (code === 'network') {
      useSync.setState({ status: 'offline', error: 'network' });
      setTimeout(() => void syncNow(), 20_000);
    } else {
      useSync.setState({ status: 'error', error: code });
    }
  }
}

// ---- Triggers (SY-9, LP-1) ----
let timer: ReturnType<typeof setTimeout> | undefined;
export function scheduleSync(ms = 1200) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), ms);
}
let channel: ReturnType<SupabaseClient['channel']> | null = null;
let realtimeRun = 0;
// A household member watches the owner's rows as well as their own (settings).
async function startRealtime(userId: string) {
  if (!supabase) return;
  stopRealtime();
  const run = realtimeRun;
  const { data: home } = await supabase.rpc('household');
  if (run !== realtimeRun) return; // signed out or restarted while waiting
  let next = supabase.channel(`records-${userId}`);
  for (const owner of new Set([userId, (home as string | null) ?? userId])) {
    next = next.on('postgres_changes', { event: '*', schema: 'reoyenza', table: 'records', filter: `user_id=eq.${owner}` }, () => scheduleSync(400));
  }
  channel = next.subscribe();
  void refreshMembers(); // sign-in or household change
}
function stopRealtime() { realtimeRun++; if (supabase && channel) void supabase.removeChannel(channel); channel = null; }

let initialized = false;
export function initSync() {
  if (initialized || !supabase) return;
  initialized = true;
  useStore.subscribe(() => { if (!applying && useSync.getState().userId) scheduleSync(); });
  const wake = () => { if (useSync.getState().userId) scheduleSync(0); };
  window.addEventListener('focus', wake);
  window.addEventListener('online', wake);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') { stopRealtime(); useSync.setState({ userId: undefined, status: 'signedOut' }); }
    if (session?.user && event === 'TOKEN_REFRESHED') useSync.setState({ email: session.user.email ?? undefined });
  });
  void supabase.auth.getSession().then(({ data }) => {
    const user = data.session?.user;
    if (!user) return;
    useSync.setState({ userId: user.id, email: user.email ?? undefined, status: 'idle' });
    void startRealtime(user.id);
    void syncNow();
  });
}

// ---- Auth (§5.4) ----
export type AuthError = 'wrong_password' | 'too_many' | 'offline' | 'unknown' | 'not_configured';
function authError(e: { message?: string; status?: number } | null): AuthError {
  if (!e) return 'unknown';
  if (e.status === 429 || /rate/i.test(e.message ?? '')) return 'too_many';
  if (/invalid login|credentials/i.test(e.message ?? '')) return 'wrong_password';
  if (/fetch|network/i.test(e.message ?? '')) return 'offline';
  return 'unknown';
}

export async function signIn(email: string, password: string): Promise<AuthError | null> {
  if (!supabase) return 'not_configured';
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) return authError(error);
  await afterSignIn(data.user);
  return null;
}
export async function signUp(email: string, password: string): Promise<AuthError | 'check_email' | null> {
  if (!supabase) return 'not_configured';
  const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } });
  if (error) return authError(error);
  if (!data.session || !data.user) return 'check_email';
  await afterSignIn(data.user);
  return null;
}
export async function resetPassword(email: string): Promise<AuthError | null> {
  if (!supabase) return 'not_configured';
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
  return error ? authError(error) : null;
}
export async function signOut() {
  if (!supabase) return;
  await supabase.auth.signOut();
  stopRealtime();
  useSync.setState({ userId: undefined, status: 'signedOut', error: undefined });
}

const hasLocalData = () => { const s = useStore.getState(); return s.transactions.length > 0 || s.subscriptions.length > 0 || s.wealthAccounts.length > 0; };
const EMPTY: Partial<Data> = { spaces: [], wallets: [], categories: [], transactions: [], recurring: [], subscriptions: [], wealthAccounts: [], wealthSnapshots: [], receivables: [], debts: [], imports: [], activeSpaceId: null };

// §5.4.1 post-sign-in data plan.
async function afterSignIn(user: User) {
  useSync.setState({ userId: user.id, email: user.email ?? undefined, status: 'syncing', error: undefined, ended: undefined });
  const st = loadState();
  let remote = false;
  try { remote = (await rpcSync(0, [])).changes.length > 0; } catch (e) {
    useSync.setState({ status: (e as Error).message === 'network' ? 'offline' : 'error', error: (e as Error).message });
    return;
  }
  const local = hasLocalData();
  if (st.owner === user.id) { /* resume */ } else if (!remote) await resolvePlan('merge', user.id);
  else if (!local || (st.owner && st.owner !== user.id)) await resolvePlan('replace', user.id);
  else { useSync.setState({ pendingPlan: true, status: 'idle' }); return; } // ask
  void startRealtime(user.id);
  await syncNow();
}

export async function resolvePlan(plan: 'merge' | 'replace', userId = useSync.getState().userId) {
  if (!userId) return;
  if (plan === 'replace') replaceLocal(EMPTY);
  saveState({ userId, owner: userId, epoch: null, cursor: 0, hashes: {} });
  const wasPending = useSync.getState().pendingPlan;
  useSync.setState({ pendingPlan: false });
  if (wasPending) { void startRealtime(userId); await syncNow(); }
}

// AU-2
export async function eraseEverywhere(): Promise<string | null> {
  if (!supabase) return 'not_configured';
  const { error } = await supabase.rpc('erase');
  if (error) return error.message === 'not_owner' ? 'not_owner' : classify(error).message;
  const st = loadState();
  applying = true; try { useStore.getState().resetAll(); } finally { applying = false; }
  saveState({ ...st, epoch: null, cursor: 0, hashes: {} });
  await syncNow();
  return null;
}
export async function eraseThisDevice() {
  if (supabase) await supabase.auth.signOut({ scope: 'local' });
  stopRealtime();
  saveState(emptyState());
  applying = true; try { useStore.getState().resetAll(); } finally { applying = false; }
  useSync.setState({ userId: undefined, status: 'signedOut', error: undefined, pendingPlan: false });
}

// ---- Household invites (re-oyenza/HOUSEHOLD_INVITE_DESIGN.md, CLONE_SPEC §7.8.5–7.8.6) ----
export interface Invite { code: string; expires_at: string; members: number; limit: number; full: boolean }
export interface InvitePreview { owner_email: string | null; members: number; limit: number; full: boolean; expires_at: string; already_member: boolean }
export interface Member { user_id: string; email: string | null; role: 'owner' | 'member'; you: boolean }
export interface Joined { owner_id: string; owner_email: string | null; joined: boolean }
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** IN-2: upper-case, keep A-Z0-9, first 6. */
export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
export const formatCode = (c: string) => (c.length === 6 ? `${c.slice(0, 3)} ${c.slice(3)}` : c);
export const inviteLink = (c: string) => `${window.location.origin}/join/${c}`;

// Codes the functions raise on purpose; anything else goes through classify().
const RAISED = ['is_member', 'not_owner', 'not_member', 'no_space'];

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<Result<T>> {
  if (!supabase) return { ok: false, error: 'not_configured' };
  try {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) return { ok: false, error: RAISED.includes(error.message) ? error.message : classify(error).message };
    // preview_invite / accept_invite report a bad code as {error} instead of raising.
    const e = data && typeof data === 'object' && !Array.isArray(data) ? (data as { error?: unknown }).error : undefined;
    if (typeof e === 'string') return { ok: false, error: e };
    return { ok: true, value: data as T };
  } catch (e) {
    return { ok: false, error: classify(e as Error).message };
  }
}

export const createInvite = (renew = false) => call<Invite>('create_invite', { p_renew: renew });
export const revokeInvite = () => call<null>('revoke_invite');
export const previewInvite = (code: string) => call<InvitePreview>('preview_invite', { p_code: normalizeCode(code) });
export const listMembers = () => call<Member[]>('list_members');
export const removeMember = (userId: string) => call<null>('remove_member', { p_member: userId });

// Joining or leaving hides one household and shows another. Push this device's changes to the current
// household first; if that fails, stop, because the reset that follows would throw them away.
async function switchHousehold<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
  await syncNow();
  const s = useSync.getState();
  if (s.pendingPlan) return { ok: false, error: 'pending_plan' };
  if (s.status !== 'idle') return { ok: false, error: s.error ?? s.status };
  const r = await fn();
  if (r.ok) await syncNow(); // stale epoch → reset → pulls the new household (and restarts realtime)
  return r;
}

export const acceptInvite = (code: string) => switchHousehold(() => call<Joined>('accept_invite', { p_code: normalizeCode(code) }));
export const leaveHousehold = () => switchHousehold(() => call<null>('leave_household'));

// Household members, shared by the Household card and "recorded by" labels.
export const useMembers = create<{ list?: Member[] }>(() => ({}));
export async function refreshMembers(): Promise<Result<Member[]>> {
  const r = await listMembers();
  if (r.ok) useMembers.setState({ list: r.value });
  return r;
}
/** Short label for a recorder: "you", the email's local part, or undefined when unknown. */
export function recorderName(userId: string | undefined, list: Member[] | undefined): { you: boolean; name?: string } | undefined {
  if (!userId) return undefined;
  const m = list?.find((x) => x.user_id === userId);
  if (!m) return undefined;
  return { you: m.you, name: m.email?.split('@')[0] ?? undefined };
}

// ---------------------------------------------------------------- per-space access (SPACE_PRIVACY_DESIGN.md)

/** Space with the most transactions, ties to the earlier one in the list; null when there are no spaces. */
export function busiestSpace(d: { spaces: Array<{ id: string }>; transactions: Array<{ spaceId: string }> }): string | null {
  const count = new Map<string, number>();
  for (const t of d.transactions) count.set(t.spaceId, (count.get(t.spaceId) ?? 0) + 1);
  let best: string | null = null;
  for (const s of d.spaces) if (best === null || (count.get(s.id) ?? 0) > (count.get(best) ?? 0)) best = s.id;
  return best;
}

/** Rows of reoyenza.space_access the caller may read: the owner gets every grant, a member their own. */
export interface SpaceAccess { space_id: string; member_id: string }
export const useSpaceAccess = create<{ list?: SpaceAccess[] }>(() => ({}));
export async function refreshSpaceAccess(): Promise<Result<SpaceAccess[]>> {
  if (!supabase) return { ok: false, error: 'not_configured' };
  try {
    const { data, error } = await supabase.from('space_access').select('space_id, member_id');
    if (error) return { ok: false, error: classify(error).message };
    useSpaceAccess.setState({ list: data as SpaceAccess[] });
    return { ok: true, value: data as SpaceAccess[] };
  } catch (e) {
    return { ok: false, error: classify(e as Error).message };
  }
}

/** Owner only: let a member see a space, or stop that. Either way the member's devices reset once and re-pull
 *  what they may see. Pushes first, so a space made on this device exists on the server (else `no_space`). */
export async function setSpaceAccess(spaceId: string, memberId: string, grant: boolean): Promise<Result<boolean>> {
  await syncNow();
  const r = await call<boolean>(grant ? 'grant_space' : 'revoke_space', { p_space: spaceId, p_member: memberId });
  await refreshSpaceAccess();
  return r;
}

export type SpaceSharing =
  | { kind: 'solo' }                        // no household
  | { kind: 'private' }                     // owner, nobody else sees it
  | { kind: 'shared'; with: string[] }      // owner, these members see it
  | { kind: 'sharedBy'; owner: string };    // member: every space they see is the owner's
/** Who else sees a space, for the label under the space picker. Emails are shortened to their local part. */
export function spaceSharing(spaceId: string, access: SpaceAccess[] | undefined, members: Member[] | undefined): SpaceSharing {
  const short = (e: string | null | undefined) => e?.split('@')[0] ?? '—';
  if (!members || members.length < 2) return { kind: 'solo' };
  const me = members.find((m) => m.you);
  if (me?.role === 'member') return { kind: 'sharedBy', owner: short(members.find((m) => m.role === 'owner')?.email) };
  const ids = new Set((access ?? []).filter((a) => a.space_id === spaceId).map((a) => a.member_id));
  const names = members.filter((m) => ids.has(m.user_id)).map((m) => short(m.email));
  return names.length ? { kind: 'shared', with: names } : { kind: 'private' };
}


// ---------------------------------------------------------------- app owner settings (migration 20261205300000)
/** Which AI provider parses typed/spoken notes, and whether the signed-in user is the app owner who may change it. */
export type AiProviderName = 'gemini' | 'deepseek';
export interface AiSettings { provider: AiProviderName; owner: boolean }
export const useAiSettings = create<{ value?: AiSettings }>(() => ({}));
export async function refreshAiSettings(): Promise<Result<AiSettings>> {
  const r = await call<AiSettings>('ai_settings');
  useAiSettings.setState({ value: r.ok ? r.value : undefined }); // missing function (not migrated) → menu stays hidden
  return r;
}
/** App owner only; the server refuses anyone else with `not_owner`. */
export async function saveAiProvider(provider: AiProviderName): Promise<Result<AiSettings>> {
  const r = await call<AiSettings>('set_ai_provider', { p_provider: provider });
  if (r.ok) useAiSettings.setState({ value: r.value });
  return r;
}

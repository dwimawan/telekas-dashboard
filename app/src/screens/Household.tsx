// Household sharing: members, invite code, join (re-oyenza/HOUSEHOLD_INVITE_DESIGN.md §6; CLONE_SPEC §7.8.5–7.8.6).
import { useCallback, useEffect, useState } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useT, type TKey } from '../lib/i18n';
import {
  acceptInvite, createInvite, formatCode, inviteLink, leaveHousehold, normalizeCode, previewInvite, refreshMembers,
  removeMember, revokeInvite, supabase, useMembers, useSync, type Invite, type InvitePreview, type Member,
} from '../store/sync';
import { Card, Modal, SectionTitle, toast } from '../components/ui';
import { askConfirm } from '../components/pickers';

type T = ReturnType<typeof useT>['t'];
const ERRORS = ['invalid_code', 'expired', 'household_full', 'own_invite', 'has_members', 'in_other_household', 'rate_limited',
  'is_member', 'not_owner', 'not_member', 'no_space', 'network', 'session_expired', 'schema_missing', 'pending_plan'];
export const errText = (t: T, code: string) => t(`household.err.${ERRORS.includes(code) ? code : 'unknown'}` as TKey);

function useDate() {
  const { lang } = useT();
  return (iso: string) => new Date(iso).toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

async function copy(text: string, t: T) {
  try { await navigator.clipboard.writeText(text); toast(t('household.copied')); } catch { toast(text); }
}

const Avatar = ({ email, you }: { email: string | null; you: boolean }) =>
  <span className={`hh-avatar${you ? ' you' : ''}`} aria-hidden>{(email ?? '?').slice(0, 1).toUpperCase()}</span>;

/** `/join/:code` → Settings › Household with the join code filled in (signed out: the account card is right above it). */
export function JoinRoute() {
  const { code = '' } = useParams();
  return <Navigate to={`/settings/household?join=${normalizeCode(code)}`} replace />;
}

export function HouseholdCard() {
  const { t } = useT();
  const sync = useSync();
  const [params, setParams] = useSearchParams();
  const linkCode = normalizeCode(params.get('join') ?? '');
  const members = useMembers((s) => s.list);
  const [loadError, setLoadError] = useState<string>();
  const [sheet, setSheet] = useState<'invite' | 'join'>();
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => { const r = await refreshMembers(); setLoadError(r.ok ? undefined : r.error); }, []);
  // While Settings is open, refresh after every finished sync: a join, leave or removal shows up there first.
  useEffect(() => { if (sync.userId) void load(); }, [sync.userId, sync.lastSyncAt, load]);
  useEffect(() => { if (linkCode && sync.userId) setSheet('join'); }, [linkCode, sync.userId]);

  if (!supabase) return null;
  const closeSheet = () => { setSheet(undefined); if (params.has('join')) { params.delete('join'); setParams(params, { replace: true }); } };

  if (!sync.userId) {
    return (
      <Card>
        <SectionTitle>{t('household.title')}</SectionTitle>
        <p className="muted small">{t('household.signIn')}</p>
        {linkCode && <p><span className="pill">{t('household.codeLabel')}: {formatCode(linkCode)}</span></p>}
      </Card>
    );
  }

  const me = members?.find((m) => m.you);
  const isMember = me?.role === 'member';
  const owner = members?.[0];
  const people = members?.length ?? 1;
  const status = isMember ? t('household.sharedBy', { email: owner?.email ?? '—' })
    : people > 1 ? t('household.sharedCount', { n: people }) : t('household.onlyYou');

  const remove = async (m: Member) => {
    if (!(await askConfirm(t('household.removeConfirm', { email: m.email ?? '—' }), { ok: t('household.remove'), danger: true }))) return;
    void removeMember(m.user_id).then((r) => { if (r.ok) void load(); else toast(errText(t, r.error)); });
  };
  const leave = async () => {
    if (!(await askConfirm(t('household.leaveConfirm', { email: owner?.email ?? '—' }), { ok: t('household.leave'), danger: true }))) return;
    setBusy(true);
    void leaveHousehold().then((r) => {
      setBusy(false);
      if (r.ok) { toast(t('household.left')); void load(); } else toast(errText(t, r.error));
    });
  };

  return (
    <Card>
      <SectionTitle>{t('household.title')}</SectionTitle>
      <p className="muted small">{status}</p>
      {loadError && <p className="warn small">{errText(t, loadError)}</p>}
      {members && (
        <div className="hh-list">
          {members.map((m) => (
            <div key={m.user_id} className="row plain">
              <Avatar email={m.email} you={m.you} />
              <span className="hh-who">{m.email ?? '—'}{m.you ? ` (${t('household.you')})` : ''}</span>
              <span className={`pill${m.role === 'owner' ? ' good' : ''}`}>{t(m.role === 'owner' ? 'household.owner' : 'household.member')}</span>
              {!isMember && !m.you && <button className="ghost small" onClick={() => remove(m)}>{t('household.remove')}</button>}
            </div>
          ))}
        </div>
      )}
      <div className="actions wrap">
        {!isMember && <button className="primary" onClick={() => setSheet('invite')}>{t('household.invite')}</button>}
        {!isMember && <button className="ghost" disabled={people > 1} onClick={() => setSheet('join')}>{t('household.join')}</button>}
        {isMember && <button className="danger" disabled={busy} onClick={leave}>{t('household.leave')}</button>}
      </div>
      {!isMember && people > 1 && <p className="muted small">{t('household.joinBlocked')}</p>}
      {sheet === 'invite' && <InviteSheet onClose={closeSheet} />}
      {sheet === 'join' && <JoinSheet initial={linkCode} onClose={closeSheet} onJoined={() => { closeSheet(); void load(); }} />}
    </Card>
  );
}

function InviteSheet({ onClose }: { onClose: () => void }) {
  const { t } = useT();
  const date = useDate();
  const [inv, setInv] = useState<Invite | null>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<'renew' | 'revoke'>();

  useEffect(() => {
    let live = true;
    void createInvite(false).then((r) => { if (!live) return; if (r.ok) setInv(r.value); else { setInv(null); setError(r.error); } });
    return () => { live = false; };
  }, []);

  const renew = async () => {
    setBusy('renew'); setError(undefined);
    const r = await createInvite(true); setBusy(undefined);
    if (r.ok) setInv(r.value); else setError(r.error);
  };
  const stop = async () => {
    setBusy('revoke');
    const r = await revokeInvite(); setBusy(undefined);
    if (r.ok) { setInv(null); toast(t('household.stopped')); } else setError(r.error);
  };

  const message = inv ? t('household.shareMessage', { link: inviteLink(inv.code), code: formatCode(inv.code) }) : '';
  return (
    <Modal title={t('household.inviteTitle')} onClose={onClose}>
      {inv === undefined && <p className="muted">…</p>}
      {inv && (
        <div className="hh-invite">
          <p className="muted small">{t('household.codeLabel')}</p>
          <p className="hh-code" aria-label={inv.code}>{formatCode(inv.code)}</p>
          <p className="small">
            <span className="pill">{t('household.expires', { date: date(inv.expires_at) })}</span>{' '}
            <span className={`pill${inv.full ? ' bad' : ''}`}>{t('household.peopleOf', { n: inv.members, limit: inv.limit })}</span>
          </p>
          {inv.full && <p className="warn small">{t('household.full')}</p>}
          <div className="actions wrap">
            <button className="ghost" disabled={inv.full} onClick={() => void copy(inv.code, t)}>{t('household.copyCode')}</button>
            <button className="ghost" disabled={inv.full} onClick={() => void copy(inviteLink(inv.code), t)}>{t('household.copyLink')}</button>
            <button className="primary" disabled={inv.full} onClick={() => void copy(message, t)}>{t('household.copyInvite')}</button>
          </div>
        </div>
      )}
      {inv === null && <p className="muted">{t('household.noCode')}</p>}
      {error && <p className="warn small">{errText(t, error)}</p>}
      <SectionTitle>{t('household.howItWorks')}</SectionTitle>
      <ol className="hh-steps">
        {([1, 2, 3] as const).map((n) => (
          <li key={n}><strong>{t(`household.step${n}` as TKey)}</strong><br /><span className="muted small">{t(`household.step${n}Body` as TKey)}</span></li>
        ))}
      </ol>
      <div className="actions wrap">
        <button className="ghost" disabled={!!busy} onClick={() => void renew()}>{t('household.newCode')}</button>
        <button className="danger" disabled={!!busy || !inv} onClick={() => void stop()}>{t('household.stop')}</button>
      </div>
    </Modal>
  );
}

function JoinSheet({ initial, onClose, onJoined }: { initial: string; onClose: () => void; onJoined: () => void }) {
  const { t } = useT();
  const date = useDate();
  const [code, setCode] = useState(normalizeCode(initial));
  const [preview, setPreview] = useState<{ code: string; value?: InvitePreview; error?: string }>();
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string>();

  useEffect(() => {
    setJoinError(undefined);
    if (code.length !== 6) { setPreview(undefined); return; }
    let live = true;
    void previewInvite(code).then((r) => { if (live) setPreview(r.ok ? { code, value: r.value } : { code, error: r.error }); });
    return () => { live = false; };
  }, [code]);

  const p = preview?.code === code ? preview : undefined;
  const loading = code.length === 6 && !p;
  const join = async () => {
    setJoining(true); setJoinError(undefined);
    const r = await acceptInvite(code); setJoining(false);
    if (!r.ok) { setJoinError(r.error); return; }
    toast(t(r.value.joined ? 'household.joined' : 'household.alreadyIn', { email: r.value.owner_email ?? '—' }));
    onJoined();
  };

  return (
    <Modal title={t('household.join')} onClose={onClose}>
      <label>{t('household.codeLabel')}
        <input className="hh-code-input" value={formatCode(code)} placeholder="ABC 234" maxLength={7} autoCapitalize="characters" autoCorrect="off" autoFocus={!initial}
          onChange={(e) => setCode(normalizeCode(e.target.value))} />
      </label>
      <p className="muted small">{t('household.codeHint')}</p>
      {loading && <p className="muted">…</p>}
      {p?.error && <p className="warn small">{errText(t, p.error)}</p>}
      {p?.value && (
        <div className="hh-preview">
          <p><strong>{t('household.ownedBy', { email: p.value.owner_email ?? '—' })}</strong></p>
          <p className="small">
            <span className={`pill${p.value.full ? ' bad' : ''}`}>{t('household.peopleOf', { n: p.value.members, limit: p.value.limit })}</span>{' '}
            <span className="pill">{t('household.expires', { date: date(p.value.expires_at) })}</span>
          </p>
          {!p.value.already_member && <p className="warn small">{t('household.joinWarning')}</p>}
          {joinError && <p className="warn small">{errText(t, joinError)}</p>}
          <div className="actions">
            <button className="primary" disabled={joining || (p.value.full && !p.value.already_member)} onClick={() => (p.value!.already_member ? onClose() : void join())}>
              {t(p.value.already_member ? 'household.open' : 'household.joinNow')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

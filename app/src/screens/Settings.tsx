// Settings as a stack of sheets, recovered from oyenza.app (CLONE_SPEC §10.4): Profile hub (/settings) → grouped menu
// (/settings/general) → pickers. Space, household, features, categories, CSV and account keep the clone's own content
// (§7.4 SS-5, §7.8, §8.3, §9.1, §11) inside the same sheets.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Route, Routes, useSearchParams } from 'react-router-dom';
import { addDays } from 'date-fns';
import { dayKey, formatMoney, parseDay, inRange } from '../lib/core';
import { csvRows, exportCsv, isDuplicate } from '../lib/insights';
import { useT, type TKey } from '../lib/i18n';
import {
  ADD_WAYS, BUDGET_DAYS, MODES, appearanceOf, canSaveDraft, currencyInfo, currencyName, currencySaveStep, daysUsing, deviceCurrency, generalMenu,
  latestTx, searchCurrencies, suggestedCurrency, type Appearance, type MenuRow, type Mode, type RowDetail,
} from '../lib/settingsModel';
import { isOn, useStore } from '../store/store';
import { eraseEverywhere, eraseThisDevice, refreshAiSettings, refreshSpaceAccess, resetPassword, saveAiProvider, signIn, signOut, signUp, setSpaceAccess, spaceSharing, supabase, syncNow, useAiSettings, useMembers, useSpaceAccess, useSync, type AiProviderName } from '../store/sync';
import { Card, SectionTitle, toast,useActive, useCategoryLook, useWalletName } from '../components/ui';
import { errText, HouseholdCard } from './Household';
import { askConfirm, askText, DateField, notify, OptionPicker, Select } from '../components/pickers';
import { ChoiceList, InfoDialog, ListRow, Panel, RadioRow, SaveButton, Section, Sheet, useSettingsNav, type Choice } from '../components/sheet';
import { ChoppyMark, Icon, type IconName } from '../components/icons';
import { VOICE_KEY } from './QuickAdd';
import { CategoriesPage } from './Categories';

const VERSION = '0.1.0';
const MODE_ICON: Record<Mode, IconName> = { expense: 'trendDown', cashflow: 'swap' };

// ---------------------------------------------------------------- Profile hub (oyenza settings/index)
function Hub() {
  const { t } = useT();
  const { push } = useSettingsNav();
  const sync = useSync();
  const s = useStore();
  const space = useActive().space;
  const featuresOn = (['arus', 'langganan', 'kekayaan'] as const).filter((f) => isOn(space, f)).length;
  const days = daysUsing(s.spaces.map((x) => x.createdAt), new Date());
  const handle = sync.userId && sync.email ? sync.email.split('@')[0] : undefined;
  const ai = useAiSettings((x) => x.value);
  useEffect(() => { if (sync.userId) void refreshAiSettings(); }, [sync.userId]);
  const Tile = ({ icon, label, detail, to }: { icon: IconName; label: string; detail?: string; to: string }) => (
    <button type="button" className="st-tile" aria-label={detail ? `${label}, ${detail}` : label} onClick={() => push(to)}>
      <Icon name={icon} /><span className="st-row-text"><span className="st-choice-title">{label}</span>{detail && <small>{detail}</small>}</span>
    </button>
  );
  return (
    <Sheet title={t('st.hubTitle')}>
      <Section>
        <Panel>
          <button type="button" className="st-profile" onClick={() => push('/settings/profile')}>
            <span className="st-avatar"><ChoppyMark /></span>
            <span className="st-row-text"><span className="st-profile-name">{s.settings.profileName || t('st.namePlaceholder')}</span>
              <small>{handle ? `@${handle}` : days === 1 ? t('st.joined1') : t('st.joinedN', { n: days })}</small></span>
          </button>
        </Panel>
        <Panel><ListRow icon="user" label={t('st.account')} sub={sync.userId ? sync.email ?? undefined : t('st.accountSignedOut')} onPress={() => push('/settings/account')} /></Panel>
      </Section>
      <div className="st-tiles">
        <Tile icon="apps" label={t('st.tileFeatures')} detail={featuresOn ? t('st.featuresOn', { n: featuresOn }) : t('st.featuresOff')} to="/settings/features" />
        <Tile icon="palette" label={t('st.categoryBudget')} to="/settings/categories" />
        <Tile icon="people" label={t('st.tileSpaces')} to="/settings/spaces" />
        <Tile icon="lock" label={t('st.tileHousehold')} to="/settings/household" />
      </div>
      <Panel><ListRow icon="gear" label={t('st.rowSettings')} sub={t('st.rowSettingsSub')} onPress={() => push('/settings/general')} /></Panel>
      {/* App owner only (reoyenza.app_config); the server refuses anyone else anyway. */}
      {ai?.owner && <Panel><ListRow icon="chat" label={t('st.aiProvider')} sub={t('st.aiProviderSub')} detail={t(`st.ai.${ai.provider}Title`)} onPress={() => push('/settings/ai')} /></Panel>}
      <div className="st-badges"><span>{t('st.version', { v: VERSION })}</span><span className={sync.userId ? '' : 'local'}>{sync.userId ? t('st.synced') : t('st.localOnly')}</span></div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Grouped menu (oyenza settings/general)
const ROW_ICON: Record<MenuRow['key'], IconName> = {
  categories: 'palette', currency: 'cash', budgetPeriod: 'calendar', addWay: 'plusCircle', csv: 'doc', appearance: 'moon', language: 'language', hideAmounts: 'eyeOff',
};
function General() {
  const { t } = useT();
  const { push } = useSettingsNav();
  const s = useStore();
  const space = useActive().space;
  const [ways, setWays] = useState(false);
  const detail = (d?: RowDetail): string | undefined => {
    if (!d) return undefined;
    switch (d.kind) {
      case 'text': return d.text;
      case 'day': return t('st.day', { n: d.day });
      case 'addWay': return d.way ? t(`st.way.${d.way}`) : t('st.wayNone');
      case 'appearance': return t(`st.appearance.${d.value}`);
      case 'lang': return t(`st.lang.${d.value}`);
    }
  };
  const sections = generalMenu({ currency: space?.currency, budgetStartDay: s.settings.budgetStartDay, addWay: s.settings.addWay, appearance: appearanceOf(s.settings), language: s.settings.language, hideAmounts: s.settings.hideAmounts });
  return (
    <Sheet title={t('st.rowSettings')} back>
      {sections.map((sec) => (
        <Section key={sec.key} title={t(`st.sec.${sec.key}`)}>
          <Panel>
            {sec.rows.map((r) => r.switchOn !== undefined
              ? <ListRow key={r.key} icon={ROW_ICON[r.key]} label={t(`st.row.${r.key}`)} sub={t('st.hideAmountsBody')} switchValue={r.switchOn} onSwitch={(v) => s.updateSettings({ hideAmounts: v })} />
              : <ListRow key={r.key} icon={ROW_ICON[r.key]} label={t(`st.row.${r.key}`)} detail={detail(r.detail)} onPress={() => (r.picker ? setWays(true) : r.to && push(r.to))} />)}
          </Panel>
        </Section>
      ))}
      {/* ST-5 OptionSheet: pick commits and closes; Escape or the backdrop closes with no change. */}
      {ways && <OptionPicker onClose={() => setWays(false)} spec={{
        title: t('st.row.addWay'), heading: t('st.row.addWay'), value: s.settings.addWay ?? '',
        options: ADD_WAYS.map((w) => ({ key: w, label: t(`st.way.${w}`), sub: t(`st.waySub.${w}`) })),
        onPick: (k) => s.updateSettings({ addWay: k as (typeof ADD_WAYS)[number] }),
      }} />}
    </Sheet>
  );
}

// ---------------------------------------------------------------- Budget period (commits on tap, then closes)
function BudgetPeriod() {
  const { t } = useT();
  const { closeSheet } = useSettingsNav();
  const day = useStore((x) => x.settings.budgetStartDay);
  const update = useStore((x) => x.updateSettings);
  return (
    <Sheet title={t('st.row.budgetPeriod')} back>
      <p className="st-caption">{t('st.period.body')}</p>
      <Section><div className="st-panel" role="radiogroup" aria-label={t('st.row.budgetPeriod')}>
        {BUDGET_DAYS.map((d) => <RadioRow key={d} label={t('st.day', { n: d })} on={d === day} onPress={() => { update({ budgetStartDay: d }); closeSheet(); }} />)}
      </div></Section>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Dark mode (applies instantly, stays open)
function AppearancePage() {
  const { t } = useT();
  const s = useStore();
  const value = appearanceOf(s.settings);
  const opts: Array<{ key: Appearance; icon: IconName }> = [{ key: 'system', icon: 'desktop' }, { key: 'light', icon: 'sun' }, { key: 'dark', icon: 'moon' }];
  return (
    <Sheet title={t('st.row.appearance')} back>
      <Section title={t('st.appearance.section')}>
        <div className="st-panel st-seg-wrap">
          <div className="segmented st-seg" role="tablist" aria-label={t('st.appearance.section')}>
            {opts.map((o) => <button key={o.key} type="button" role="tab" aria-selected={o.key === value} className={o.key === value ? 'on' : ''} onClick={() => s.updateSettings({ appearance: o.key })}><Icon name={o.icon} />{t(`st.appearance.${o.key}`)}</button>)}
          </div>
        </div>
      </Section>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Language (draft → Save changes)
function LanguagePage() {
  const { t } = useT();
  const { closeSheet } = useSettingsNav();
  const s = useStore();
  const [draft, setDraft] = useState(s.settings.language);
  const save = () => {
    s.updateSettings({ language: draft });
    try { localStorage.setItem(VOICE_KEY, draft); } catch { /* private mode */ } // oyenza saves voiceLang with it
    closeSheet();
  };
  const options: Array<Choice<typeof draft>> = [
    { key: 'id', title: t('st.language.idTitle'), body: t('st.language.idBody'), icon: 'language' },
    { key: 'en', title: t('st.language.enTitle'), body: t('st.language.enBody'), icon: 'globe' },
  ];
  return (
    <Sheet title={t('st.row.language')} back footer={<SaveButton label={t('st.saveChanges')} disabled={!canSaveDraft(draft, s.settings.language)} onPress={save} />}>
      <Section title={t('st.language.section')}><ChoiceList label={t('st.language.section')} options={options} value={draft} onChange={setDraft} /></Section>
    </Sheet>
  );
}

const useIsMember = () => useMembers((x) => x.list)?.find((m) => m.you)?.role === 'member';
function useTargetSpace() {
  const [params] = useSearchParams();
  const id = params.get('spaceId');
  return useStore((x) => x.spaces.find((sp) => sp.id === (id ?? x.activeSpaceId)) ?? (id ? undefined : x.spaces[0]));
}

// ---------------------------------------------------------------- Currency (draft → Save; confirm when the space has entries)
function CurrencyPage() {
  const { t, lang } = useT();
  const { closeSheet } = useSettingsNav();
  const space = useTargetSpace();
  const manySpaces = useStore((x) => x.spaces.length > 1);
  const all = useStore((x) => x.transactions);
  const readOnly = useIsMember();
  const [draft, setDraft] = useState(space?.currency ?? 'IDR');
  const [query, setQuery] = useState('');
  const [asking, setAsking] = useState(false);
  const device = useMemo(deviceCurrency, []);
  const txs = useMemo(() => all.filter((x) => x.spaceId === space?.id), [all, space?.id]);
  if (!space) return null;
  const current = space.currency;
  const commit = () => {
    const id = space.id;
    useStore.getState().updateSpace(id, { currency: draft });
    closeSheet();
    toast(t('st.cur.changed', { code: draft }), { label: t('common.undo'), run: () => useStore.getState().updateSpace(id, { currency: current }) });
  };
  const ex = latestTx(txs);
  const example = ex?.title ? t('st.cur.example', { title: ex.title, from: formatMoney(ex.amount, current, lang), to: formatMoney(ex.amount, draft, lang) }) : '';
  const body = [txs.length === 1 ? t('st.cur.confirmBody1', { code: draft }) : t('st.cur.confirmBodyN', { n: txs.length, code: draft }), example].filter(Boolean).join(' ');
  const list = searchCurrencies(query);
  const suggested = suggestedCurrency(device, draft, query);
  const row = (code: string): Choice<string> => ({ key: code, title: currencyName(code, lang), body: code, lead: <span className="st-choice-ico st-sym">{currencyInfo(code).symbol}</span> });
  const pick = readOnly ? () => undefined : setDraft;
  return (
    <Sheet title={t('st.row.currency')} back footer={<SaveButton label={t('st.saveChanges')} disabled={!canSaveDraft(draft, current, readOnly)} onPress={() => (currencySaveStep(txs.length) === 'confirm' ? setAsking(true) : commit())} />}>
      {readOnly ? <p className="st-caption">{t('st.cur.ownerOnly')}</p> : manySpaces && <p className="st-caption">{t('st.cur.forSpace', { space: `${space.emoji} ${space.name}` })}</p>}
      <label className="st-search"><Icon name="search" /><input type="search" value={query} placeholder={t('st.cur.search')} aria-label={t('st.cur.search')} onChange={(e) => setQuery(e.target.value)} /></label>
      {suggested && <Section title={t('st.cur.suggested')}><ChoiceList label={t('st.cur.suggested')} options={[row(suggested.code)]} value="" onChange={pick} disabled={readOnly} /></Section>}
      <Section title={t('st.cur.all')}>
        {list.length ? <ChoiceList label={t('st.cur.all')} options={list.map((c) => row(c.code))} value={draft} onChange={pick} disabled={readOnly} /> : <p className="st-caption">{t('st.cur.none')}</p>}
      </Section>
      <InfoDialog open={asking} onClose={() => setAsking(false)} icon="swap" title={t('st.cur.confirmTitle', { code: draft })} body={body}
        actions={[{ label: t('st.cur.confirm', { code: draft }), onPress: commit }, { label: t('common.cancel'), variant: 'secondary' }]} />
    </Sheet>
  );
}

// ---------------------------------------------------------------- Tracking mode (draft → Save → confirm → explain → close flow)
function TrackingModePage() {
  const { t } = useT();
  const { push, closeFlow } = useSettingsNav();
  const space = useTargetSpace();
  const [draft, setDraft] = useState<Mode>(space?.trackingMode ?? 'cashflow');
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState<Mode>();
  if (!space) return null;
  const options: Array<Choice<Mode>> = MODES.map((m) => ({ key: m, title: t(`st.modes.${m}`), body: t(`st.modes.${m}Body`), icon: MODE_ICON[m] }));
  const switchTo = () => { useStore.getState().updateSpace(space.id, { trackingMode: draft }); setDone(draft); };
  return (
    <Sheet title={t('st.modes.title')} back footer={<SaveButton label={t('st.saveChanges')} disabled={!canSaveDraft(draft, space.trackingMode)} onPress={() => setAsking(true)} />}>
      <Section title={t('st.modes.section')}><ChoiceList label={t('st.modes.section')} options={options} value={draft} onChange={setDraft} /></Section>
      <Section><Panel><ListRow icon="pie" label={t('st.modes.wealthLink')} sub={t('st.modes.wealthLinkBody')} onPress={() => push('/settings/features')} /></Panel></Section>
      <InfoDialog open={asking} onClose={() => setAsking(false)} icon={MODE_ICON[draft]} title={t(`st.modes.${draft}`)}
        body={t('st.modes.switchBody', { title: t(`st.modes.${draft}`), body: t(`st.modes.${draft}Body`) })}
        actions={[{ label: t('st.modes.yesSwitch'), onPress: switchTo }, { label: t('common.cancel'), variant: 'secondary' }]} />
      <InfoDialog open={!!done} onClose={() => { setDone(undefined); closeFlow(); }} icon={done && MODE_ICON[done]} title={done ? t(`st.modes.${done}`) : ''}
        body={done && t(`st.modes.explain.${done}`)} bullets={done ? ([1, 2, 3] as const).map((i) => t(`st.modes.explain.${done}${i}` as TKey)) : []}
        actions={[{ label: t('st.modes.okay') }]} />
    </Sheet>
  );
}

// ---------------------------------------------------------------- AI provider (app owner only; draft → Save)
function AiProviderPage() {
  const { t } = useT();
  const { closeSheet } = useSettingsNav();
  const ai = useAiSettings((x) => x.value);
  const [draft, setDraft] = useState<AiProviderName>(ai?.provider ?? 'deepseek');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (ai) setDraft(ai.provider); }, [ai?.provider]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ai?.owner) return null;
  const save = async () => {
    setBusy(true);
    const r = await saveAiProvider(draft);
    setBusy(false);
    if (!r.ok) { toast(errText(t, r.error)); return; }
    toast(t('st.ai.saved', { name: t(`st.ai.${draft}Title`) }));
    closeSheet();
  };
  const options: Array<Choice<AiProviderName>> = (['deepseek', 'gemini'] as const).map((p) => ({ key: p, title: t(`st.ai.${p}Title`), body: t(`st.ai.${p}Body`), icon: 'chat' }));
  return (
    <Sheet title={t('st.aiProvider')} back footer={<SaveButton label={t('st.saveChanges')} disabled={busy || !canSaveDraft(draft, ai.provider)} onPress={() => void save()} />}>
      <p className="st-caption">{t('st.ai.body')}</p>
      <Section title={t('st.ai.section')}><ChoiceList label={t('st.ai.section')} options={options} value={draft} onChange={setDraft} /></Section>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Profile name (draft → Save)
function ProfilePage() {
  const { t } = useT();
  const { closeSheet } = useSettingsNav();
  const s = useStore();
  const [name, setName] = useState(s.settings.profileName);
  return (
    <Sheet title={t('st.profileTitle')} back footer={<SaveButton label={t('st.saveChanges')} disabled={!canSaveDraft(name.trim(), s.settings.profileName)} onPress={() => { s.updateSettings({ profileName: name.trim() }); closeSheet(); }} />}>
      <Section title={t('st.name')}><input value={name} maxLength={40} placeholder={t('st.namePlaceholder')} aria-label={t('st.name')} onChange={(e) => setName(e.target.value)} /></Section>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Account (§11)
function AccountCard() {
  const { t } = useT();
  const sync = useSync();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true); setMsg('');
    const r = await fn(); setBusy(false);
    if (r === 'check_email') setMsg(t('auth.checkEmail'));
    else if (r === 'reset_sent') setMsg(t('auth.resetSent'));
    else if (r) setMsg(t(`auth.err.${r}` as TKey));
  };
  if (!supabase) return <Card><SectionTitle>{t('settings.account')}</SectionTitle><p className="muted">{t('auth.err.not_configured')}</p></Card>;
  if (sync.userId) {
    return (
      <Card>
        <SectionTitle>{t('settings.account')}</SectionTitle>
        <p>{sync.email}</p>
        <p className={`muted small status-${sync.status}`}>{t(`sync.${sync.status}` as TKey)}{sync.error === 'schema_missing' ? ` · ${t('sync.schemaMissing')}` : sync.error && sync.status === 'error' ? ` · ${sync.error}` : ''}</p>
        <div className="actions wrap">
          <button className="ghost" onClick={() => void syncNow()}>{t('sync.now')}</button>
          <button className="ghost" onClick={() => void signOut()}>{t('auth.signOut')}</button>
          <button className="danger" onClick={async () => { if (await askConfirm(t('settings.eraseEverywhere') + '?', { ok: t('settings.eraseEverywhere'), danger: true })) void eraseEverywhere().then((r) => { if (r) toast(r === 'not_owner' ? t('settings.eraseOwnerOnly') : r); }); }}>{t('settings.eraseEverywhere')}</button>
        </div>
      </Card>
    );
  }
  return (
    <Card>
      <SectionTitle>{t('settings.account')}</SectionTitle>
      {sync.error === 'session_expired' && <p className="warn small">{t('sync.sessionExpired')}</p>}
      <label>{t('auth.email')}<input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>{t('auth.password')}<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {msg && <p className="muted small">{msg}</p>}
      <div className="actions wrap">
        <button className="primary" disabled={busy || !email || !password} onClick={() => void run(() => signIn(email, password))}>{t('auth.signIn')}</button>
        <button className="ghost" disabled={busy || !email || password.length < 6} onClick={() => void run(() => signUp(email, password))}>{t('auth.signUp')}</button>
        <button className="ghost" disabled={busy || !email} onClick={() => void run(async () => (await resetPassword(email)) ?? 'reset_sent')}>{t('auth.forgot')}</button>
      </div>
    </Card>
  );
}
function AccountPage() {
  const { t } = useT();
  return (
    <Sheet title={t('st.account')} back>
      <AccountCard />
      <Card><button className="danger wide" onClick={async () => { if (await askConfirm(t('settings.resetConfirm'), { ok: t('settings.reset'), danger: true })) void eraseThisDevice(); }}>{t('settings.reset')}</button></Card>
    </Sheet>
  );
}
function HouseholdPage() {
  const { t } = useT();
  const signedIn = useSync((x) => !!x.userId);
  return <Sheet title={t('st.tileHousehold')} back>{!signedIn && <AccountCard />}<HouseholdCard /></Sheet>;
}

// ---------------------------------------------------------------- Spaces (§7.8.2): sharing, name, mode, currency
function SpacesPage() {
  const { t } = useT();
  const { push } = useSettingsNav();
  const s = useStore();
  const space = useActive().space;
  const userId = useSync((x) => x.userId);
  const members = useMembers((x) => x.list);
  const access = useSpaceAccess((x) => x.list);
  useEffect(() => { if (userId) void refreshSpaceAccess(); }, [userId]);
  // Only the owner renames or deletes a space (SPACE_PRIVACY_DESIGN D10); the server undoes a member's attempt anyway.
  const isMember = members?.find((m) => m.you)?.role === 'member';
  const sharing = space ? spaceSharing(space.id, access, members) : undefined;
  const others = !isMember && members && members.length > 1 ? members.filter((m) => m.role === 'member') : [];
  const [busy, setBusy] = useState<string>();
  const share = async (memberId: string, email: string, grant: boolean) => {
    if (!space) return;
    if (!(await askConfirm(t(grant ? 'settings.shareConfirm' : 'settings.unshareConfirm', { name: space.name, email })))) return;
    setBusy(memberId);
    const r = await setSpaceAccess(space.id, memberId, grant);
    setBusy(undefined);
    if (!r.ok) toast(errText(t, r.error));
  };
  // CLONE_SPEC SP-2 / §7.8 SL: keep at least one space; deleting removes everything in it (synced as deletes).
  const deleteSpace = async (sp: NonNullable<typeof space>) => {
    if (s.spaces.length <= 1) { void notify(t('settings.lastSpace')); return; }
    const n = s.transactions.filter((x) => x.spaceId === sp.id).length;
    if (await askConfirm(t('settings.deleteSpaceConfirm', { name: sp.name, n }), { ok: t('settings.deleteSpace'), danger: true })) s.deleteSpace(sp.id);
  };
  const newSpace = async () => {
    const name = (await askText(t('settings.spaceName'), { ok: t('common.add') }))?.trim();
    if (name) s.createSpace({ name, emoji: '📁', currency: space?.currency ?? 'IDR', trackingMode: 'cashflow' });
  };
  return (
    <Sheet title={t('st.spacesTitle')} back>
      <Card>
        <SectionTitle>{t('settings.space')}</SectionTitle>
        <Select label={t('settings.space')} value={space?.id ?? ''} onChange={s.setActiveSpace} options={s.spaces.map((x) => ({ key: x.id, label: x.name, emoji: x.emoji }))} />
        {sharing && sharing.kind !== 'solo' && (
          <p className="muted small">
            {sharing.kind === 'private' && `🔒 ${t('settings.spaceOnlyYou')}`}
            {sharing.kind === 'shared' && `👥 ${t('settings.spaceSharedWith', { names: sharing.with.join(', ') })}`}
            {sharing.kind === 'sharedBy' && `👥 ${t('settings.spaceSharedBy', { owner: sharing.owner })}`}
          </p>
        )}
        {space && others.length > 0 && (
          <div>
            <p className="small">{t('settings.shareWith')}</p>
            {others.map((m) => {
              const on = !!access?.some((x) => x.space_id === space.id && x.member_id === m.user_id);
              const email = m.email ?? '—';
              return <label key={m.user_id} className="check"><input type="checkbox" checked={on} disabled={busy !== undefined || access === undefined} onChange={() => void share(m.user_id, email, !on)} /> {email}</label>;
            })}
          </div>
        )}
        {space && <label>{t('settings.spaceName')}<input value={space.name} readOnly={isMember} title={isMember ? t('settings.spaceOwnerOnly') : undefined} onChange={(e) => { if (!isMember) s.updateSpace(space.id, { name: e.target.value }); }} /></label>}
        <div className="actions wrap">
          <button className="ghost" onClick={() => void newSpace()}>+ {t('settings.newSpace')}</button>
          {space && !isMember && <button className="danger" onClick={() => deleteSpace(space)}>{t('settings.deleteSpace')}</button>}
        </div>
        {isMember && <p className="muted small">{t('settings.spaceOwnerOnly')}</p>}
      </Card>
      {space && (
        <Panel>
          <ListRow icon={MODE_ICON[space.trackingMode]} label={t('st.trackingMode')} detail={t(`st.modes.${space.trackingMode}`)} onPress={() => push(`/settings/tracking-mode?spaceId=${space.id}`)} />
          <ListRow icon="cash" label={t('st.row.currency')} detail={`${currencyInfo(space.currency).symbol} · ${space.currency}`} onPress={() => push(`/settings/currency?spaceId=${space.id}`)} />
        </Panel>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------- Features (§8.3)
function FeaturesPage() {
  const { t } = useT();
  const s = useStore();
  const space = useActive().space;
  return (
    <Sheet title={t('st.tileFeatures')} back>
      <Panel>
        {(['arus', 'langganan', 'kekayaan'] as const).map((f) => <ListRow key={f} icon={f === 'arus' ? 'flow' : f === 'langganan' ? 'repeat' : 'pie'} label={t(`feature.${f}`)} switchValue={isOn(space, f)} onSwitch={(v) => s.setFeature(f, v)} />)}
      </Panel>
    </Sheet>
  );
}

// ---------------------------------------------------------------- CSV (§9.1)
function CsvPage() {
  const { t, lang } = useT();
  const a = useActive();
  const s = useStore();
  const look = useCategoryLook(); const walletName = useWalletName();
  const today = dayKey(new Date());
  const [from, setFrom] = useState(dayKey(addDays(new Date(), -30))); const [to, setTo] = useState(today);
  const fileRef = useRef<HTMLInputElement>(null);
  // Undo removes the whole batch in every space (the telekas batch spans three). Members see only part of it, so only
  // the owner (or a solo user) may undo; always confirm with the real count.
  const isMember = useIsMember();
  const undo = async (id: string) => {
    const txs = s.transactions.filter((x) => x.importId === id);
    const spaces = new Set(txs.map((x) => x.spaceId)).size;
    if (await askConfirm(t('settings.undoImportConfirm', { n: txs.length, spaces }), { ok: t('settings.undoImport'), danger: true })) s.undoImport(id);
  };
  const doExport = () => {
    const txs = a.transactions.filter((x) => inRange(x.date, { start: parseDay(from), end: addDays(parseDay(to), 1) }));
    if (!txs.some((x) => x.type !== 'transfer')) { toast(t('settings.nothingToExport')); return; }
    const csv = exportCsv(txs, { currency: a.currency, categoryName: (id) => (id ? look(id).name : ''), walletName });
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `choppy-${from.replace(/-/g, '')}-${to.replace(/-/g, '')}.csv`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const doImport = async (file: File) => {
    try {
      const { rows, skipped: badRows } = csvRows(await file.text());
      if (!rows.length) { toast(t('settings.importFailed')); return; }
      // CSV-I7: create missing wallets/categories.
      const walletId = (name: string) => {
        const n = name.trim(); if (!n) return a.wallets[0]?.id ?? s.addWallet({ name: lang === 'id' ? 'Tunai' : 'Cash', type: 'cash' });
        const st = useStore.getState(); const found = st.wallets.find((w) => w.spaceId === a.space?.id && w.name.toLowerCase() === n.toLowerCase());
        return found?.id ?? s.addWallet({ name: n, type: 'bank' });
      };
      const categoryId = (name: string, kind: 'expense' | 'income') => {
        const n = name.trim(); if (!n) return undefined;
        const st = useStore.getState(); const found = st.categories.find((c) => c.spaceId === a.space?.id && c.name.toLowerCase() === n.toLowerCase());
        return found?.id ?? s.addCategory({ kind, name: n, emoji: '🏷️', color: '#A1A1AA' });
      };
      let dup = 0;
      const existing = useStore.getState().transactions;
      const toAdd = rows.flatMap((r) => {
        const wid = walletId(r.wallet);
        if (isDuplicate(r, existing, wid)) { dup++; return []; }
        return [{ type: r.type, amount: r.amount, title: r.title || undefined, categoryId: r.type === 'adjustment' ? undefined : categoryId(r.category, r.type === 'income' ? 'income' : 'expense'), walletId: wid, note: r.notes || undefined, date: r.date, externalRef: r.externalRef }];
      });
      if (toAdd.length) s.importTransactions(toAdd, { fileName: file.name, skipped: dup + badRows });
      toast(t('settings.imported', { n: toAdd.length, k: dup }));
    } catch { toast(t('settings.importFailed')); }
  };
  return (
    <Sheet title={t('settings.csv')} back>
      <Card>
        <div className="grid2">
          <label>{t('settings.from')}<DateField label={t('settings.from')} value={from} onChange={setFrom} /></label>
          <label>{t('settings.to')}<DateField label={t('settings.to')} value={to} max={today} onChange={setTo} /></label>
        </div>
        <div className="actions wrap">
          <button className="primary" onClick={doExport}>{t('settings.export')}</button>
          <button className="ghost" onClick={() => fileRef.current?.click()}>{t('settings.import')}</button>
          <input ref={fileRef} type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void doImport(f); e.target.value = ''; }} />
        </div>
        {a.imports.length > 0 && (<>
          <p className="muted small">{t('settings.imports')}</p>
          {a.imports.map((i) => <div key={i.id} className={`row ${i.undoneAt ? 'muted' : ''}`}><span className="grow">{i.fileName}<br /><span className="small">{i.totals.count} · {i.from?.slice(0, 10)} – {i.to?.slice(0, 10)}</span></span>{!i.undoneAt && !isMember && <button className="ghost" onClick={() => undo(i.id)}>{t('settings.undoImport')}</button>}</div>)}
        </>)}
      </Card>
    </Sheet>
  );
}

/** Every /settings/* sheet. Rendered on top of the page the user came from (App keeps that page underneath). */
export default function SettingsRoutes() {
  return (
    <Routes>
      <Route path="/settings" element={<Hub />} />
      <Route path="/settings/general" element={<General />} />
      <Route path="/settings/budget-period" element={<BudgetPeriod />} />
      <Route path="/settings/appearance" element={<AppearancePage />} />
      <Route path="/settings/language" element={<LanguagePage />} />
      <Route path="/settings/currency" element={<CurrencyPage />} />
      <Route path="/settings/tracking-mode" element={<TrackingModePage />} />
      <Route path="/settings/profile" element={<ProfilePage />} />
      <Route path="/settings/account" element={<AccountPage />} />
      <Route path="/settings/household" element={<HouseholdPage />} />
      <Route path="/settings/spaces" element={<SpacesPage />} />
      <Route path="/settings/features" element={<FeaturesPage />} />
      <Route path="/settings/categories" element={<CategoriesPage />} />
      <Route path="/settings/csv" element={<CsvPage />} />
      <Route path="/settings/ai" element={<AiProviderPage />} />
      <Route path="/settings/*" element={<Hub />} />
    </Routes>
  );
}

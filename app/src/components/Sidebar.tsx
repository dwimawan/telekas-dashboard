// Desktop sidebar (CLONE_SPEC §6.2 NAV-2, NAV-4…NAV-9). Layout observed on oyenza.app in the user's own browser on
// 2026-12-05 and read from the shipped DesktopTabs module; this is original code.
// Three stacked parts: a pinned header (brand + actions, space switcher, jump launcher), a scrolling nav list whose
// top/bottom hairlines appear only while there is content past that edge, and a pinned footer (add + account).
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useT } from '../lib/i18n';
import { isOn, useStore, type Space } from '../store/store';
import { refreshSpaceAccess, spaceSharing, useMembers, useSpaceAccess, useSync } from '../store/sync';
import { openAdd, openQuickAdd } from '../screens/QuickAdd';
import { useSettingsNav } from './sheet';
import { useActive } from './ui';
import { askText } from './pickers';
import { ChoppyMark, Icon, type IconName } from './icons';
import { useOpenAssistant } from '../screens/Assistant';
import { askTarget, launcherOrder } from '../lib/agentModel';

/** Feature doors in registry order (NAV-5). The sidebar lists the enabled ones. */
export const FEATURE_NAV: Array<{ id: 'arus' | 'kekayaan' | 'langganan'; to: string; icon: IconName; label: 'nav.flow' | 'tab.wealth' | 'nav.subs' }> = [
  { id: 'arus', to: '/flow', icon: 'flow', label: 'nav.flow' },
  { id: 'kekayaan', to: '/wealth', icon: 'pie', label: 'tab.wealth' },
  { id: 'langganan', to: '/subscriptions', icon: 'repeat', label: 'nav.subs' },
];

type T = ReturnType<typeof useT>['t'];
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const launcherKeys = () => (isMac ? '⌘K' : 'Ctrl K');

/** Subtitle under a space name: sharing state when in a household, else its tracking mode (NAV-6). */
function useSpaceNote(t: T) {
  const members = useMembers((x) => x.list);
  const access = useSpaceAccess((x) => x.list);
  return (sp: Space) => {
    const sh = spaceSharing(sp.id, access, members);
    if (sh.kind === 'private') return t('settings.spaceOnlyYou');
    if (sh.kind === 'shared') return t('household.sharedCount', { n: sh.with.length + 1 });
    if (sh.kind === 'sharedBy') return t('settings.spaceSharedBy', { owner: sh.owner });
    return t(`settings.mode.${sp.trackingMode}`);
  };
}

/** Close on Escape or a click outside `ref`. */
function useDismiss(open: boolean, ref: RefObject<HTMLElement>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    // pointerdown, not mousedown: iOS Safari sends no mouse events for taps on non-clickable areas.
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open, ref, close]);
}

interface MenuItem { key: string; label: string; sub?: string; leading?: ReactNode; icon?: IconName; checked?: boolean; divider?: boolean; onPress: () => void }
function Menu({ items, onClose, className }: { items: MenuItem[]; onClose: () => void; className?: string }) {
  return (
    <div className={`side-menu ${className ?? ''}`} role="menu">
      {items.map((x) => (
        <div key={x.key}>
          {x.divider && <div className="side-menu-sep" />}
          <button role="menuitem" className="side-menu-item" onClick={() => { onClose(); x.onPress(); }}>
            {x.checked !== undefined && <span className="side-menu-check">{x.checked && <Icon name="check" />}</span>}
            {x.leading}
            {x.icon && <Icon name={x.icon} />}
            <span className="side-menu-text"><span>{x.label}</span>{x.sub && <small>{x.sub}</small>}</span>
          </button>
        </div>
      ))}
    </div>
  );
}

function Notifications() {
  const { t } = useT();
  const items = useStore((s) => s.notifications);
  const markAllRead = useStore((s) => s.markAllRead);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, ref, () => setOpen(false));
  const unread = items.filter((n) => !n.read).length;
  return (
    <div className="side-pop-anchor" ref={ref}>
      <button className="side-icon-btn" aria-label={t('side.notifications')} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="bell" />{unread > 0 && <span className="side-unread" />}
      </button>
      {open && (
        <div className="side-menu side-notices" role="dialog" aria-label={t('side.notifications')}>
          <div className="side-notices-head"><strong>{t('side.notifications')}</strong>
            {unread > 0 && <button className="link" onClick={markAllRead}>{t('side.markRead')}</button>}</div>
          {items.length === 0 ? <p className="muted small">{t('side.noNotifications')}</p>
            : items.slice(0, 20).map((n) => (
              <div key={n.id} className={`side-notice ${n.read ? '' : 'unread'}`}><strong>{n.title}</strong><span>{n.body}</span></div>
            ))}
        </div>
      )}
    </div>
  );
}

function Brand() {
  const { t } = useT();
  const signedIn = useSync((s) => !!s.userId);
  const { push } = useSettingsNav();
  return (
    <div className="side-brand">
      <ChoppyMark />
      <span className="side-brand-name">Choppy</span>
      <div className="side-actions">
        <Notifications />
        {!signedIn && <button className="side-icon-btn" aria-label={t('nav.settings')} onClick={() => push('/settings')}><Icon name="sliders" /></button>}
      </div>
    </div>
  );
}

export function SpaceSwitcher() {
  const { t } = useT();
  const s = useStore();
  const space = useActive().space;
  const note = useSpaceNote(t);
  const nav = useNavigate();
  const loc = useLocation();
  const settingsNav = useSettingsNav();
  const userId = useSync((x) => x.userId);
  useEffect(() => { if (userId) void refreshSpaceAccess(); }, [userId]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, ref, () => setOpen(false));
  if (!space) return null;
  // After switching, leave a feature screen the new space has turned off (oyenza does the same).
  const choose = (sp: Space) => {
    s.setActiveSpace(sp.id);
    const door = FEATURE_NAV.find((f) => loc.pathname === f.to || loc.pathname.startsWith(`${f.to}/`));
    if (door && !isOn(sp, door.id)) nav('/');
  };
  const create = async () => {
    const name = (await askText(t('settings.spaceName'), { ok: t('common.add') }))?.trim();
    if (name) s.createSpace({ name, emoji: '📁', currency: space.currency, trackingMode: 'cashflow' });
  };
  const items: MenuItem[] = [
    ...s.spaces.map((sp) => ({ key: sp.id, label: sp.name, sub: note(sp), leading: <span className="side-menu-emoji">{sp.emoji}</span>, checked: sp.id === space.id, onPress: () => choose(sp) })),
    { key: 'new', label: t('settings.newSpace'), icon: 'plusCircle', divider: true, onPress: () => void create() },
    { key: 'join', label: t('side.joinCode'), icon: 'people', divider: true, onPress: () => settingsNav.push('/settings/household') },
    { key: 'settings', label: t('side.spaceSettings'), icon: 'sliders', divider: true, onPress: () => settingsNav.push('/settings/spaces') },
  ];
  return (
    <div className="side-pop-anchor" ref={ref}>
      <button className="side-switcher" aria-label={`${space.name}, ${t('side.switchSpace')}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="side-space-emoji">{space.emoji}</span>
        <span className="side-switcher-text"><strong>{space.name}</strong><small>{note(space)}</small></span>
        <Icon name="chevExpand" />
      </button>
      {open && <Menu items={items} onClose={() => setOpen(false)} className="side-space-menu" />}
    </div>
  );
}

export interface Dest { key: string; label: string; sub?: string; icon: IconName; run: () => void }
/** Launcher destinations matching a typed query (also the home ask box's focus matches, AO-T3). */
export const matchDests = (dests: Dest[], query: string) => dests.filter((d) => d.label.toLowerCase().includes(query.trim().toLowerCase()));

/** Jump destinations: money pages, enabled features, add, settings (NAV-7). */
export function useJumpDests(): Dest[] {
  const { t } = useT();
  const a = useActive();
  const nav = useNavigate();
  const settingsNav = useSettingsNav();
  const walletsLabel = a.mode === 'expense' ? t('tab.spending') : t('tab.wallets');
  const money: Array<{ to: string; icon: IconName; label: string }> = [
    { to: '/', icon: 'home', label: t('side.overview') }, { to: '/history', icon: 'list', label: t('side.transactions') },
    { to: '/reports', icon: 'chart', label: t('tab.reports') }, { to: '/wallets', icon: 'wallet', label: walletsLabel },
  ];
  const features = FEATURE_NAV.filter((f) => isOn(a.space, f.id));
  return [
    ...money.map((m) => ({ key: m.to, label: m.label, icon: m.icon, run: () => nav(m.to) })),
    ...features.map((f) => ({ key: f.to, label: t(f.label), icon: f.icon, run: () => nav(f.to) })),
    { key: 'add', label: t('nav.addTx'), icon: 'plus', run: () => openAdd() },
    { key: '/settings', label: t('nav.settings'), icon: 'sliders', run: () => settingsNav.push('/settings') },
  ];
}

function Launcher({ dests, onClose }: { dests: Dest[]; onClose: () => void }) {
  const { t } = useT();
  const ask = useOpenAssistant();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const query = q.trim();
  const list = useMemo<Dest[]>(() => {
    const hits = matchDests(dests, query);
    // Anything typed can also be logged as a transaction note (the AI parses it in Quick add).
    const note: Dest[] = query ? [{ key: 'note', label: t('side.jumpNote', { q: query }), icon: 'plus', run: () => openQuickAdd({ kind: 'note', text: query }) }] : [];
    // AO-T4: "Ask Oyen" comes first while nothing is typed and last once there is a query.
    const askRow: Dest = { key: 'ask', label: query ? t('launcher.ask', { q: query }) : t('launcher.askEmpty'), icon: 'chat', run: () => ask(askTarget(query)) };
    return launcherOrder([...hits, ...note], query, askRow);
  }, [dests, query, t, ask]);
  useEffect(() => setSel(0), [query]);
  const go = (d: Dest | undefined) => { if (!d) return; onClose(); d.run(); };
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((i) => Math.min(i + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); go(list[sel]); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };
  return (
    <div className="launcher-backdrop" onMouseDown={onClose}>
      <div className="launcher" role="dialog" aria-label={t('side.jump')} onMouseDown={(e) => e.stopPropagation()}>
        <label className="launcher-input"><Icon name="search" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder={t('side.jumpPh')} aria-label={t('side.jump')} />
        </label>
        <div className="launcher-list" role="listbox">
          {list.map((d, i) => (
            <button key={d.key} role="option" aria-selected={i === sel} className={i === sel ? 'on' : ''} onMouseEnter={() => setSel(i)} onClick={() => go(d)}>
              <span className="launcher-ico"><Icon name={d.icon} /></span>
              <span className="side-menu-text"><span>{d.label}</span>{d.sub && <small>{d.sub}</small>}</span>
            </button>
          ))}
        </div>
        <div className="launcher-foot"><span><kbd>↑</kbd><kbd>↓</kbd> {t('side.move')}</span><span><kbd>↵</kbd> {t('side.open')}</span></div>
      </div>
    </div>
  );
}

function NavItem({ to, icon, label, state }: { to: string; icon: IconName; label: string; state?: unknown }) {
  return (
    <NavLink to={to} state={state} end={to === '/'} className="side-nav">
      <Icon name={icon} /><span className="side-nav-label">{label}</span>
    </NavLink>
  );
}

/** Scroll area with edge hairlines shown only when content continues past that edge (NAV-4). */
function NavScroll({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ above: false, below: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const above = el.scrollTop > 1;
      const below = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
      setEdges((e) => (e.above === above && e.below === below ? e : { above, below }));
    };
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => { el.removeEventListener('scroll', measure); ro.disconnect(); };
  }, []);
  return (
    <>
      <div className={`side-edge ${edges.above ? 'on' : ''}`} />
      <div className="side-scroll" ref={ref}><div className="side-list">{children}</div></div>
      <div className={`side-edge ${edges.below ? 'on' : ''}`} />
    </>
  );
}

function syncedAt(iso: string, lang: string) {
  const d = new Date(iso);
  const loc = lang === 'id' ? 'id-ID' : 'en-GB';
  return `${d.toLocaleDateString(loc, { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit', hour12: false })}`;
}

function Account() {
  const { t } = useT();
  const sync = useSync();
  const profileName = useStore((s) => s.settings.profileName);
  const lang = useStore((s) => s.settings.language);
  const { push } = useSettingsNav();
  const signedIn = !!sync.userId;
  const name = profileName || sync.email || t('side.signIn');
  const handle = signedIn && sync.email ? sync.email.split('@')[0] : undefined;
  const dot = !signedIn ? (sync.ended ? 'warn' : 'off') : sync.status === 'idle' ? 'ok' : sync.status === 'syncing' ? 'busy' : 'warn';
  const line = !signedIn ? t(sync.ended ? 'side.sessionEnded' : 'side.localOnly')
    : sync.status === 'idle' && sync.lastSyncAt ? t('side.lastSynced', { time: syncedAt(sync.lastSyncAt, lang) }) : t(`sync.${sync.status}`);
  return (
    <button className="side-account" onClick={() => push('/settings')} aria-label={[name, handle && `@${handle}`].filter(Boolean).join(', ')}>
      <span className="side-avatar"><ChoppyMark /></span>
      <span className="side-account-text">
        <span className="side-who"><strong>{name}</strong>{handle && handle !== name && <small>@{handle}</small>}</span>
        <span className="side-status"><i className={`dot-${dot}`} />{line}</span>
      </span>
    </button>
  );
}

export default function Sidebar() {
  const { t } = useT();
  const a = useActive();
  const loc = useLocation();
  const [launcher, setLauncher] = useState(false);
  // ⌘K / Ctrl K toggles the launcher from anywhere (NAV-7).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.altKey) { e.preventDefault(); setLauncher((v) => !v); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const walletsLabel = a.mode === 'expense' ? t('tab.spending') : t('tab.wallets');
  const money: Array<{ to: string; icon: IconName; label: string }> = [
    { to: '/', icon: 'home', label: t('side.overview') }, { to: '/history', icon: 'list', label: t('side.transactions') },
    { to: '/reports', icon: 'chart', label: t('tab.reports') }, { to: '/wallets', icon: 'wallet', label: walletsLabel },
  ];
  const features = FEATURE_NAV.filter((f) => isOn(a.space, f.id));
  const dests = useJumpDests();
  return (
    <nav className="sidenav" aria-label="main">
      <div className="side-pinned">
        <Brand />
        <SpaceSwitcher />
        <button className="side-ask" onClick={() => setLauncher(true)} aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}>
          <Icon name="chat" /><span>{t('side.jump')}</span><kbd>{launcherKeys()}</kbd>
        </button>
      </div>
      <NavScroll>
        <div className="side-group">{t('nav.groupMoney')}</div>
        {money.map((m) => <NavItem key={m.to} {...m} />)}
        <div className="side-group">{t('nav.groupFeatures')}</div>
        {features.map((f) => <NavItem key={f.to} to={f.to} icon={f.icon} label={t(f.label)} />)}
        <NavItem to="/settings/features" state={{ bg: loc, depth: 1 }} icon="apps" label={features.length ? t('side.allFeatures') : t('side.browseFeatures')} />
      </NavScroll>
      <div className="side-pinned side-footer">
        <button className="side-add" onClick={() => openAdd()} aria-keyshortcuts="N"><Icon name="plus" />{t('nav.addTx')}<kbd>N</kbd></button>
        <Account />
      </div>
      {launcher && <Launcher dests={dests} onClose={() => setLauncher(false)} />}
    </nav>
  );
}

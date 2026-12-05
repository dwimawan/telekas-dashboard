import { Component, useEffect, type ReactNode } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { translate, useT } from './lib/i18n';
import { useStore } from './store/store';
import { initSync, resolvePlan, useSync } from './store/sync';
import Sidebar, { SpaceSwitcher } from './components/Sidebar';
import { Modal, Toasts, useActive } from './components/ui';
import { Dialogs } from './components/pickers';
import Home from './screens/Home';
import History, { TxForm } from './screens/Transactions';
import TxDetail, { type TxBgState } from './screens/TxDetail';
import DaySheet from './screens/Day';
import Reports, { Flow } from './screens/Reports';
import WalletsTab, { Wealth } from './screens/Money';
import Subscriptions from './screens/Subscriptions';
import SettingsRoutes from './screens/Settings';
import { useSettingsNav, type SettingsNavState } from './components/sheet';
import { appearanceOf, isSettingsPath } from './lib/settingsModel';
import { JoinRoute } from './screens/Household';
import QuickAdd, { openAdd } from './screens/QuickAdd';
import { Icon, type IconName } from './components/icons';
import Assistant, { useOpenAssistant } from './screens/Assistant';
import { askTarget } from './lib/agentModel';

interface NavItem { to: string; label: string; icon: IconName }

// Render-crash fallback (§12 "oops").
class Oops extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    const lang = useStore.getState().settings.language;
    return (
      <div className="screen empty"><h2>{translate(lang, 'oops.title')}</h2><p>{translate(lang, 'oops.body')}</p>
        <button className="primary" onClick={() => this.setState({ failed: false })}>{translate(lang, 'oops.retry')}</button>
        <a className="btn" href="/">{translate(lang, 'notFound.home')}</a></div>
    );
  }
}

function NotFound() {
  const { t } = useT();
  return <div className="screen empty"><h2>{t('notFound.title')}</h2><p>{t('notFound.body')}</p><Link className="btn" to="/">{t('notFound.home')}</Link></div>;
}

function PlanDialog() {
  const { t } = useT();
  const pending = useSync((s) => s.pendingPlan);
  if (!pending) return null;
  return (
    <Modal title={t('settings.account')} onClose={() => {}}>
      <p>{t('plan.ask')}</p>
      <div className="actions"><button className="ghost" onClick={() => void resolvePlan('replace')}>{t('plan.replace')}</button><button className="primary" onClick={() => void resolvePlan('merge')}>{t('plan.merge')}</button></div>
    </Modal>
  );
}

function Nav() {
  const { t } = useT();
  const a = useActive();
  // Short label: five equal tab columns keep the add button centred on narrow phones.
  const walletsLabel = a.mode === 'expense' ? t('tab.sources') : t('tab.wallets');
  const tabs: NavItem[] = [
    { to: '/', label: t('tab.home'), icon: 'home' }, { to: '/history', label: t('tab.history'), icon: 'list' },
    { to: '/reports', label: t('tab.reports'), icon: 'chart' }, { to: '/wallets', label: walletsLabel, icon: 'wallet' },
  ];
  const link = (x: NavItem) => <NavLink key={x.to} to={x.to} end={x.to === '/'}><Icon name={x.icon} />{x.label}</NavLink>;
  return (
    <>
      <Sidebar />
      <nav className="tabbar" aria-label="tabs">
        {tabs.slice(0, 2).map(link)}
        <button className="fab" onClick={() => openAdd()} aria-label={t('nav.add')}><Icon name="plus" /></button>
        {tabs.slice(2).map(link)}
      </nav>
    </>
  );
}

// Phone header: the active space on the left, settings on the right (receipt/voice live in the + sheet). On Overview it sits on the banner.
function TopBar({ onHero }: { onHero: boolean }) {
  const { t } = useT();
  const { push } = useSettingsNav();
  const ask = useOpenAssistant();
  return (
    <div className={`topbar ${onHero ? 'on-hero' : ''}`}>
      <SpaceSwitcher />
      <div className="topbar-actions">
        <button type="button" className="topbar-btn" onClick={() => ask(askTarget())} aria-label={t('agent.title')}><Icon name="chat" /></button>
        <button type="button" className="topbar-btn" onClick={() => push('/settings')} aria-label={t('nav.settings')}><Icon name="gear" /></button>
      </div>
    </div>
  );
}

export default function App() {
  const runRecurring = useStore((s) => s.runRecurring);
  const loc = useLocation();
  useEffect(() => {
    initSync();
    runRecurring(); // RC-1 on start and on foreground
    const onVis = () => { if (document.visibilityState === 'visible') runRecurring(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [runRecurring]);
  // Settings sheets sit on top of the page they were opened from (state.bg); a direct link has nothing underneath.
  const inSettings = isSettingsPath(loc.pathname);
  const bg = inSettings ? (loc.state as SettingsNavState | null)?.bg : (loc.state as TxBgState | null)?.bg;
  // ST-7: Dark mode applies at once; 'system' leaves the OS preference in charge.
  const appearance = useStore((s) => appearanceOf(s.settings));
  useEffect(() => {
    const root = document.documentElement;
    if (appearance === 'system') delete root.dataset.theme; else root.dataset.theme = appearance;
  }, [appearance]);
  return (
    <div className="app">
      <Nav />
      <main>
        {/* Also shown under a settings sheet when the sheet was opened over a page, so the page behind does not jump. */}
        {(!inSettings || bg) && <TopBar onHero={(bg ?? loc).pathname === '/'} />}
        <Oops>
          <Routes location={bg ?? loc}>
            <Route path="/" element={<Home />} />
            <Route path="/history" element={<History />} />
            <Route path="/add" element={<TxForm />} />
            <Route path="/tx/:id" element={<><History /><TxDetail /></>} />
            <Route path="/tx/:id/edit" element={<TxForm />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/day/:date" element={<><Reports /><DaySheet /></>} />
            <Route path="/analytics" element={<Reports />} />
            <Route path="/flow" element={<Flow />} />
            <Route path="/wallets" element={<WalletsTab />} />
            <Route path="/wealth" element={<Wealth />} />
            <Route path="/networth" element={<Wealth />} />
            <Route path="/subscriptions" element={<Subscriptions />} />
            <Route path="/assistant" element={<Home />} />
            <Route path="/settings/*" element={null} />
            <Route path="/join/:code" element={<JoinRoute />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
          {bg && !inSettings && <Routes><Route path="/tx/:id" element={<TxDetail />} /><Route path="/day/:date" element={<DaySheet />} /></Routes>}
          {inSettings && <SettingsRoutes />}
          {loc.pathname === '/assistant' && <Assistant />}
        </Oops>
      </main>
      <QuickAdd />
      <Toasts />
      <PlanDialog />
      <Dialogs />
    </div>
  );
}

// Overview (§7.1). Layout and style follow oyenza.app's desktop Overview as read from computed styles (DESIGN.md §12):
// page header with Receipt / Voice, a night-sky greeting banner with today's total and a note box, then a main column
// (period spend, the picked chart from HomeGlance, budget line, Recent) beside a right rail (Today, Your features, Where it went, Next up).
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useOpenTx } from './TxDetail';
import { addDays, differenceInCalendarDays, format, subMonths } from 'date-fns';
import { id as idLocale } from 'date-fns/locale';
import { budgetPace, categoryTotals, currencySymbol, dayKey, formatMoney, formatShort, inRange, periodContaining, periodMonth, previousRange, totals } from '../lib/core';
import { netWorthBreakdown, nextBill, subscriptionSummary } from '../lib/insights';
import { useT, type TKey } from '../lib/i18n';
import { isOn, useStore, type Transaction } from '../store/store';
import { Empty, Money, Tpl, tint, useActive, useCategoryLook, useWalletName } from '../components/ui';
import { CatMark, Icon, type IconName } from '../components/icons';
import { openAdd, openQuickAdd } from './QuickAdd';
import GlanceChart, { PaceChart, asGlance } from './HomeGlance';
import { useSettingsNav } from '../components/sheet';

function useHour() {
  const [h, setH] = useState(new Date().getHours());
  useEffect(() => {
    const tick = () => setH(new Date().getHours());
    const id = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, []);
  return h;
}

// Original skyline drawing for the banner (no third-party art): gradient sky, stars, moon, lit towers.
const TOWERS: Array<[number, number, number]> = [[640, 70, 120], [720, 46, 160], [776, 60, 104], [846, 38, 188], [896, 72, 132], [978, 54, 176], [1042, 40, 112], [1092, 64, 150], [1166, 50, 124], [1226, 74, 168], [1310, 44, 96]];
const STARS = Array.from({ length: 38 }, (_, i) => [(i * 211) % 1400, 14 + ((i * 97) % 150), i % 5 === 0 ? 1.4 : 0.8] as const);
function NightSky() {
  return (
    <svg className="ov-sky" viewBox="0 0 1400 420" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id="ov-sky-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0b1a3a" /><stop offset=".55" stopColor="#1a3566" /><stop offset="1" stopColor="#35598f" />
        </linearGradient>
        <linearGradient id="ov-haze" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#0b1a3a" stopOpacity=".85" /><stop offset=".45" stopColor="#0b1a3a" stopOpacity=".25" /><stop offset="1" stopColor="#0b1a3a" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="1400" height="420" fill="url(#ov-sky-g)" />
      {STARS.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill="#fff" opacity={0.35 + (i % 3) * 0.2} />)}
      <circle cx="1180" cy="70" r="22" fill="#f3ead2" opacity=".9" /><circle cx="1190" cy="64" r="20" fill="#1a3566" />
      <g fill="#14264a">{TOWERS.map(([x, w, h], i) => <rect key={i} x={x} y={420 - h} width={w} height={h} rx="3" />)}</g>
      <g fill="#f6c96a">
        {TOWERS.flatMap(([x, w, h], i) => Array.from({ length: Math.floor(h / 22) }, (_, r) => Array.from({ length: Math.floor(w / 16) }, (_, c) =>
          (r * 7 + c * 3 + i) % 4 === 0 ? <rect key={`${i}-${r}-${c}`} x={x + 6 + c * 16} y={420 - h + 10 + r * 22} width="6" height="8" rx="1" opacity=".8" /> : null)))}
      </g>
      <path d="M560 420c40-30 70-34 110-22s70 4 110-8 90-8 140 6 110 6 160-6 120-2 170 10 80 6 150-6v48H560z" fill="#0e1c38" />
      <rect width="1400" height="420" fill="url(#ov-haze)" />
    </svg>
  );
}

// Small orange paw for the note box (original drawing; the emoji renders grey on some platforms).
const Paw = () => (
  <svg className="ov-ask-paw" viewBox="0 0 24 24" aria-hidden="true">
    <ellipse cx="12" cy="16" rx="5.2" ry="4.4" /><circle cx="5.6" cy="10.4" r="2.3" /><circle cx="9.4" cy="6.4" r="2.3" /><circle cx="14.6" cy="6.4" r="2.3" /><circle cx="18.4" cy="10.4" r="2.3" />
  </svg>
);

// One transaction row (oyenza list-card row: 44px tinted icon, title over a `·` meta line, right-aligned amount).
function Row({ tx, withTime }: { tx: Transaction; withTime?: boolean }) {
  const look = useCategoryLook(); const walletName = useWalletName(); const openTx = useOpenTx(); const { t } = useT();
  const l: { emoji: string; name: string; color?: string } = tx.type === 'transfer' ? { emoji: '🔁', name: t('tx.transfer') } : tx.type === 'adjustment' ? { emoji: '⚖️', name: t('tx.adjustment') } : look(tx.categoryId);
  const meta = [withTime ? format(new Date(tx.date), 'd MMM, HH:mm') : null, l.name, walletName(tx.walletId)].filter(Boolean).join(' · ');
  const sign = tx.type === 'expense' ? '- ' : tx.type === 'income' ? '+ ' : '';
  const open = () => openTx(tx.id);
  return (
    <div className="ov-row" role="link" tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter') open(); }}>
      <span className="emoji" style={tint(l.color)}>{l.emoji}</span>
      <div className="ov-row-text"><span className="ov-row-title">{tx.title || l.name}</span><span className="ov-row-meta">{meta}</span></div>
      <div className="ov-row-end">
        <span className={`ov-row-amt ${tx.type}`}>{sign}<Money value={tx.amount} /></span>
        {tx.recurringId && <Icon name="repeat" className="ov-recur" />}
      </div>
    </div>
  );
}

interface Tile { key: string; to: string; icon: IconName; accent: string; label: string; value: ReactNode; caption: ReactNode }

export default function Home() {
  const { t, lang } = useT();
  const a = useActive();
  const nav = useNavigate();
  const settingsNav = useSettingsNav();
  const name = useStore((s) => s.settings.profileName);
  const hide = useStore((s) => s.settings.hideAmounts);
  const updateSettings = useStore((s) => s.updateSettings);
  const glance = asGlance(useStore((s) => s.settings.glanceView));
  const look = useCategoryLook();
  const hour = useHour();
  const [note, setNote] = useState('');
  const greet = hour >= 5 && hour < 11 ? t('greet.morning') : hour < 15 && hour >= 11 ? t('greet.afternoon') : hour >= 15 && hour < 22 ? t('greet.evening') : t('greet.night');
  // oyenza: "Good evening, Name." — no extra full stop after a greeting that is already a question ("Still up?").
  const greetLine = /[?!.]$/.test(greet) ? (name ? `${greet.slice(0, -1)}, ${name}${greet.slice(-1)}` : greet) : `${greet}${name ? `, ${name}` : ''}.`;
  const locale = lang === 'id' ? idLocale : undefined;
  const sym = currencySymbol(a.currency);
  const payments = (n: number) => (n === 1 ? t('home.payment1') : t('home.payments', { n }));

  const d = useMemo(() => {
    const now = new Date();
    const today = dayKey(now);
    const period = periodContaining(now, a.settings.budgetStartDay);
    const spend = a.transactions.filter((x) => x.type === 'expense');
    const cur = a.transactions.filter((x) => inRange(x.date, period));
    const prev = previousRange(period);
    const elapsed = now.getTime() - period.start.getTime();
    const prevSoFar = a.transactions.filter((x) => inRange(x.date, { start: prev.start, end: new Date(prev.start.getTime() + elapsed) }));
    const tt = totals(cur); const tp = totals(prevSoFar);
    const budgeted = a.categories.filter((c) => c.kind === 'expense' && c.budget);
    const budget = budgeted.reduce((s, c) => s + (c.budget ?? 0), 0);
    const budgetIds = new Set(budgeted.map((c) => c.id));
    const inBudget = cur.filter((x) => x.type === 'expense' && x.categoryId && budgetIds.has(x.categoryId)).reduce((s, x) => s + x.amount, 0);
    const todays = spend.filter((x) => dayKey(x.date) === today).sort((x, y) => y.date.localeCompare(x.date));
    const nextWeek = addDays(now, 7);
    const upcoming = [
      ...a.recurring.filter((r) => r.active && !r.anchor && new Date(r.nextDate) <= nextWeek).map((r) => ({ key: r.id, date: dayKey(r.nextDate), title: r.title, amount: r.amount })),
      ...a.subscriptions.filter((s) => s.active).map((s) => ({ key: s.id, date: nextBill(s, now) ?? '', title: s.name, amount: s.amount })).filter((x) => x.date && x.date <= dayKey(nextWeek)),
    ].sort((x, y) => x.date.localeCompare(y.date));
    const month = periodMonth(period, a.settings.budgetStartDay);
    return {
      period, tt, tp, month, prevMonth: subMonths(month, 1), spend, budget, todays, upcoming,
      dayN: differenceInCalendarDays(now, period.start) + 1,
      spendCount: cur.filter((x) => x.type === 'expense').length,
      todayTotal: todays.reduce((s, x) => s + x.amount, 0),
      pace: budget ? budgetPace(budget, inBudget, period, now) : null, outside: tt.expense - inBudget,
      cats: categoryTotals(cur).slice(0, 5),
      recent: [...a.transactions].sort((x, y) => y.date.localeCompare(x.date)).slice(0, 8),
      subs: subscriptionSummary(a.subscriptions, now),
      netWorth: isOn(a.space, 'kekayaan') ? netWorthBreakdown({ wallets: a.wallets, txs: a.transactions, accounts: a.accounts, receivables: a.receivables, debts: a.debts }).total : 0,
    };
  }, [a]);

  const diff = d.tt.expense - d.tp.expense;
  const deltaKey: TKey = Math.abs(diff) < 1 ? 'home.sameAs' : diff > 0 ? 'home.moreThan' : 'home.lessThan';
  const heroMoney = formatMoney(d.todayTotal, a.currency, lang, hide);
  const cut = heroMoney.indexOf(' ');
  const topCat = d.cats[0];
  const flowOn = isOn(a.space, 'arus'); const subsOn = isOn(a.space, 'langganan'); const wealthOn = isOn(a.space, 'kekayaan');
  const periodQuery = `from=${dayKey(d.period.start)}&to=${dayKey(addDays(d.period.end, -1))}`;
  const todayQuery = `from=${dayKey(new Date())}&to=${dayKey(new Date())}`;

  const tiles: Tile[] = [
    ...(flowOn ? [{
      key: 'flow', to: '/flow', icon: 'flow' as const, accent: '#14b8a6', label: t('nav.flow'), value: <Money value={d.tt.expense} short />,
      caption: topCat && d.tt.expense > 0 && !hide ? t('home.flowShare', { x: `${sym}${Math.round((topCat[1] / d.tt.expense) * 100)}`, y: `${sym}100`, c: look(topCat[0] || undefined).name }) : t('home.where'),
    }] : []),
    ...(wealthOn ? [{ key: 'wealth', to: '/wealth', icon: 'pie' as const, accent: '#3b82f6', label: t('tab.wealth'), value: <Money value={d.netWorth} short />, caption: t('wealth.netWorth') }] : []),
    ...(subsOn ? [{
      key: 'subs', to: '/subscriptions', icon: 'repeat' as const, accent: '#8b5cf6', label: t('nav.subs'),
      value: hide ? <Money value={d.subs.monthly} /> : t('home.perMo', { x: sym + formatShort(d.subs.monthly, lang) }),
      caption: d.subs.next ? <>{d.subs.next.s.name} {format(new Date(d.subs.next.date!), 'd MMM', { locale })} · <Money value={d.subs.next.s.amount} short /></> : t('home.noSubs'),
    }] : []),
    { key: 'reports', to: '/reports', icon: 'chart', accent: '#ec4899', label: t('tab.reports'), value: payments(d.spendCount), caption: t('home.reportsCap') },
  ];

  const ask = (e: FormEvent) => { e.preventDefault(); const v = note.trim(); if (!v) return; openQuickAdd({ kind: 'note', text: v }); setNote(''); };

  return (
    <div className="screen ov">
      <header className="ov-head">
        <h1 className="page-title">{t('home.title')}</h1>
        <div className="ov-head-actions">
          <button className="soft-btn" onClick={() => openQuickAdd({ kind: 'receipt' })} aria-label={t('home.receipt')}><Icon name="receipt" /><span>{t('home.receipt')}</span></button>
          <button className="soft-btn" onClick={() => openQuickAdd({ kind: 'voice' })} aria-label={t('home.voice')}><Icon name="mic" /><span>{t('home.voice')}</span></button>
        </div>
      </header>

      <section className="ov-hero">
        <NightSky />
        <div className="ov-hero-body">
          <h2 className="ov-greet">{greetLine}</h2>
          <p className="ov-hero-date">
            {t('home.today')} · {format(new Date(), 'EEEE, d MMMM', { locale })}
            <button className="ov-eye" onClick={() => updateSettings({ hideAmounts: !hide })} aria-label={hide ? t('home.show') : t('home.hide')} aria-pressed={hide}>
              <Icon name={hide ? 'eyeOff' : 'eye'} />
            </button>
          </p>
          <p className="ov-hero-amt"><span className="cur">{heroMoney.slice(0, cut)}</span><span className="num">{heroMoney.slice(cut + 1)}</span></p>
          <p className="ov-hero-sub">{payments(d.todays.length)}</p>
          <form className="ov-ask" onSubmit={ask}>
            <span className="ov-ask-mascot"><CatMark /></span>
            <Paw />
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('home.askPh')} aria-label={t('home.askPh')} maxLength={1000} />
            <button type="submit" className="ov-ask-send" aria-label={t('home.askSend')} disabled={!note.trim()}><Icon name="arrowUp" /></button>
          </form>
          <div className="ov-chips">
            <Link className="ov-chip" to="/reports"><Icon name="trend" />{t('home.chip.week')}</Link>
            <Link className="ov-chip" to={flowOn ? '/flow' : '/reports'}><Icon name="pie" />{t('home.chip.where')}</Link>
            {subsOn && <Link className="ov-chip" to="/subscriptions"><Icon name="repeat" />{t('home.chip.subs')}</Link>}
          </div>
        </div>
      </section>

      <div className="ov-grid">
        <div className="ov-main">
          <section className="ov-spend">
            <p className="ov-eyebrow">{t('home.spendingDay', { m: format(d.month, 'MMMM', { locale }), d: d.dayN })}</p>
            <Link className="ov-spend-amt" to="/reports"><Money value={d.tt.expense} /><Icon name="chev" className="ov-chev" /></Link>
            {d.tp.expense > 0 && (
              <p className={`ov-delta ${diff > 0 ? 'more' : diff < 0 ? 'less' : 'same'}`}>
                {Math.abs(diff) >= 1 && <Icon name="arrowUp" className="ov-delta-ico" />}
                <span><Tpl k={deltaKey} vars={{ x: <Money value={Math.abs(diff)} short />, m: format(d.prevMonth, 'MMMM', { locale }) }} /></span>
              </p>
            )}
            {a.mode !== 'expense' && <p className="ov-eyebrow ov-income">{t('home.income')} <Money value={d.tt.income} /></p>}

            <GlanceChart spend={d.spend} period={d.period} dayN={d.dayN} budget={d.budget} perDay={d.pace && !d.pace.over ? d.pace.perDay : undefined}
              curMonth={d.month} prevMonth={d.prevMonth} locale={locale} />

            {d.pace && (
              <div className="ov-budget">
                <div className="bar"><div style={{ width: `${Math.min(100, (d.pace.spent / Math.max(1, d.pace.budget)) * 100)}%`, background: d.pace.over ? 'var(--danger)' : 'var(--text)' }} /></div>
                <p className="ov-budget-line">
                  {d.pace.over ? <Tpl k="home.overBudget" vars={{ x: <Money value={-d.pace.left} short /> }} />
                    : <Tpl k="home.budgetLeft" vars={{ x: <Money value={d.pace.left} short />, y: <Money value={d.pace.perDay} short />, d: d.pace.daysLeft }} />}
                </p>
                {d.outside > 0 && <p className="ov-budget-out"><Tpl k="home.outside" vars={{ x: <Money value={d.outside} short /> }} /></p>}
              </div>
            )}
          </section>

          <section className="ov-section">
            <div className="ov-section-head"><h3>{t('home.recent')}</h3><Link to="/history">{t('home.seeAll')}</Link></div>
            {d.recent.length
              ? <div className="ov-list">{d.recent.map((x) => <Row key={x.id} tx={x} withTime />)}</div>
              : <Empty title={t('home.empty')} action={<button className="btn" onClick={() => openAdd()}>{t('nav.addTx')}</button>} />}
          </section>
        </div>

        <aside className="ov-side">
          <section className="ov-today">
            <p className="ov-today-eyebrow">{t('home.today')} · {format(new Date(), 'EEE d MMM', { locale })}</p>
            {d.todays.length ? (
              <>
                <h4>{payments(d.todays.length)} · <Money value={d.todayTotal} /></h4>
                <p className="ov-today-body">{t('home.todayCheck')}</p>
                <div className="ov-today-rows">{d.todays.slice(0, 4).map((x) => <Row key={x.id} tx={x} />)}</div>
                <button className="ov-cta" onClick={() => nav(`/history?${todayQuery}`)}>{t('home.closeToday')}</button>
              </>
            ) : (
              <>
                <h4>{t('home.todayNone')}</h4>
                <p className="ov-today-body">{t('home.todayNoneBody')}</p>
                <button className="ov-cta" onClick={() => openAdd()}>{t('nav.addTx')}</button>
              </>
            )}
          </section>

          <section className="ov-section">
            <div className="ov-section-head"><h3>{t('home.features')}</h3></div>
            <div className="ov-tiles">
              {tiles.map((x) => (
                <Link key={x.key} className="ov-tile" to={x.to}>
                  <span className="ov-tile-top"><span className="ov-tile-ico" style={tint(x.accent)}><Icon name={x.icon} /></span>{x.label}</span>
                  <strong className="ov-tile-val">{x.value}</strong>
                  <span className="ov-tile-cap">{x.caption}</span>
                </Link>
              ))}
              <button type="button" className="ov-tile ov-tile-add" onClick={() => settingsNav.push('/settings/features')}><span className="ov-tile-plus"><Icon name="plus" /></span>{t('nav.add')}</button>
            </div>
          </section>

          {d.cats.length > 0 && glance !== 'categories' && (
            <section className="ov-section">
              <div className="ov-section-head"><h3>{t('home.where')}</h3></div>
              {d.cats.map(([cid, amt]) => {
                const l = look(cid || undefined); const budget = l.cat?.budget;
                const pct = Math.min(100, (amt / Math.max(1, budget ?? d.cats[0][1])) * 100);
                return (
                  <Link key={cid} className="ov-cat" to={`/history?category=${cid}&${periodQuery}`}>
                    <span className="emoji" style={tint(l.color)}>{l.emoji}</span>
                    <div className="grow">
                      <div className="ov-cat-line"><span>{l.name}</span><Money value={amt} short /></div>
                      <div className="bar"><div style={{ width: `${pct}%`, background: l.color }} /></div>
                      {budget ? <span className="ov-cat-of"><Tpl k="home.ofBudget" vars={{ x: <Money value={budget} short /> }} /></span> : null}
                    </div>
                  </Link>
                );
              })}
            </section>
          )}

          {glance === 'categories' && (
            <section className="ov-section ov-rail-pace">
              <div className="ov-section-head"><h3>{t('glance.pace')}</h3></div>
              <PaceChart spend={d.spend} period={d.period} dayN={d.dayN} budget={d.budget} curMonth={d.month} prevMonth={d.prevMonth} locale={locale} />
            </section>
          )}

          {d.upcoming.length > 0 && (
            <section className="ov-section">
              <div className="ov-section-head"><h3>{t('home.nextUp')}</h3></div>
              <div className="ov-list">
                {d.upcoming.map((u) => (
                  <div key={u.key} className="ov-row static">
                    <span className="date-chip">{format(new Date(u.date), 'd MMM', { locale })}</span>
                    <div className="ov-row-text"><span className="ov-row-title">{u.title}</span></div>
                    <div className="ov-row-end"><span className="ov-row-amt"><Money value={u.amount} /></span></div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

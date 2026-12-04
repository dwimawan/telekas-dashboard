// Reports (§7.3) and Follow the money (§7.5).
// Interaction model follows oyenza's Reports: Monthly / Yearly / Pick dates; the daily-trend calendar peeks a day (tap again or
// "See the day" opens the day sheet, whose rows open the transaction detail); category rows, the flow block and the
// category-by-month rows jump to History filtered to that category and the report's dates; Biggest expenses open the transaction.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useOpenTx } from './TxDetail';
import { useOpenDay } from './Day';
import { addDays, addMonths, differenceInCalendarDays, endOfMonth, format, getISODay, startOfMonth, startOfWeek } from 'date-fns';
import { id as idLocale } from 'date-fns/locale';
import { dayKey, heatLevels, inRange, paceCompare, parseDay, periodContaining, periodForMonth, periodMonth, previousRange, totals, type Range } from '../lib/core';
import { dayPeek, peekCaption, placePeek, rangeLabel } from '../lib/day';
import { biggestExpenses, focusFlow, moneyFlow, topPlaces } from '../lib/insights';
import { useT } from '../lib/i18n';
import { type Transaction } from '../store/store';
import { BigMoney, Bars, Donut, Empty, Money, Segmented, Stepper, Tpl, tint, useActive, useCategoryLook, useWalletName } from '../components/ui';
import { Icon } from '../components/icons';

type PeriodMode = 'month' | 'year' | 'range';

// RP-1..RP-3, plus oyenza's "Pick dates": a custom inclusive day range (no stepper; its label opens the picker again).
export function useReportPeriod(startDay: number) {
  const [mode, setMode] = useState<PeriodMode>('month');
  const [offset, setOffset] = useState(0);
  const [custom, setCustom] = useState<{ first: string; last: string } | null>(null);
  const base = periodMonth(periodContaining(new Date(), startDay), startDay);
  const month = addMonths(base, offset);
  const year = base.getFullYear() + offset;
  const lastMonth = offset === 0 ? base.getMonth() : 11;
  const monthKey = dayKey(month);
  const range: Range = useMemo(() => (mode === 'range' && custom ? { start: parseDay(custom.first), end: addDays(parseDay(custom.last), 1) }
    : mode === 'month' ? periodForMonth(parseDay(monthKey), startDay)
      : { start: periodForMonth(new Date(year, 0, 15), startDay).start, end: periodForMonth(new Date(year, lastMonth, 15), startDay).end }),
  [mode, custom, monthKey, year, lastMonth, startDay]);
  return {
    mode, offset, range, month, year, lastMonth, custom,
    label: mode === 'range' && custom ? rangeLabel(parseDay(custom.first), parseDay(custom.last)) : mode === 'month' ? format(month, "MMM ''yy") : String(year),
    change: (m: 'month' | 'year') => { setMode(m); setOffset(0); },
    pick: (first: string, last: string) => { setCustom(first <= last ? { first, last } : { first: last, last: first }); setMode('range'); },
    prev: () => setOffset((o) => o - 1),
    next: offset < 0 ? () => setOffset((o) => o + 1) : undefined,
  };
}

// Range picker sheet (oyenza RangePickerSheet): month grid, tap the first day then the last; Done once a first day is set.
function RangePicker({ value, onClose, onDone }: { value?: { first: string; last: string } | null; onClose: () => void; onDone: (first: string, last: string) => void }) {
  const { t, lang } = useT();
  const loc = lang === 'id' ? { locale: idLocale } : undefined;
  const [view, setView] = useState(() => startOfMonth(value ? parseDay(value.first) : new Date()));
  const [first, setFirst] = useState<string | undefined>(value?.first);
  const [last, setLast] = useState<string | undefined>(value?.last);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const today = dayKey(new Date());
  const gridStart = startOfWeek(view, { weekStartsOn: 1 });
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const weekdays = days.slice(0, 7).map((d) => format(d, 'EEEEE', loc));
  const tap = (k: string) => {
    if (!first || last) { setFirst(k); setLast(undefined); } else if (k < first) setFirst(k); else setLast(k);
  };
  const hint = !first ? t('reports.pickHint') : !last ? t('reports.pickNext', { d: format(parseDay(first), 'MMM d, yyyy', loc) }) : rangeLabel(parseDay(first), parseDay(last), loc?.locale);
  return (
    <div className="qa-backdrop rp-backdrop" onClick={onClose}>
      <div className="qa-sheet rp-sheet" role="dialog" aria-modal="true" aria-label={t('reports.pickTitle')} onClick={(e) => e.stopPropagation()}>
        <h2 className="rp-title">{t('reports.pickTitle')}</h2>
        <div className="rp-card">
          <div className="rp-month">
            <button type="button" className="rp-nav" aria-label={t('reports.prev')} onClick={() => setView((v) => addMonths(v, -1))}>‹</button>
            <strong>{format(view, 'MMMM yyyy', loc)}</strong>
            <button type="button" className="rp-nav" aria-label={t('reports.next')} onClick={() => setView((v) => addMonths(v, 1))}>›</button>
          </div>
          <div className="rp-grid rp-head">{weekdays.map((w, i) => <span key={i}>{w}</span>)}</div>
          <div className="rp-grid">
            {days.map((d) => {
              const k = dayKey(d); const out = d < view || d > endOfMonth(view);
              const edge = k === first || k === last; const mid = !!first && !!last && k > first && k < last;
              return <button type="button" key={k} className={`rp-day ${out ? 'out' : ''} ${edge ? 'edge' : ''} ${mid ? 'mid' : ''} ${k === today ? 'today' : ''}`}
                aria-pressed={edge || mid} aria-label={format(d, 'EEEE d MMMM yyyy', loc)} onClick={() => tap(k)}>{d.getDate()}</button>;
            })}
          </div>
        </div>
        <button type="button" className="dy-cta" disabled={!first} onClick={() => first && onDone(first, last ?? first)}>{t('mf.done')}</button>
        <p className="rp-hint">{hint}</p>
      </div>
    </div>
  );
}

function PeriodBar({ p, budgets, pickable }: { p: ReturnType<typeof useReportPeriod>; budgets?: boolean; pickable?: boolean }) {
  const { t } = useT();
  const [picking, setPicking] = useState(false);
  const options: Array<{ value: PeriodMode; label: string }> = [{ value: 'month', label: t('reports.monthly') }, { value: 'year', label: t('reports.yearly') }];
  if (pickable) options.push({ value: 'range', label: t('reports.pickDates') });
  return (
    <div className="period-bar">
      {budgets && <Link className="soft-btn" to="/settings"><Icon name="gauge" />{t('reports.budgets')}</Link>}
      <Segmented value={p.mode} onChange={(v) => (v === 'range' ? setPicking(true) : p.change(v))} options={options} />
      {p.mode === 'range'
        ? <button type="button" className="range-btn" onClick={() => setPicking(true)}><span aria-hidden="true">📅</span><strong>{p.label}</strong><span aria-hidden="true" className="range-chev">⌄</span></button>
        : <Stepper label={p.label} onPrev={p.prev} onNext={p.next} />}
      {picking && <RangePicker value={p.custom} onClose={() => setPicking(false)} onDone={(f, l) => { p.pick(f, l); setPicking(false); }} />}
    </div>
  );
}

// Daily trend: Monday-first heat calendar. Past days are tappable: the first tap lifts the day and shows a peek card
// (date, spend, "N payments · most on <category>", See the day); tapping the same day again, or the card, opens the day sheet.
// Escape, a tap elsewhere on the calendar or anywhere outside it dismisses the card. Future days are dashed and inert.
function SpendCalendar({ start, values, levels, txs }: { start: Date; values: number[]; levels: number[]; txs: Transaction[] }) {
  const { t, lang } = useT();
  const look = useCategoryLook();
  const openDay = useOpenDay();
  const loc = lang === 'id' ? { locale: idLocale } : undefined;
  const today = dayKey(new Date());
  const weekdays = Array.from({ length: 7 }, (_, i) => format(new Date(2024, 0, 1 + i), 'EEE', loc)); // 1 Jan 2024 is a Monday
  const lead = getISODay(start) - 1;
  const wrap = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<{ i: number; place: ReturnType<typeof placePeek> } | null>(null);
  const startKey = dayKey(start);
  useEffect(() => setSel(null), [startKey, values.length]);
  useEffect(() => {
    if (!sel) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSel(null); };
    const onDown = (e: PointerEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setSel(null); };
    document.addEventListener('keydown', onKey); document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [sel]);

  const onCell = (i: number, el: HTMLElement) => {
    const key = dayKey(addDays(start, i));
    if (sel?.i === i) { setSel(null); openDay(key); return; }
    const box = wrap.current?.getBoundingClientRect(); const r = el.getBoundingClientRect();
    if (!box) return;
    const cell = { x: r.left - box.left, y: r.top - box.top, width: r.width, height: r.height };
    const firstWeek = Math.floor((lead + i) / 7) === 0;
    setSel({ i, place: placePeek(cell, box.width, { firstWeek, fitsAbove: r.top > 150 }) });
  };

  let peek: ReactNode = null;
  if (sel) {
    const day = addDays(start, sel.i); const key = dayKey(day);
    const pk = dayPeek(txs, key);
    const cat = pk.top?.categoryId ? look(pk.top.categoryId) : undefined;
    const copy = { payments: (n: number) => (n === 1 ? t('reports.peekPayment1') : t('reports.peekPayments', { n })), mostOn: (c: string) => t('reports.peekMostOn', { c }), allOn: (c: string) => t('reports.peekAllOn', { c }) };
    const caption = peekCaption(pk, cat && `${cat.emoji} ${cat.name}`, copy);
    const label = [format(day, 'EEEE d MMMM', loc), pk.spent ? undefined : t('reports.peekNoSpending'), peekCaption(pk, cat?.name, copy, ', ')].filter(Boolean).join(', ');
    const pl = sel.place;
    peek = (
      <button type="button" className={`peek ${pl.side}`} style={{ left: pl.left, width: pl.width, top: pl.edge, ['--caret' as string]: `${pl.caret}px` }}
        aria-label={`${label}. ${t('reports.opensDay')}`} onClick={(e) => { e.stopPropagation(); setSel(null); openDay(key); }}>
        <span className="peek-body">
          <span className="peek-date">{format(day, 'EEE, d MMM', loc)}</span>
          {pk.spent ? <span className="peek-amt"><Money value={pk.spent} /></span> : <span className="peek-none">{t('reports.peekNoSpending')}</span>}
          {caption && <span className="peek-cap">{caption}</span>}
        </span>
        <span className="peek-more"><b>{t('reports.seeDay')}</b><span aria-hidden="true">›</span></span>
      </button>
    );
  }

  return (
    <div className="cal-wrap" ref={wrap} onClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('cal-grid')) setSel(null); }}>
      <div className="cal-head">{weekdays.map((w) => <span key={w}>{w}</span>)}</div>
      <div className="cal-grid">
        {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} className="cal-cell blank" />)}
        {values.map((_, i) => {
          const day = addDays(start, i); const key = dayKey(day);
          const on = sel?.i === i;
          const cls = `cal-cell ${key > today ? 'future' : levels[i] ? `c${levels[i]}` : ''} ${key === today && !on ? 'today' : ''} ${on ? 'on' : ''}`;
          return key > today
            ? <span key={key} className={cls} aria-disabled="true">{day.getDate()}</span>
            : <button type="button" key={key} className={cls} aria-pressed={on} aria-label={format(day, 'EEEE d MMMM', loc)} onClick={(e) => onCell(i, e.currentTarget)}>{day.getDate()}</button>;
        })}
      </div>
      {peek}
      <div className="cal-legend">{t('reports.less')}{[0, 1, 2, 3, 4].map((l) => <i key={l} className={`cal-cell c${l}`} />)}{t('reports.more')}</div>
    </div>
  );
}

// Spending trend (month): cumulative line + area, last-period line, dashed cursor at the latest day with stacked value tips.
function TrendChart({ series, compare, days, first, last, cur, prev }: { series: number[]; compare: number[]; days: number; first: string; last: string; cur: string; prev: string }) {
  const gid = `tf${useId().replace(/:/g, '')}`;
  const H = 200; const BASE = 174; const TOP = 40;
  const n = Math.max(days, compare.length, 2);
  const max = Math.max(1, ...series, ...compare);
  const x = (i: number) => (i / (n - 1)) * 100;
  const y = (v: number) => BASE - (v / max) * (BASE - TOP);
  const pts = (xs: number[]) => xs.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const idx = Math.max(0, series.length - 1);
  const cx = x(idx); const sv = series[idx] ?? 0; const cv = compare[Math.min(idx, compare.length - 1)] ?? 0;
  return (
    <div className="trend">
      <div className="trend-plot">
        <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" role="img" aria-label={`${cur} ${Math.round(sv)} · ${prev} ${Math.round(cv)}`}>
          <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: 'var(--chart)', stopOpacity: 0.22 }} /><stop offset="1" style={{ stopColor: 'var(--chart)', stopOpacity: 0 }} /></linearGradient></defs>
          <line x1={0} x2={100} y1={BASE} y2={BASE} className="t-base" vectorEffect="non-scaling-stroke" />
          {compare.length > 1 && <polyline points={pts(compare)} className="t-compare" vectorEffect="non-scaling-stroke" />}
          {series.length > 1 && <polygon points={`${x(0)},${BASE} ${pts(series)} ${cx},${BASE}`} fill={`url(#${gid})`} />}
          {series.length > 1 && <polyline points={pts(series)} className="t-series" vectorEffect="non-scaling-stroke" />}
          <line x1={cx} x2={cx} y1={12} y2={BASE} className="t-cursor" vectorEffect="non-scaling-stroke" />
        </svg>
        <i className="t-dot cmp" style={{ left: `${cx}%`, top: y(cv) }} />
        <i className="t-dot cur" style={{ left: `${cx}%`, top: y(sv) }} />
        <div className={`t-tips ${cx > 65 ? 'flip' : ''}`} style={{ left: `${cx}%`, top: Math.max(0, y(sv) - 32) }}>
          <span className="t-tip cur"><i />{cur} <b><Money value={sv} short /></b></span>
          <span className="t-tip cmp"><i />{prev} <b><Money value={cv} short /></b></span>
        </div>
      </div>
      <div className="trend-axis"><span>{first}</span><span>{last}</span></div>
    </div>
  );
}

/** History link for a category over the report's dates (oyenza rangeParams: from/to are the first and last day). */
function historyFor(categoryId: string, r: Range) {
  return `/history?category=${encodeURIComponent(categoryId)}&from=${dayKey(r.start)}&to=${dayKey(addDays(r.end, -1))}`;
}

// Custom ranges longer than two months chart spend per bucket (week up to ~6 months, then month) instead of the day calendar.
const CALENDAR_MAX_DAYS = 62;
function rangeBuckets(r: Range): Range[] {
  const days = differenceInCalendarDays(r.end, r.start);
  const out: Range[] = [];
  let s = days <= 186 ? startOfWeek(r.start, { weekStartsOn: 1 }) : startOfMonth(r.start);
  while (s < r.end) {
    const e = days <= 186 ? addDays(s, 7) : addMonths(s, 1);
    out.push({ start: s < r.start ? r.start : s, end: e > r.end ? r.end : e }); s = e;
  }
  return out;
}

export default function Reports() {
  const openTx = useOpenTx();
  const nav = useNavigate();
  const { t } = useT();
  const a = useActive();
  const look = useCategoryLook();
  const walletName = useWalletName();
  const p = useReportPeriod(a.settings.budgetStartDay);
  const [slice, setSlice] = useState<string | undefined>();
  useEffect(() => setSlice(undefined), [p.label, p.mode]);
  const isRange = p.mode === 'range';

  const d = useMemo(() => {
    const txs = a.transactions.filter((x) => inRange(x.date, p.range));
    const exp = txs.filter((x) => x.type === 'expense');
    const tt = totals(txs);
    const prevR = p.mode === 'month' ? previousRange(p.range) : { start: new Date(p.year - 1, 0, 1), end: new Date(p.year, 0, 1) };
    const prevExp = p.mode === 'range' ? [] : a.transactions.filter((x) => x.type === 'expense' && inRange(x.date, prevR));
    const days = Math.max(1, differenceInCalendarDays(p.range.end, p.range.start));
    const dailyOf = (r: Range, list: Transaction[]) => {
      const n = Math.max(1, differenceInCalendarDays(r.end, r.start));
      const sums = new Map<string, number>();
      for (const x of list) { const k = dayKey(x.date); sums.set(k, (sums.get(k) ?? 0) + x.amount); }
      return Array.from({ length: n }, (_, i) => sums.get(dayKey(addDays(r.start, i))) ?? 0);
    };
    // Trend: month = cumulative per day; year = per month; range = per day (calendar) or per bucket (long ranges).
    let series: number[] = []; let compare: number[] = []; let bars: number[]; let barLabels: string[];
    let calendar = false;
    if (p.mode === 'month') {
      const daily = dailyOf(p.range, exp);
      const cum = (xs: number[]) => xs.reduce<number[]>((acc, v) => [...acc, (acc[acc.length - 1] ?? 0) + v], []);
      const todayIdx = Math.min(days, differenceInCalendarDays(new Date(), p.range.start) + 1);
      series = cum(daily).slice(0, p.offset === 0 ? todayIdx : days); compare = cum(dailyOf(prevR, prevExp)); bars = daily; barLabels = daily.map((_, i) => format(addDays(p.range.start, i), 'd MMM'));
      calendar = true;
    } else if (p.mode === 'range') {
      calendar = days <= CALENDAR_MAX_DAYS;
      if (calendar) { bars = dailyOf(p.range, exp); barLabels = bars.map((_, i) => format(addDays(p.range.start, i), 'd MMM')); } else {
        const bk = rangeBuckets(p.range);
        bars = bk.map((r) => exp.filter((x) => inRange(x.date, r)).reduce((s, x) => s + x.amount, 0));
        barLabels = bk.map((r) => format(r.start, days <= 186 ? 'd MMM' : 'MMM'));
      }
    } else {
      const months = Array.from({ length: 12 }, (_, m) => periodForMonth(new Date(p.year, m, 15), a.settings.budgetStartDay));
      bars = months.map((r) => exp.filter((x) => inRange(x.date, r)).reduce((s, x) => s + x.amount, 0));
      compare = months.map((r) => prevExp.filter((x) => inRange(x.date, { start: addMonths(r.start, -12), end: addMonths(r.end, -12) })).reduce((s, x) => s + x.amount, 0));
      series = bars.slice(0, p.lastMonth + 1); barLabels = months.map((r) => format(addDays(r.start, 14), 'MMM'));
    }
    const byCat = new Map<string, number>();
    for (const x of exp) byCat.set(x.categoryId ?? '', (byCat.get(x.categoryId ?? '') ?? 0) + x.amount);
    const cats = [...byCat.entries()].sort((x, y) => y[1] - x[1]);
    // CategoryMonths: last 12 months x top 8 categories, levels per row (month/year views only).
    const months12 = Array.from({ length: 12 }, (_, i) => periodForMonth(addMonths(p.mode === 'month' ? p.month : new Date(p.year, p.lastMonth, 15), i - 11), a.settings.budgetStartDay));
    const allExp = a.transactions.filter((x) => x.type === 'expense');
    const topCats = cats.slice(0, 8).map(([cid]) => cid);
    const matrix = p.mode === 'range' ? [] : topCats.map((cid) => {
      const vals = months12.map((r) => allExp.filter((x) => (x.categoryId ?? '') === cid && inRange(x.date, r)).reduce((s, x) => s + x.amount, 0));
      return { cid, vals, levels: heatLevels(vals) };
    });
    return { txs, exp, tt, prevTotal: prevExp.reduce((s, x) => s + x.amount, 0), series, compare, bars, barLabels, heat: heatLevels(bars), cats, days, months12, matrix, calendar };
  }, [a.transactions, a.settings.budgetStartDay, p.range, p.mode, p.year, p.lastMonth, p.offset, p.month]);

  const cashflow = a.mode === 'cashflow';
  const left = d.tt.income - d.tt.expense;
  // Trend delta: month = same day of last month (pace); year = whole previous year.
  const nowCum = p.mode === 'month' ? d.series[d.series.length - 1] ?? 0 : d.tt.expense;
  const prevCum = p.mode === 'month' ? d.compare[Math.min(d.series.length, d.compare.length) - 1] ?? 0 : d.prevTotal;
  const cmp = paceCompare(nowCum, prevCum);
  const prevName = p.mode === 'month' ? format(addMonths(p.month, -1), 'MMMM') : String(p.year - 1);
  const picked = slice !== undefined ? d.cats.find(([cid]) => cid === slice) : undefined;
  const catsLabel = d.cats.length === 1 ? t('reports.oneCat') : t('reports.nCats', { n: d.cats.length });
  const toHistory = (cid: string) => nav(historyFor(cid, p.range)); // '' = uncategorized (History's own key)

  // Wide desktop: main column (money out, daily trend, spending trend) + right column (where the money went).
  return (
    <div className="screen reports">
      <header className="page-head">
        <h1 className="page-title">{t('tab.reports')}</h1>
        <PeriodBar p={p} budgets pickable />
      </header>
      <div className="reports-grid">
        <div className="reports-main">
          <section className="money-out">
            <p className="muted">{t('reports.moneyOut')}</p>
            <BigMoney value={d.tt.expense} />
            {cashflow && d.tt.income > 0 && <p className="muted"><Tpl k={left >= 0 ? 'reports.ofIncomeLeft' : 'reports.ofIncomeOver'} vars={{ income: <Money value={d.tt.income} short />, left: <Money value={Math.abs(left)} short /> }} /></p>}
          </section>
          {!d.exp.length ? <Empty title={t('reports.empty')} /> : (<>
            {d.calendar && p.mode !== 'year' && (
              <section className="r-section">
                <h2 className="r-title">{t('reports.dailyTrend')}</h2>
                <p className="r-sub"><Tpl k="reports.avgDay" vars={{ x: <Money value={d.tt.expense / d.days} short /> }} /></p>
                <SpendCalendar start={p.range.start} values={d.bars} levels={d.heat} txs={a.transactions} />
              </section>
            )}
            {!isRange && (
              <section className="r-section">
                <h2 className="r-title">{t('reports.trend')}</h2>
                <p className="r-sub">{t(p.mode === 'month' ? 'reports.dailyVsLast' : 'reports.monthlyVsLast')}</p>
                {p.mode === 'month'
                  ? <TrendChart series={d.series} compare={d.compare} days={d.days} first={format(p.range.start, 'd MMM')} last={format(addDays(p.range.end, -1), 'd MMM')} cur={format(p.month, 'MMM')} prev={format(addMonths(p.month, -1), 'MMM')} />
                  : <div className="trend-chart"><Bars values={d.bars} labels={d.barLabels} height={200} /></div>}
                <p className="t-delta-wrap"><span className="t-delta"><span className={`t-arrow ${cmp}`} aria-hidden="true">{cmp === 'same' ? '≈' : cmp === 'more' ? '↑' : '↓'}</span>
                  <span>{cmp === 'same' ? t('reports.sameAs', { p: prevName }) : <Tpl k={cmp === 'more' ? 'reports.moreThan' : 'reports.lessThan'} vars={{ x: <Money value={Math.abs(nowCum - prevCum)} short />, p: prevName }} />}</span></span></p>
              </section>
            )}
            {isRange && !d.calendar && (
              <section className="r-section">
                <h2 className="r-title">{t('reports.trend')}</h2>
                <p className="r-sub"><Tpl k="reports.average" vars={{ x: <Money value={d.tt.expense / Math.max(1, d.bars.length)} short /> }} /></p>
                <div className="trend-chart"><Bars values={d.bars} labels={d.barLabels} height={200} /></div>
              </section>
            )}
          </>)}
        </div>

        {d.exp.length > 0 && (
          <aside className="reports-side">
            <h2 className="r-title">{t('reports.where')}</h2>
            <p className="r-sub">{t('reports.tapSlice')}</p>
            <div className="donut-big">
              <Donut parts={d.cats.map(([cid, v]) => ({ key: cid, value: v, color: look(cid || undefined).color }))} selected={slice} onSelect={(k) => setSlice(k === slice ? undefined : k)} />
              {/* Selected slice: its name, amount and share in the middle; otherwise the total. */}
              <div className="donut-center">{picked
                ? <><small>{look(picked[0] || undefined).name}</small><strong><Money value={picked[1]} short /></strong><small>{Math.round((picked[1] / d.tt.expense) * 100)}%</small></>
                : <><small>{t('reports.moneyOut')}</small><strong><Money value={d.tt.expense} short /></strong><small>{catsLabel}</small></>}</div>
            </div>
            {d.cats.map(([cid, v]) => { const l = look(cid || undefined); return (
              <button key={cid} type="button" className={`cat-card ${slice === cid ? 'on' : ''} ${slice !== undefined && slice !== cid ? 'dim' : ''}`} onClick={() => toHistory(cid)}>
                <span className="emoji" style={tint(l.color)}>{l.emoji}</span>
                <span className="grow"><span className="cat-name">{l.name}</span><span className="muted small">{Math.round((v / d.tt.expense) * 100)}% · <Tpl k="reports.perDay" vars={{ x: <Money value={v / d.days} short /> }} /></span></span>
                <Money value={v} className="cat-amt" />
                <span className="chev" aria-hidden="true">›</span>
              </button>); })}
          </aside>
        )}
      </div>

      {d.exp.length > 0 && (<>
        <section className="r-section">
          <div className="r-head">
            <div><h2 className="r-title">{t('flow.title')}</h2><p className="r-sub">{t('reports.flowSub')}</p></div>
            <Link className="r-link" to="/flow">{t('reports.open')}</Link>
          </div>
          <FlowSankey txs={d.txs} onCategory={(cid) => toHistory(cid)} />
        </section>
        <div className="r-pair">
          <section className="r-section">
            <h2 className="r-title">{t('reports.topPlaces')}</h2>
            <p className="r-sub">{t('reports.placesSub')}</p>
            <div className="list-card">
              {topPlaces(d.exp).map((pl, i) => (
                <div key={pl.key} className="lc-row"><span className="lc-rank">{i + 1}</span><span className="grow lc-name">{pl.label || t('flow.noName')}</span>
                  {pl.count > 1 && <span className="lc-count">{pl.count}×</span>}<Money value={pl.amount} className="lc-amt" /></div>
              ))}
            </div>
          </section>
          <section className="r-section">
            <h2 className="r-title">{t('reports.biggest')}</h2>
            <p className="r-sub">{t('reports.biggestSub')}</p>
            <div className="list-card">
              {biggestExpenses(d.exp).map((x) => { const l = look(x.categoryId); return (
                <button type="button" key={x.id} onClick={() => openTx(x.id)} className="lc-row"><span className="emoji" style={tint(l.color)}>{l.emoji}</span>
                  <span className="grow"><span className="lc-name">{x.title || l.name}</span><span className="lc-sub">{[format(new Date(x.date), 'd MMM, HH:mm'), l.name, walletName(x.walletId)].join(' · ')}</span></span>
                  <Money value={-x.amount} className="lc-amt" /></button>); })}
            </div>
          </section>
        </div>
        {d.matrix.some((row) => row.vals.filter((v) => v > 0).length > 1) && (
          <section className="r-section">
            <h2 className="r-title">{t('reports.catMonths')}</h2>
            <div className="list-card matrix">
              <div className="matrix-row head"><span />{d.months12.map((r, i) => <span key={i}>{format(addDays(r.start, 14), 'MMMMM')}</span>)}</div>
              {d.matrix.map((row) => (
                <button type="button" key={row.cid} className="matrix-row tap" onClick={() => toHistory(row.cid)} aria-label={look(row.cid || undefined).name}>
                  <span title={look(row.cid || undefined).name}>{look(row.cid || undefined).emoji}</span>
                  {row.levels.map((lv, i) => <span key={i} className={`cell lv${lv}`} title={String(Math.round(row.vals[i]))} />)}
                </button>))}
            </div>
          </section>
        )}
      </>)}
    </div>
  );
}

// ---- Follow the money ----
// One sankey for the Reports card and the Follow the money page. Layout measured on oyenza:
// root band = clamp(76px × leaves, 170, 380); each branch is a group as tall as max(bar, stacked leaves, 30px),
// 18px between groups, 6px between leaves (each leaf keeps a 28px label slot); all centred vertically.
interface SkLeaf { key: string; label: string; amount: number; onClick?: () => void }
interface SkBranch { key: string; label: string; amount: number; color: string; leaves: SkLeaf[]; onClick?: () => void }
interface SkGeo { w: number; x: [number, number, number] }
const GEO_PAGE: SkGeo = { w: 1080, x: [180, 404, 852] };
const GEO_CARD: SkGeo = { w: 760, x: [0, 205, 532] };

function SkText({ left, width, top, label, amount, onClick, leaf }: { left: string; width?: string; top: number; label: string; amount: number; onClick?: () => void; leaf?: boolean }) {
  const cls = `sk-label ${leaf ? 'sk-leaf' : ''} ${onClick ? 'tap' : ''}`;
  const inner = <><b>{label}</b><small><Money value={amount} short /></small></>;
  return onClick
    ? <button type="button" className={cls} style={{ left, width, top }} onClick={onClick}>{inner}</button>
    : <div className={cls} style={{ left, width, top }}>{inner}</div>;
}

function Sankey({ geo, root, branches }: { geo: SkGeo; root: { label?: string; amount: number; color?: string }; branches: SkBranch[] }) {
  const NW = 8; const GG = 18; const LG = 6; const MIN = 30; const LMIN = 28; const PAD = 3;
  const [X0, X1, X2] = geo.x;
  const total = branches.reduce((a, b) => a + b.amount, 0) || 1;
  const BAND = Math.min(380, Math.max(170, 76 * branches.reduce((a, b) => a + Math.max(1, b.leaves.length), 0)));
  const k = BAND / total;
  let gy = 0;
  const groups = branches.map((b) => {
    const h = b.amount * k;
    const lh = b.leaves.map((l) => l.amount * k);
    const slots = lh.map((v) => Math.max(v, LMIN));
    const leafSpan = slots.length ? slots.reduce((a, v) => a + v, 0) + LG * (slots.length - 1) : 0;
    const size = Math.max(h, leafSpan, MIN);
    const g = { y: gy, size, h, lh, slots, leafSpan }; gy += size + GG; return g;
  });
  const span = Math.max(0, gy - GG);
  const H = Math.max(span, BAND) + PAD * 2;
  const off = (H - span) / 2; const rootY = (H - BAND) / 2;
  const rib = (x0: number, a0: number, b0: number, x1: number, a1: number, b1: number) => {
    const c = (x0 + x1) / 2; return `M${x0},${a0} C${c},${a0} ${c},${a1} ${x1},${a1} L${x1},${b1} C${c},${b1} ${c},${b0} ${x0},${b0} Z`;
  };
  const pct = (x: number) => `${(x / geo.w) * 100}%`;
  let ra = rootY;
  const parts = groups.map((g, i) => {
    const b = branches[i];
    const cy = off + g.y + (g.size - g.h) / 2;
    const r0 = ra; ra += g.h;
    let ly = off + g.y + (g.size - g.leafSpan) / 2; let src = cy;
    const leaves = b.leaves.map((l, j) => { const h = g.lh[j]; const y = ly + (g.slots[j] - h) / 2; ly += g.slots[j] + LG; const s = src; src += h; return { l, h, y, s }; });
    return { b, g, cy, r0, leaves };
  });
  return (
    <div className="sk-plot" style={{ height: H, maxWidth: geo.w }}>
      <svg viewBox={`0 0 ${geo.w} ${H}`} preserveAspectRatio="none" role="img" aria-label={branches.map((b) => b.label).join(', ')}>
        {parts.map(({ b, g, cy, r0 }) => <path key={`r${b.key}`} d={rib(X0 + NW, r0, r0 + g.h, X1, cy, cy + g.h)} style={{ fill: b.color }} fillOpacity={0.16} className={b.onClick ? 'tap' : undefined} onClick={b.onClick} />)}
        {parts.map(({ b, leaves }) => leaves.map(({ l, h, y, s }) => <path key={`l${b.key}${l.key}`} d={rib(X1 + NW, s, s + h, X2, y, y + h)} style={{ fill: b.color }} fillOpacity={0.22} className={(l.onClick ?? b.onClick) ? 'tap' : undefined} onClick={l.onClick ?? b.onClick} />))}
        <rect x={X0} y={rootY} width={NW} height={BAND} rx={2} className="sk-root" style={root.color ? { fill: root.color } : undefined} />
        {parts.map(({ b, g, cy }) => <rect key={`c${b.key}`} x={X1} y={cy} width={NW} height={Math.max(g.h, 1)} rx={2} style={{ fill: b.color }} className={b.onClick ? 'tap' : undefined} onClick={b.onClick} />)}
        {parts.map(({ b, leaves }) => leaves.map(({ l, h, y }) => <rect key={`n${b.key}${l.key}`} x={X2} y={y} width={NW} height={Math.max(h, 1)} rx={1.5} style={{ fill: b.color }} className={(l.onClick ?? b.onClick) ? 'tap' : undefined} onClick={l.onClick ?? b.onClick} />))}
      </svg>
      {root.label && X0 > 0 && <div className="sk-label sk-rootlabel" style={{ right: pct(geo.w - X0 + 10), top: H / 2 }}><b style={root.color ? { color: root.color } : undefined}>{root.label}</b><small><Money value={root.amount} short /></small></div>}
      {parts.map(({ b, g, cy }) => <SkText key={`t${b.key}`} left={pct(X1 + NW + 6)} width={pct(X2 - X1 - NW - 18)} top={cy + Math.max(g.h, 1) / 2} label={b.label} amount={b.amount} onClick={b.onClick} />)}
      {parts.map(({ b, leaves }) => leaves.map(({ l, h, y }) => <SkText key={`u${b.key}${l.key}`} left={pct(X2 + NW + 7)} top={y + Math.max(h, 1) / 2} label={l.label} amount={l.amount} onClick={l.onClick ?? b.onClick} leaf />))}
    </div>
  );
}

// Money flow tree → sankey branches (categories → places); "left over" is a leaf-less green branch in cashflow mode.
function useOverview(txs: Transaction[], limits?: { maxBranches: number; maxLeaves: number }) {
  const { t } = useT();
  const a = useActive();
  const look = useCategoryLook();
  const includeIncome = a.mode === 'cashflow';
  const tree = useMemo(() => moneyFlow(txs, { includeIncome, ...limits }), [txs, includeIncome, limits]);
  const rootIn = tree.root === 'in';
  const total = rootIn ? tree.income : tree.spent;
  const branches = useMemo(() => {
    const out = tree.branches.map((b) => {
      const l = look(b.categoryId === '' ? undefined : b.categoryId);
      return { key: b.key, categoryId: b.categoryId, label: b.label || l.name, amount: b.amount, color: l.color,
        leaves: b.leaves.map((lf) => ({ key: lf.key, label: lf.rest ? t('flow.rest', { n: lf.rest }) : lf.label || t('flow.noName'), amount: lf.amount })) };
    });
    if (rootIn && tree.leftOver > 0) out.unshift({ key: '_saved', categoryId: '_saved', label: t('flow.saved'), amount: tree.leftOver, color: 'var(--good)', leaves: [] });
    return out;
  }, [tree, rootIn, look, t]);
  return { tree, rootIn, total, branches };
}

const CARD_LIMITS = { maxBranches: 5, maxLeaves: 2 };
// Reports card: tapping a category (bar, ribbon or label) opens History for it; "Left over" and "Other" stay inert.
function FlowSankey({ txs, onCategory }: { txs: Transaction[]; onCategory?: (categoryId: string) => void }) {
  const { t } = useT();
  const { rootIn, total, branches: raw } = useOverview(txs, CARD_LIMITS);
  const branches: SkBranch[] = raw.map((b) => ({ ...b, onClick: onCategory && b.categoryId !== '_saved' && b.categoryId !== 'other' ? () => onCategory(b.categoryId) : undefined }));
  if (total <= 0) return <Empty title={t('flow.emptyTitle')} />;
  return (
    <div className="sankey">
      <div className="sk-head"><span>{rootIn ? t('flow.moneyIn') : t('flow.moneyOut')}</span><strong><Money value={total} short /></strong></div>
      <Sankey geo={GEO_CARD} root={{ amount: total }} branches={branches} />
    </div>
  );
}

export function Flow() {
  const openTx = useOpenTx();
  const { t } = useT();
  const a = useActive();
  const look = useCategoryLook();
  const p = useReportPeriod(a.settings.budgetStartDay);
  const txs = useMemo(() => a.transactions.filter((x) => inRange(x.date, p.range)), [a.transactions, p.range]);
  const { tree, rootIn, total, branches } = useOverview(txs);
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => setFocus(null), [p.label, p.mode]);
  const tt = totals(txs);
  const sourceLabel = (k: string) => (k === '_otherIncome' ? t('flow.otherIn') : k === '_savings' ? t('flow.fromSavings') : look(k === '_uncat' ? undefined : k).name);

  let body: ReactNode;
  if (total <= 0) {
    body = <Empty title={t('flow.emptyTitle')} body={t('flow.emptyBody')} action={<Link className="btn" to="/add">{t('flow.emptyAction')}</Link>} />;
  } else if (focus !== null) {
    // Focus: category → places → single payments (tap opens the transaction).
    const catTx = txs.filter((x) => x.type === 'expense' && (focus === 'other' ? !tree.branches.some((b) => b.categoryId === (x.categoryId ?? '') && b.categoryId !== 'other') : (x.categoryId ?? '') === focus));
    const f = focusFlow(catTx); const l = look(focus === '' ? undefined : focus);
    const fb: SkBranch[] = f.branches.map((b) => ({
      key: b.key, amount: b.amount, color: l.color,
      label: b.label || (b.key === '_restPlaces' ? t('flow.rest', { n: f.restPlaces }) : t('flow.noName')),
      leaves: b.leaves.map((lf) => ({ key: lf.key, amount: lf.amount, label: lf.rest ? t('flow.restPayments', { n: lf.rest }) : lf.label, onClick: lf.txId ? () => openTx(lf.txId!) : undefined })),
    }));
    body = (<>
      <div className="sk-focus-bar">
        <button type="button" className="soft-chip" onClick={() => setFocus(null)}>‹ {t('flow.all')}</button>
        <span className="muted">{l.emoji} {l.name} · {catTx.length === 1 ? t('flow.onePayment') : t('flow.nPayments', { n: catTx.length })}</span>
      </div>
      <Sankey geo={GEO_PAGE} root={{ label: l.name, amount: f.total, color: l.color }} branches={fb} />
      <p className="sk-hint">{t('flow.hintPayment')}</p>
    </>);
  } else {
    const ob: SkBranch[] = branches.map((b) => ({ ...b, onClick: b.categoryId === '_saved' ? undefined : () => setFocus(b.categoryId) }));
    body = (<>
      {tree.sources.length > 0 && <div className="flow-sources">{tree.sources.map((s) => <span key={s.key} className="leaf in">{sourceLabel(s.key)} · <Money value={s.amount} short /></span>)}</div>}
      <Sankey geo={GEO_PAGE} root={{ label: rootIn ? t('flow.moneyIn') : t('flow.moneyOut'), amount: total }} branches={ob} />
      <p className="sk-hint">{t('flow.hintTap')}</p>
    </>);
  }

  return (
    <div className="screen reports flow-page">
      <header className="page-head">
        <div><h1 className="page-title">{t('flow.title')}</h1><p className="page-sub">{t('flow.sub')}</p></div>
        <PeriodBar p={p} />
      </header>
      <div className="sk-stats">
        {a.mode === 'cashflow' && <div className="sk-head big"><span>{t('flow.in')}</span><strong><Money value={tt.income} short /></strong></div>}
        <div className="sk-head big"><span>{t('flow.out')}</span><strong><Money value={tt.expense} short /></strong></div>
      </div>
      {body}
    </div>
  );
}

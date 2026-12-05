// Overview chart (§7.1 GlanceChart): one user-picked view, kept in settings.glanceView.
// Views and their look follow oyenza.app's "Home chart" sheet (DESIGN.md §12.1); taps follow §12.2:
// bars toggle a selected day, Two weeks / Calendar select then open the day sheet on a second tap,
// Biggest days rows open the day sheet, the line charts pin (tap) or scrub (drag) a day / hour.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { addDays, differenceInCalendarDays, format, getISODay, startOfDay, type Locale } from 'date-fns';
import { categoryTotals, dayKey, heatLevels, inRange, previousRange, type Range } from '../lib/core';
import { useT, type TKey } from '../lib/i18n';
import { useStore, type Transaction } from '../store/store';
import { Money, Tpl, tint, useCategoryLook } from '../components/ui';
import { Icon } from '../components/icons';
import { useOpenDay } from './Day';

export const GLANCE_VIEWS = ['categories', 'bars', 'grid', 'top', 'calendar', 'yesterday', 'pace', 'none'] as const;
export type GlanceView = (typeof GLANCE_VIEWS)[number];
const LABEL: Record<GlanceView, TKey> = {
  categories: 'glance.categories', bars: 'glance.bars', grid: 'glance.grid', top: 'glance.top',
  calendar: 'glance.calendar', yesterday: 'glance.yesterday', pace: 'glance.pace', none: 'glance.none',
};
export const asGlance = (v: string | undefined): GlanceView => ((GLANCE_VIEWS as readonly string[]).includes(v ?? '') ? (v as GlanceView) : 'categories');

const HOUR = 3_600_000;
const sum = (xs: Transaction[]) => xs.reduce((s, x) => s + x.amount, 0);

interface Props {
  spend: Transaction[]; // every expense of the active space
  period: Range; dayN: number; budget: number; perDay?: number;
  curMonth: Date; prevMonth: Date; locale?: Locale;
}

export default function GlanceChart(p: Props) {
  const { t } = useT();
  const view = asGlance(useStore((s) => s.settings.glanceView));
  const updateSettings = useStore((s) => s.updateSettings);
  const [picking, setPicking] = useState(false);
  const look = useCategoryLook();
  const openDay = useOpenDay();
  // Selected day (bars / two weeks / calendar); null = nothing picked, today stays highlighted. Switching views clears it.
  const [sel, setSel] = useState<string | null>(null);
  const [selView, setSelView] = useState(view);
  if (selView !== view) { setSelView(view); setSel(null); }
  // First tap selects, a second tap on the selected day opens its sheet.
  const pickOrOpen = (key: string) => (sel === key ? openDay(key) : setSel(key));

  const byDay = useDayTotals(p.spend);
  const val = (key: string) => byDay.get(key) ?? 0;
  const selHead = (day: Date) => <>{format(day, 'EEE, d MMM', { locale: p.locale })} · <Money value={val(dayKey(day))} short /></>;
  const dayName = (day: Date) => format(day, 'EEEE d MMMM', { locale: p.locale });
  const now = new Date();
  const today = dayKey(now);
  const lastDays = (n: number) => Array.from({ length: n }, (_, i) => { const day = addDays(startOfDay(now), i - n + 1); const key = dayKey(day); return { day, key, value: val(key), today: key === today }; });

  let head: ReactNode = null;
  let body: ReactNode = null;

  if (view === 'categories') {
    const cats = categoryTotals(p.spend.filter((x) => inRange(x.date, p.period))).slice(0, 5);
    head = t('home.where');
    body = cats.length ? cats.map(([cid, amt]) => {
      const l = look(cid || undefined); const budget = l.cat?.budget;
      return (
        <Link key={cid} className="ov-cat" to={`/history?category=${cid}&from=${dayKey(p.period.start)}&to=${dayKey(addDays(p.period.end, -1))}`}>
          <span className="emoji" style={tint(l.color)}>{l.emoji}</span>
          <div className="grow">
            <div className="ov-cat-line"><span>{l.name}</span><Money value={amt} short /></div>
            <div className="bar"><div style={{ width: `${Math.min(100, (amt / Math.max(1, budget ?? cats[0][1])) * 100)}%`, background: l.color }} /></div>
            {budget ? <span className="ov-cat-of"><Tpl k="home.ofBudget" vars={{ x: <Money value={budget} short /> }} /></span> : null}
          </div>
        </Link>
      );
    }) : <p className="ov-glance-empty">{t('glance.noSpend')}</p>;
  } else if (view === 'bars') {
    const days = lastDays(14); const max = Math.max(1, ...days.map((x) => x.value));
    const picked = days.find((x) => x.key === sel);
    head = picked ? selHead(picked.day) : <Tpl k="home.avgDay" vars={{ x: <Money value={days.reduce((s, x) => s + x.value, 0) / 14} short /> }} />;
    body = (
      <div className="ov-bars">
        <div className={`ov-bars-plot ${picked ? 'has-sel' : ''}`}>
          {days.map((x) => (
            <button key={x.key} type="button" aria-pressed={x.key === sel} aria-label={dayName(x.day)} onClick={() => setSel(sel === x.key ? null : x.key)}>
              <span className={`${x.value <= 0 ? 'nil' : x.today ? 'now' : 'past'} ${x.key === sel ? 'sel' : ''}`} style={x.value > 0 ? { height: `${Math.max(5, (x.value / max) * 100)}%` } : undefined} />
            </button>
          ))}
        </div>
        <div className="ov-bars-x">{days.map((x) => <span key={x.key} className={`${x.today ? 'now' : ''} ${x.key === sel ? 'sel' : ''}`}>{format(x.day, 'd')}</span>)}</div>
      </div>
    );
  } else if (view === 'grid') {
    const days = lastDays(14); const levels = heatLevels(days.map((x) => x.value));
    const top = days.reduce((b, x) => (x.value > b.value ? x : b), days[0]);
    const picked = days.find((x) => x.key === sel);
    head = picked ? selHead(picked.day) : top.value > 0
      ? <Tpl k="glance.biggest" vars={{ d: format(top.day, 'EEE, d MMM', { locale: p.locale }), x: <Money value={top.value} short /> }} />
      : t('glance.noSpend14');
    body = (
      <div className="ov-grid14">
        {days.map((x, i) => (
          <button key={x.key} type="button" className={`ov-heat l${levels[i]} ${x.today ? 'now' : ''} ${x.key === sel ? 'sel' : ''}`} aria-pressed={x.key === sel}
            aria-label={dayName(x.day)} onClick={() => pickOrOpen(x.key)}>{format(x.day, 'd')}</button>
        ))}
      </div>
    );
  } else if (view === 'top') {
    const days = lastDays(30);
    const top = days.filter((x) => x.value > 0).sort((a, b) => b.value - a.value).slice(0, 3);
    head = t('glance.topHead');
    body = (
      <>
        {top.length ? top.map((x, i) => {
          const first = categoryTotals(p.spend.filter((tx) => dayKey(tx.date) === x.key))[0];
          const l = first ? look(first[0] || undefined) : null;
          return (
            <button key={x.key} type="button" className="ov-top" onClick={() => openDay(x.key)}>
              <div className="ov-top-line"><span>{format(x.day, 'EEE d MMM', { locale: p.locale })}{l && <> · {l.emoji} {l.name}</>}</span><Money value={x.value} short /></div>
              <div className="ov-top-bar"><div style={{ width: `${(x.value / top[0].value) * 100}%`, opacity: i === 0 ? 1 : 0.5 }} /></div>
            </button>
          );
        }) : <p className="ov-glance-empty">{t('glance.noSpend30')}</p>}
        {p.perDay !== undefined && p.perDay > 0 && (
          <p className="ov-top-foot"><Tpl k="glance.within" vars={{ n: days.filter((x) => x.value <= p.perDay!).length, x: <Money value={p.perDay} short /> }} /></p>
        )}
      </>
    );
  } else if (view === 'calendar') {
    const n = differenceInCalendarDays(p.period.end, p.period.start);
    const days = Array.from({ length: n }, (_, i) => { const day = addDays(p.period.start, i); return { day, key: dayKey(day) }; });
    const levels = heatLevels(days.map((x) => val(x.key)));
    const weekdays = Array.from({ length: 7 }, (_, i) => format(new Date(2024, 0, 1 + i), 'EEE', { locale: p.locale })); // 1 Jan 2024 is a Monday
    const picked = days.find((x) => x.key === sel);
    head = picked ? selHead(picked.day) : <Tpl k="home.avgDay" vars={{ x: <Money value={sum(p.spend.filter((x) => inRange(x.date, p.period))) / Math.max(1, p.dayN)} short /> }} />;
    body = (
      <div className="ov-cal">
        <div className="cal-head">{weekdays.map((w) => <span key={w}>{w}</span>)}</div>
        <div className="cal-grid">
          {Array.from({ length: getISODay(p.period.start) - 1 }, (_, i) => <span key={`b${i}`} className="cal-cell blank" />)}
          {days.map((x, i) => {
            const future = x.key > today;
            const cls = `cal-cell ${future ? 'future' : levels[i] ? `c${levels[i]}` : ''} ${x.key === today ? 'today' : ''} ${x.key === sel ? 'sel' : ''}`;
            return (
              <button key={x.key} type="button" className={cls} disabled={future} aria-pressed={future ? undefined : x.key === sel}
                aria-label={dayName(x.day)} onClick={() => pickOrOpen(x.key)}>{x.day.getDate()}</button>
            );
          })}
        </div>
      </div>
    );
  } else if (view === 'yesterday') {
    const t0 = startOfDay(now).getTime(); const y0 = t0 - 24 * HOUR;
    const hNow = (now.getTime() - t0) / HOUR;
    const within = (start: number) => p.spend.filter((x) => { const ms = new Date(x.date).getTime(); return ms >= start && ms < start + 24 * HOUR; });
    const todayTx = within(t0); const yTx = within(y0);
    const upTo = (xs: Transaction[], start: number, h: number) => sum(xs.filter((x) => new Date(x.date).getTime() < start + h * HOUR));
    const cur: Pt[] = [...Array.from({ length: Math.floor(hNow) + 1 }, (_, h) => [h, upTo(todayTx, t0, h)] as Pt), [hNow, sum(todayTx)]];
    const cmp: Pt[] = Array.from({ length: 25 }, (_, h) => [h, upTo(yTx, y0, h)] as Pt);
    const yNow = upTo(yTx, y0, hNow); const diff = sum(todayTx) - yNow;
    head = !sum(yTx) ? t('glance.noYesterday')
      : Math.abs(diff) < 1 ? t('glance.sameYesterday')
      : <Tpl k={diff > 0 ? 'glance.moreYesterday' : 'glance.lessYesterday'} vars={{ x: <Money value={Math.abs(diff)} short /> }} />;
    const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;
    body = <LineChart cur={cur} cmp={cmp} xMax={24} cursor={hNow} first="00:00" last="24:00" curLabel={t('home.today')} prevLabel={t('glance.yesterdayTip')} prevAt={yNow}
      curAt={hh} cmpAt={hh} />;
  } else if (view === 'pace') {
    body = <PaceChart {...p} byDay={byDay} />;
  }

  return (
    <div className={`ov-glance v-${view}`}>
      <div className="ov-chart-head">
        <span className="ov-eyebrow">{head}</span>
        <button type="button" className="ov-pill ov-pick" onClick={() => setPicking(true)} aria-haspopup="dialog">
          {view === 'none' ? t('glance.show') : t(LABEL[view])}<Icon name="chev" className="ov-pick-chev" />
        </button>
      </div>
      {body && <div className="ov-glance-body">{body}</div>}
      {picking && <GlancePicker value={view} onPick={(v) => updateSettings({ glanceView: v })} onClose={() => setPicking(false)} />}
    </div>
  );
}

// "Home chart" option sheet: same card and radio rows as the quick-add pickers.
function GlancePicker({ value, onPick, onClose }: { value: GlanceView; onPick: (v: GlanceView) => void; onClose: () => void }) {
  const { t } = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="qa-pick-backdrop" onClick={onClose}>
      <div className="qa-pick" role="dialog" aria-label={t('glance.title')} onClick={(e) => e.stopPropagation()}>
        <h3 className="dp-title">{t('glance.title')}</h3>
        <div className="qa-pick-list" role="radiogroup" aria-label={t('glance.title')}>
          {GLANCE_VIEWS.map((v) => (
            <button key={v} type="button" role="radio" aria-checked={v === value} className="qa-pick-row" autoFocus={v === value} onClick={() => { onPick(v); onClose(); }}>
              <span className="qa-radio" aria-hidden="true" /><span>{t(LABEL[v])}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export type Pt = [number, number];

/** Expense totals per day key. */
function useDayTotals(spend: Transaction[]) {
  return useMemo(() => {
    const m = new Map<string, number>();
    for (const x of spend) { const k = dayKey(x.date); m.set(k, (m.get(k) ?? 0) + x.amount); }
    return m;
  }, [spend]);
}

type PaceProps = Pick<Props, 'spend' | 'period' | 'dayN' | 'budget' | 'curMonth' | 'prevMonth' | 'locale'> & { byDay?: Map<string, number> };

/** "vs last month": this period's running total against the previous one; also shown in the Overview rail when the main chart is Categories. */
export function PaceChart(p: PaceProps) {
  const own = useDayTotals(p.spend);
  const byDay = p.byDay ?? own;
  const val = (key: string) => byDay.get(key) ?? 0;
  const n = differenceInCalendarDays(p.period.end, p.period.start);
  const prev = previousRange(p.period);
  const cum = (start: Date, count: number) => { let acc = 0; return Array.from({ length: count }, (_, i) => { acc += val(dayKey(addDays(start, i))); return [i, acc] as Pt; }); };
  const cur = cum(p.period.start, Math.min(p.dayN, n));
  const cmp = cum(prev.start, differenceInCalendarDays(prev.end, prev.start));
  const dm = (d: Date) => format(d, 'd MMM', { locale: p.locale });
  return (
    <LineChart cur={cur} cmp={cmp} xMax={n - 1} cursor={cur.length - 1} budget={p.budget || undefined}
      first={dm(p.period.start)} last={dm(addDays(p.period.end, -1))}
      curLabel={format(p.curMonth, 'MMM', { locale: p.locale })} prevLabel={format(p.prevMonth, 'MMM', { locale: p.locale })}
      prevAt={cmp[Math.min(cur.length - 1, cmp.length - 1)]?.[1] ?? 0}
      curAt={(i) => dm(addDays(p.period.start, i))} cmpAt={(i) => dm(addDays(prev.start, i))} />
  );
}

const DRAG_PX = 6; // pointer travel that turns a press into a scrub

// Cumulative line: current series (line + soft area) against a grey comparison, optional dashed budget, cursor with stacked tips.
// Press snaps the cursor to the nearest whole step (day / hour); a tap pins it (tap it again to unpin); a drag scrubs and snaps back on release.
// Past the current series only the comparison tip shows, on a hollow dot. Arrow keys move the pin, Escape clears it.
export function LineChart({ cur, cmp, xMax, cursor, budget, first, last, curLabel, prevLabel, prevAt, curAt, cmpAt }:
  { cur: Pt[]; cmp: Pt[]; xMax: number; cursor: number; budget?: number; first: string; last: string; curLabel: string; prevLabel: string; prevAt: number;
    curAt: (i: number) => string; cmpAt: (i: number) => string }) {
  const gid = `ov${useId().replace(/:/g, '')}`;
  const [pin, setPin] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const press = useRef<{ x: number; moved: boolean } | null>(null);
  const H = 200; const BASE = 176; const TOP = 30;
  const max = Math.max(1, ...cur.map((q) => q[1]), ...cmp.map((q) => q[1]), budget ?? 0);
  const x = (v: number) => (Math.max(0, Math.min(xMax, v)) / Math.max(1, xMax)) * 100;
  const y = (v: number) => BASE - (v / max) * (BASE - TOP);
  const pts = (q: Pt[]) => q.map(([a, b]) => `${x(a)},${y(b)}`).join(' ');
  const lastCur = Math.floor(cursor);

  const active = drag ?? pin;
  const curV = active === null ? (cur[cur.length - 1]?.[1] ?? 0) : active <= lastCur ? (cur.find((q) => q[0] === active)?.[1] ?? null) : null;
  const cmpV = active === null ? prevAt : (cmp[Math.min(active, cmp.length - 1)]?.[1] ?? 0);
  const cx = x(active ?? cursor);
  const curName = active === null ? curLabel : curAt(active);
  const cmpName = active === null ? prevLabel : cmpAt(active);

  const stepAt = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))) * xMax);
  };
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already gone: scrub without capture */ }
    press.current = { x: e.clientX, moved: false };
    setDrag(stepAt(e));
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const pr = press.current; if (!pr) return; // hover does nothing
    if (Math.abs(e.clientX - pr.x) > DRAG_PX) pr.moved = true;
    setDrag(stepAt(e));
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const pr = press.current; if (!pr) return;
    press.current = null;
    const at = stepAt(e);
    setDrag(null);
    if (pr.moved) setPin(null); // scrub released: back to now
    else setPin((v) => (v === at ? null : at));
  };
  const onCancel = () => { press.current = null; setDrag(null); };
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && pin !== null) { e.stopPropagation(); setPin(null); return; }
    const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!d) return;
    e.preventDefault();
    setPin((v) => Math.max(0, Math.min(xMax, (v ?? lastCur) + d)));
  };

  return (
    <div className="trend">
      <div className="trend-plot ov-scrub" tabIndex={0} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel} onKeyDown={onKey}
        role="img" aria-label={`${curName} ${curV === null ? '–' : Math.round(curV)} · ${cmpName} ${Math.round(cmpV)}`}>
        <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: 'var(--chart)', stopOpacity: 0.22 }} /><stop offset="1" style={{ stopColor: 'var(--chart)', stopOpacity: 0 }} /></linearGradient></defs>
          <line x1={0} x2={100} y1={BASE} y2={BASE} className="t-base" vectorEffect="non-scaling-stroke" />
          {budget ? <line x1={0} x2={100} y1={y(budget)} y2={y(budget)} className="ov-budget-dash" vectorEffect="non-scaling-stroke" /> : null}
          {cmp.length > 1 && <polyline points={pts(cmp)} className="t-compare" vectorEffect="non-scaling-stroke" />}
          {cur.length > 1 && <polygon points={`${x(cur[0][0])},${BASE} ${pts(cur)} ${x(cursor)},${BASE}`} fill={`url(#${gid})`} />}
          {cur.length > 1 && <polyline points={pts(cur)} className="t-series" vectorEffect="non-scaling-stroke" />}
          <line x1={cx} x2={cx} y1={12} y2={BASE} className="t-cursor" vectorEffect="non-scaling-stroke" />
        </svg>
        {budget ? <span className="ov-budget-tag" style={{ top: y(budget) - 17 }}><Tpl k="glance.budget" vars={{ x: <Money value={budget} short /> }} /></span> : null}
        <i className={`t-dot cmp ${curV === null ? 'alone' : ''}`} style={{ left: `${cx}%`, top: y(cmpV) }} />
        {curV !== null && <i className="t-dot cur" style={{ left: `${cx}%`, top: y(curV) }} />}
        <div className={`t-tips ${cx > 65 ? 'flip' : ''}`} style={{ left: `${cx}%`, top: Math.max(0, y(curV ?? cmpV) - 32) }}>
          {curV !== null && <span className="t-tip cur"><i />{curName} <b><Money value={curV} short /></b></span>}
          <span className="t-tip cmp"><i />{cmpName} <b><Money value={cmpV} short /></b></span>
        </div>
      </div>
      <div className="trend-axis"><span>{first}</span><span>{last}</span></div>
    </div>
  );
}

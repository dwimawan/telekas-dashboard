// Day sheet (oyenza /day/:date): review a day's transactions, tick the categories that are right, add cash payments, close the day.
// Opened from the Reports daily-trend peek card ("See the day") over Reports; tapping a row opens the transaction detail over the same page,
// and closing that returns here. Prev/next steps replace the URL so closing still goes back to the page underneath.
// Local port: the streak counter, Oyen Coins and reminders are server features of oyenza and are left out; the close is stored per space.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { format, parseISO } from 'date-fns';
import { id as idLocale } from 'date-fns/locale';
import { dayKey } from '../lib/core';
import { addDaysKey, closable, closeState, dayItems } from '../lib/day';
import { useT } from '../lib/i18n';
import { useStore, type Transaction } from '../store/store';
import { Money, tint, toast, useActive, useCategoryLook, useWalletName } from '../components/ui';
import { Choppy } from '../components/choppy';
import { openQuickAdd } from './QuickAdd';
import { useOpenTx, type TxBgState } from './TxDetail';

const STAGGER = 110; // ms between rows leaving when "All correct" ticks several at once
const LEAVE = 520; // ms a ticked row stays in the review list (tick pop + fade) before it moves to "Checked"
const CASH: Array<{ k: 'day.cash1' | 'day.cash2' | 'day.cash3'; amount: number }> = [{ k: 'day.cash1', amount: 5000 }, { k: 'day.cash2', amount: 25000 }, { k: 'day.cash3', amount: 50000 }];

/** Open a day's sheet over the current page (URL /day/:date; closing returns to the page). */
export function useOpenDay() {
  const nav = useNavigate();
  const loc = useLocation();
  return (day: string) => nav(`/day/${day}`, { state: { bg: (loc.state as TxBgState | null)?.bg ?? loc } satisfies TxBgState });
}

function ProgressRing({ done, of }: { done: number; of: number }) {
  const C = 2 * Math.PI * 8;
  return (
    <svg className="dy-ring" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="8" fill="none" strokeWidth="2.6" className="dy-ring-track" />
      {done > 0 && <circle cx="10" cy="10" r="8" fill="none" strokeWidth="2.6" strokeLinecap="round" className="dy-ring-fill"
        strokeDasharray={`${C} ${C}`} strokeDashoffset={C * (1 - Math.min(1, done / Math.max(1, of)))} transform="rotate(-90 10 10)" />}
    </svg>
  );
}

function Tick({ checked, disabled, label, onPress }: { checked: boolean; disabled?: boolean; label: string; onPress: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} disabled={disabled} className={`dy-tick ${checked ? 'on' : ''}`}
      onClick={(e) => { e.stopPropagation(); onPress(); }}>
      <i className="dy-tick-ring" />
      <i className="dy-tick-fill"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg></i>
    </button>
  );
}

export default function DaySheet() {
  const { date = '' } = useParams();
  const { t, lang } = useT();
  const nav = useNavigate();
  const route = useLocation();
  const bg = (route.state as TxBgState | null)?.bg;
  const a = useActive();
  const look = useCategoryLook();
  const walletName = useWalletName();
  const openTx = useOpenTx();
  const upd = useStore((s) => s.updateTransaction);
  const updateSpace = useStore((s) => s.updateSpace);
  const [leaving, setLeaving] = useState<Map<string, number>>(() => new Map());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ state: 'closed' | 'filled'; day: string } | null>(null);
  const timers = useRef<number[]>([]);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date);

  // Switching day drops in-flight row animations (oyenza resets its leaving map when the date param changes).
  const [shown, setShown] = useState(date);
  if (shown !== date) { setShown(date); setLeaving(new Map()); setResult(null); }
  useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);

  const close = () => (bg ? nav(-1) : nav('/reports'));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.qa-backdrop:not(.dy-backdrop)')) close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const today = dayKey(new Date());
  const d = valid ? parseISO(date) : new Date();
  const loc = lang === 'id' ? { locale: idLocale } : undefined;
  const long = valid ? format(d, d.getFullYear() === new Date().getFullYear() ? 'EEEE, d MMMM' : 'EEE, d MMM yyyy', loc) : '';
  const short = valid ? format(d, 'EEE d MMM', loc) : '';
  const closedDays = a.space?.closedDays;
  const closedAt = valid ? closedDays?.[date] : undefined;
  const canClose = (valid && closable(closedDays, date, today)) || busy;

  const { list, payments } = valid ? dayItems(a.transactions, date) : { list: [] as Transaction[], payments: 0 };
  const review = list.filter((x) => !x.checkedAt || leaving.has(x.id)); // still in the review panel (unchecked, or ticked and on its way out)
  const unchecked = review.filter((x) => !leaving.has(x.id));
  const checked = list.filter((x) => x.checkedAt && !leaving.has(x.id));
  const done = list.length - unchecked.length;
  const closeLabel = payments ? (unchecked.length ? t('day.allCorrect') : t('day.closeEmpty')) : list.length ? t('day.closeEmpty') : t('day.noSpend');
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // Tick rows: stamp checkedAt now; keep them in the review list briefly (staggered when several) so the tick can land.
  const tick = (ids: string[], stagger: boolean) => {
    const at = new Date().toISOString();
    for (const id of ids) upd(id, { checkedAt: at });
    if (reduced || !ids.length) return;
    setLeaving((m) => { const n = new Map(m); ids.forEach((id, i) => n.set(id, stagger ? Math.min(i, 8) * STAGGER : 0)); return n; });
    ids.forEach((id, i) => {
      timers.current.push(window.setTimeout(() => setLeaving((m) => { if (!m.has(id)) return m; const n = new Map(m); n.delete(id); return n; }),
        (stagger ? Math.min(i, 8) * STAGGER : 0) + LEAVE));
    });
  };

  const closeDay = () => {
    if (!valid || busy || !a.space) return;
    if (!closable(closedDays, date, dayKey(new Date()))) { toast(t('day.tooLate')); return; }
    setBusy(true);
    const ids = unchecked.map((x) => x.id);
    tick(ids, true);
    const state = closeState(date);
    updateSpace(a.space.id, { closedDays: { ...(closedDays ?? {}), [date]: new Date().toISOString() } });
    const wait = ids.length && !reduced ? LEAVE + Math.min(ids.length - 1, 8) * STAGGER + 300 : 0;
    timers.current.push(window.setTimeout(() => { setBusy(false); setResult({ state, day: date }); }, wait));
  };

  // Cash chips / "Add a payment": manual form on this day (now for today, noon otherwise), paid from the cash wallet when there is one.
  const addPayment = (chip?: { title: string; amount: number }) => {
    const when = date === today ? new Date() : new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
    const cash = a.wallets.find((w) => w.type === 'cash');
    openQuickAdd({ kind: 'manual', date: when.toISOString(), walletId: cash?.id, ...(chip ?? {}) });
  };

  const step = (n: number) => nav(`/day/${addDaysKey(date, n)}`, { replace: true, state: route.state });

  const row = (x: Transaction, i: number, end: ReactNode, extra?: { leaving?: boolean; delay?: number }) => {
    const l = x.type === 'transfer' ? { emoji: '🔁', name: t('tx.transfer'), color: undefined } : look(x.categoryId);
    return (
      <div key={x.id} className={`dy-row ${extra?.leaving ? 'leaving' : ''}`} style={extra?.leaving ? { animationDelay: `${extra.delay ?? 0}ms` } : undefined}>
        {i > 0 && <hr className="dy-div" />}
        <button type="button" className="dy-open" onClick={() => openTx(x.id)}>
          <span className="emoji" style={tint(l.color)}>{l.emoji}</span>
          <span className="grow"><span className="dy-name">{x.title || l.name}</span><span className="dy-sub">{[l.name, walletName(x.walletId)].join(' · ')}</span></span>
          <Money value={x.type === 'expense' ? -x.amount : x.amount} sign={x.type === 'income'} className={`dy-amt ${x.type}`} />
        </button>
        {end}
      </div>
    );
  };

  let body: ReactNode; let title = canClose ? t('day.closeTitle', { d: short }) : long; let footer: ReactNode = null; let steps = !busy;
  if (result) {
    // Closed: mascot, what happened, Done.
    steps = false; title = '';
    const body2 = result.day === today || closedDays?.[today] ? t('day.seeYou') : t('day.todayOpen');
    body = (
      <div className="dy-done">
        <Choppy pose="cheer" size={140} className="dy-mark pop" />
        <h2>{result.state === 'filled' ? t('day.filledIn', { d: short }) : t('day.dayClosed')}</h2>
        <p className="muted">{body2}</p>
      </div>
    );
    footer = <button type="button" className="dy-cta" onClick={close}>{t('day.done')}</button>;
  } else {
    body = (<>
      <section className="dy-section">
        {closedAt && !canClose && <p className="dy-closed"><span aria-hidden="true">✓</span>{t('day.closedAt', { t: format(new Date(closedAt), lang === 'id' ? 'HH.mm' : 'HH:mm') })}</p>}
        {list.length ? (
          <div className="dy-progress">
            <ProgressRing done={done} of={list.length} />
            <div><b>{t('day.reviewCount', { a: done, b: list.length })}</b><span className="muted">{t('day.reviewHint')}</span></div>
          </div>
        ) : canClose ? <p className="dy-hint muted">{t('day.closeHint')}</p> : null}
        {list.length && !review.length && busy ? null : (
          <div className="dy-panel">
            {!list.length ? <p className="dy-empty">{t('day.noTx')}</p>
              : !review.length ? (
                <div className="dy-allchecked"><Choppy pose="heart" size={96} className="dy-mark pop" /><b>{t('day.allChecked')}</b><span className="muted small">{t('day.allCheckedBody')}</span></div>
              ) : review.map((x, i) => row(x, i,
                <Tick checked={leaving.has(x.id)} disabled={leaving.has(x.id)} label={t('day.looksRight', { x: x.title ?? '' })} onPress={() => tick([x.id], false)} />,
                { leaving: leaving.has(x.id), delay: leaving.get(x.id) }))}
          </div>
        )}
      </section>
      {checked.length > 0 && (
        <section className="dy-section">
          <h3 className="dy-title">{t('day.checkedTitle', { n: checked.length })}</h3>
          <div className="dy-panel">{checked.map((x, i) => row(x, i, <Tick checked label={t('day.untick', { x: x.title ?? '' })} onPress={() => upd(x.id, { checkedAt: undefined })} />))}</div>
        </section>
      )}
      {canClose && (
        <section className="dy-section">
          <h3 className="dy-title">{t('day.cashTitle')}</h3>
          <div className="dy-chips">
            {CASH.map((c) => { const title2 = t(c.k); return (
              <button key={c.k} type="button" className="dy-chip" onClick={() => addPayment({ title: title2, amount: c.amount })}>
                <span aria-hidden="true">＋</span>{title2} <Money value={c.amount} />
              </button>); })}
            <button type="button" className="dy-chip" onClick={() => addPayment()}><span aria-hidden="true">＋</span>{t('day.addOther')}</button>
          </div>
        </section>
      )}
    </>);
    footer = canClose
      ? <button type="button" className="dy-cta" disabled={busy} onClick={closeDay}>{closeLabel}</button>
      : unchecked.length ? <button type="button" className="dy-cta" onClick={() => tick(unchecked.map((x) => x.id), true)}>{t('day.checkAll')}</button> : null;
  }

  return (
    <div className="qa-backdrop dy-backdrop" onClick={close}>
      <div className="qa-sheet dy-sheet" role="dialog" aria-modal="true" aria-label={title || long} onClick={(e) => e.stopPropagation()}>
        <header className="dy-head">
          <h2 className="dy-h">{title}</h2>
          {steps && valid && (
            <div className="dy-steps">
              <button type="button" className="qa-close" onClick={() => step(-1)} aria-label={t('day.prevDay')}>‹</button>
              {date < today && <button type="button" className="qa-close" onClick={() => step(1)} aria-label={t('day.nextDay')}>›</button>}
            </div>
          )}
          <button type="button" className="qa-close" onClick={close} aria-label={t('common.close')}>✕</button>
        </header>
        <div className="dy-body">{body}</div>
        {footer && <div className="dy-foot">{footer}</div>}
      </div>
    </div>
  );
}

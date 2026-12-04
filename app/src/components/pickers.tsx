// App-styled replacements for the browser's select list, date picker and confirm/prompt/alert boxes.
// One overlay shell for all of them: Escape and backdrop close the top one only, focus returns to the opener.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { format } from 'date-fns';
import { create } from 'zustand';
import { dayKey, parseDay, type Lang } from '../lib/core';
import { useT } from '../lib/i18n';

const Svg = ({ d }: { d: string }) => (
  <svg className="qa-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const CHEV_D = 'M6 9l6 6 6-6';
const CHEV_L = 'M15 6l-6 6 6 6';
const CHEV_R = 'M9 6l6 6-6 6';
const CHEV_LL = 'M17 6l-6 6 6 6M11 6l-6 6 6 6';
const CHEV_RR = 'M7 6l6 6-6 6M13 6l6 6-6 6';
const CLOCK = 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z';
const CAL = 'M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z';

// ---- Overlay shell ----
const stack: symbol[] = [];
export function Overlay({ onClose, className, label, role = 'dialog', children }: { onClose: () => void; className?: string; label: string; role?: 'dialog' | 'alertdialog'; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    const me = Symbol();
    stack.push(me);
    if (!card.current?.contains(document.activeElement)) card.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    // Capture phase, so the sheet or modal underneath never sees the same Escape.
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close.current(); return; }
      if (e.key !== 'Tab' || !card.current) return;
      const els = [...card.current.querySelectorAll<HTMLElement>('button:not(:disabled), input')].filter((x) => x.tabIndex >= 0);
      const first = els[0]; const last = els[els.length - 1];
      const inside = card.current.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first?.focus(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      stack.splice(stack.indexOf(me), 1);
      if (opener?.isConnected) opener.focus();
    };
  }, [opener]);
  return createPortal(
    <div className="qa-pick-backdrop" onClick={(e) => { e.stopPropagation(); close.current(); }}>
      <div ref={card} className={`qa-pick ${className ?? ''}`} role={role} aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>,
    document.body,
  );
}

// ---- Option list (every "select" in the app; oyenza OptionSheet) ----
export interface PickOpt { key: string; label: string; emoji?: string; icon?: ReactNode; sub?: string }
// heading: visible title (oyenza shows one only on some sheets, e.g. "Which space is this in?"); add: trailing "+ …" row.
export interface PickerSpec { title: string; options: PickOpt[]; value: string; onPick: (key: string) => void; heading?: string; add?: { label: string; run: () => void } }

export function OptionPicker({ spec, onClose }: { spec: PickerSpec; onClose: () => void }) {
  const { title, options, value, onPick, heading, add } = spec;
  const focusKey = options.some((o) => o.key === value) ? value : options[0]?.key;
  const move = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const btns = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]')];
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    btns[(i + (e.key === 'ArrowDown' ? 1 : btns.length - 1)) % btns.length]?.focus();
  };
  return (
    <Overlay onClose={onClose} label={title}>
      {heading && <h4 className="dp-title">{heading}</h4>}
      <div className="qa-pick-list" role="radiogroup" aria-label={title} onKeyDown={move}>
        {options.map((o) => (
          <button key={o.key} data-autofocus={o.key === focusKey || undefined} type="button" role="radio" aria-checked={o.key === value}
            className="qa-pick-row" onClick={() => { onPick(o.key); onClose(); }}>
            <span className="qa-radio" aria-hidden="true" />
            {o.icon ?? (o.emoji && <span className="qa-pick-emoji" aria-hidden="true">{o.emoji}</span>)}
            <span className="qa-pick-text"><span>{o.label}</span>{o.sub && <small>{o.sub}</small>}</span>
          </button>
        ))}
        {add && <button type="button" className="qa-pick-row qa-pick-add" onClick={() => { onClose(); add.run(); }}><span aria-hidden="true">＋</span>{add.label}</button>}
      </div>
    </Overlay>
  );
}

export function Select<T extends string>({ value, options, onChange, label, className }: {
  value: T; options: Array<PickOpt & { key: T }>; onChange: (v: T) => void; label: string; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.key === value);
  const text = cur?.label ?? '—';
  return (
    <>
      <button type="button" className={`field-btn ${className ?? ''}`} aria-haspopup="dialog" aria-label={`${label}: ${text}`} onClick={() => setOpen(true)}>
        {cur?.icon ?? (cur?.emoji && <span className="mf-emoji" aria-hidden="true">{cur.emoji}</span>)}
        <span className="field-text">{text}</span>
        <span className="field-end" aria-hidden="true"><Svg d={CHEV_D} /></span>
      </button>
      {open && <OptionPicker spec={{ title: label, heading: label, options, value, onPick: (k) => onChange(k as T) }} onClose={() => setOpen(false)} />}
    </>
  );
}

// ---- Date (+ time) picker: Monday-first 6-week grid; with time it confirms on Done, date-only picks on tap ----
export interface DateSpec { title: string; value: Date; onPick: (d: Date) => void; time?: boolean; min?: string; max?: string; onClear?: () => void }

const DOW: Record<Lang, string[]> = { en: ['M', 'T', 'W', 'T', 'F', 'S', 'S'], id: ['S', 'S', 'R', 'K', 'J', 'S', 'M'] };
const pad2 = (n: number) => String(n).padStart(2, '0');
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDay = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export function DatePicker({ spec, onClose }: { spec: DateSpec; onClose: () => void }) {
  const { t, lang } = useT();
  const loc = lang === 'id' ? 'id-ID' : 'en-US';
  const withTime = spec.time !== false;
  const [day, setDay] = useState(() => midnight(spec.value));
  const [view, setView] = useState(() => new Date(spec.value.getFullYear(), spec.value.getMonth(), 1));
  const [hour, setHour] = useState(spec.value.getHours());
  const [minute, setMinute] = useState(spec.value.getMinutes());
  const grid = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  const allowed = (d: Date) => { const k = dayKey(d); return !(spec.min && k < spec.min) && !(spec.max && k > spec.max); };
  const lead = (view.getDay() + 6) % 7; // Monday-first offset
  const cells = Array.from({ length: 42 }, (_, i) => new Date(view.getFullYear(), view.getMonth(), 1 - lead + i));
  const today = new Date();
  // The one tabbable day: the selected one if shown and allowed, else the first allowed day of the month.
  const tabKey = [day, ...cells.filter((d) => d.getMonth() === view.getMonth())].find((d) => allowed(d) && cells.some((c) => dayKey(c) === dayKey(d)));
  const result = new Date(day.getFullYear(), day.getMonth(), day.getDate(), withTime ? hour : 0, withTime ? minute : 0);
  const summary = `${result.toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}${withTime ? ` · ${pad2(hour)}:${pad2(minute)}` : ''}`;
  const shift = (n: number) => setView((v) => new Date(v.getFullYear(), v.getMonth() + n, 1));
  const select = (d: Date) => { setDay(d); if (d.getMonth() !== view.getMonth()) setView(new Date(d.getFullYear(), d.getMonth(), 1)); };
  const finish = (d: Date) => { spec.onPick(d); onClose(); };
  const move = (e: ReactKeyboardEvent) => {
    const n = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>)[e.key];
    if (!n) return;
    e.preventDefault();
    const next = addDay(day, n);
    if (allowed(next)) { moved.current = true; select(next); }
  };
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus();
  }, [day]);

  const stepper = (label: string, value: number, set: (v: number) => void, mod: number) => (
    <div className="dp-step" role="group" aria-label={label}>
      <button type="button" aria-label={`${label} −`} onClick={() => set((value + mod - 1) % mod)}>−</button>
      <input className="dp-num" inputMode="numeric" aria-label={label} value={pad2(value)} onFocus={(e) => e.target.select()}
        onChange={(e) => { const digits = e.target.value.replace(/\D/g, '').slice(-2); const v = Number(digits); set(v < mod ? v : Number(digits.slice(-1))); }} />
      <button type="button" aria-label={`${label} +`} onClick={() => set((value + 1) % mod)}>+</button>
    </div>
  );
  const nav = (label: string, icon: string, n: number) => <button type="button" className="dp-nav" aria-label={label} onClick={() => shift(n)}><Svg d={icon} /></button>;

  return (
    <Overlay onClose={onClose} className="dp" label={spec.title}>
      <h4 className="dp-title">{spec.title}</h4>
      <div className="dp-panel">
        <div className="dp-head">
          {nav(t('dp.prevYear'), CHEV_LL, -12)}
          {nav(t('dp.prevMonth'), CHEV_L, -1)}
          <strong aria-live="polite">{view.toLocaleDateString(loc, { month: 'long', year: 'numeric' })}</strong>
          {nav(t('dp.nextMonth'), CHEV_R, 1)}
          {nav(t('dp.nextYear'), CHEV_RR, 12)}
        </div>
        <div ref={grid} className="dp-grid" role="grid" onKeyDown={move}>
          {DOW[lang].map((d, i) => <span key={i} className="dp-dow" aria-hidden="true">{d}</span>)}
          {cells.map((d) => {
            const on = dayKey(d) === dayKey(day);
            const tab = !!tabKey && dayKey(d) === dayKey(tabKey);
            return (
              <button key={d.toDateString()} type="button" role="gridcell" aria-selected={on} disabled={!allowed(d)} tabIndex={tab ? 0 : -1} data-autofocus={tab || undefined}
                aria-label={d.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                className={`dp-day${d.getMonth() !== view.getMonth() ? ' out' : ''}${on ? ' on' : ''}${dayKey(d) === dayKey(today) ? ' today' : ''}`}
                onClick={() => (withTime ? select(d) : finish(d))}>{d.getDate()}</button>
            );
          })}
        </div>
        {withTime && (
          <div className="dp-time">
            <Svg d={CLOCK} />
            {stepper(t('dp.hour'), hour, setHour, 24)}
            <span className="dp-colon">:</span>
            {stepper(t('dp.minute'), minute, setMinute, 60)}
          </div>
        )}
      </div>
      {withTime && <button type="button" className="dp-done" disabled={!allowed(day)} onClick={() => finish(result)}>{t('mf.done')}</button>}
      {spec.onClear && <button type="button" className="dp-clear" onClick={() => { spec.onClear!(); onClose(); }}>{t('dp.clear')}</button>}
      <p className="dp-sum">{summary}</p>
    </Overlay>
  );
}

/** Same string values as the native inputs: "yyyy-MM-dd", or "yyyy-MM-dd'T'HH:mm" with `time`; "" = empty. */
export function DateField({ value, onChange, label, time = false, min, max, clearable, className }: {
  value: string; onChange: (v: string) => void; label: string; time?: boolean; min?: string; max?: string; clearable?: boolean; className?: string;
}) {
  const { t, lang } = useT();
  const [open, setOpen] = useState(false);
  const date = value ? (time ? new Date(value) : parseDay(value)) : undefined;
  const valid = date && !Number.isNaN(date.getTime()) ? date : undefined;
  const text = valid
    ? valid.toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + (time ? ` · ${format(valid, 'HH:mm')}` : '')
    : t('dp.choose');
  // With nothing chosen yet, open on today, pulled inside min/max.
  const fallback = () => { const k = dayKey(new Date()); return parseDay(min && k < min ? min : max && k > max ? max : k); };
  return (
    <>
      <button type="button" className={`field-btn ${valid ? '' : 'empty-value'} ${className ?? ''}`} aria-haspopup="dialog" aria-label={`${label}: ${text}`} onClick={() => setOpen(true)}>
        <span className="field-text">{text}</span>
        <span className="field-end" aria-hidden="true"><Svg d={CAL} /></span>
      </button>
      {open && <DatePicker onClose={() => setOpen(false)} spec={{
        title: label, value: valid ?? fallback(), time, min, max,
        onPick: (d) => onChange(time ? format(d, "yyyy-MM-dd'T'HH:mm") : dayKey(d)),
        onClear: clearable && valid ? () => onChange('') : undefined,
      }} />}
    </>
  );
}

// ---- confirm / prompt / alert ----
interface Ask { id: number; kind: 'confirm' | 'text' | 'notice'; message: string; ok?: string; danger?: boolean; done: (v: string | null) => void }
const useAsks = create<{ queue: Ask[] }>(() => ({ queue: [] }));
let askId = 0;
const ask = (a: Omit<Ask, 'id' | 'done'>) => new Promise<string | null>((done) => useAsks.setState((s) => ({ queue: [...s.queue, { ...a, id: ++askId, done }] })));
export const askConfirm = (message: string, opts?: { ok?: string; danger?: boolean }) => ask({ kind: 'confirm', message, ...opts }).then((v) => v !== null);
export const askText = (message: string, opts?: { ok?: string }) => ask({ kind: 'text', message, ...opts });
export const notify = (message: string) => ask({ kind: 'notice', message }).then(() => undefined);

function Dialog({ a }: { a: Ask }) {
  const { t } = useT();
  const [text, setText] = useState('');
  const answer = (v: string | null) => { useAsks.setState((s) => ({ queue: s.queue.filter((x) => x.id !== a.id) })); a.done(v); };
  return (
    <Overlay onClose={() => answer(null)} className="dlg" role="alertdialog" label={a.message}>
      <form onSubmit={(e) => { e.preventDefault(); answer(text); }}>
        <p className="dlg-msg">{a.message}</p>
        {a.kind === 'text' && <input data-autofocus value={text} maxLength={80} aria-label={a.message} onChange={(e) => setText(e.target.value)} />}
        <div className="dlg-actions">
          {a.kind !== 'notice' && <button type="button" data-autofocus={(a.kind === 'confirm' && a.danger) || undefined} onClick={() => answer(null)}>{t('common.cancel')}</button>}
          <button type="submit" className={a.danger ? 'danger' : 'primary'} disabled={a.kind === 'text' && !text.trim()}
            data-autofocus={a.kind === 'notice' || (a.kind === 'confirm' && !a.danger) || undefined}>{a.ok ?? t('common.ok')}</button>
        </div>
      </form>
    </Overlay>
  );
}

export function Dialogs() {
  const a = useAsks((s) => s.queue[0]);
  return a ? <Dialog key={a.id} a={a} /> : null;
}

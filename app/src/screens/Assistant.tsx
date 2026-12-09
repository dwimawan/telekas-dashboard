// Ask Oyenza (spec §7.9, oyenza route:assistant M2582): a chat sheet over the page it was opened from.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams, type Location } from 'react-router-dom';
import { format } from 'date-fns';
import { id as idLocale } from 'date-fns/locale';
import { useT, type TKey } from '../lib/i18n';
import { useStore } from '../store/store';
import { syncNow, useSync } from '../store/sync';
import { formatMoney, parseDay } from '../lib/core';
import { AgentError, agentStatus, applyAction, streamTurn } from '../lib/agent';
import {
  EMPTY_THREAD, STICK_PX, applyEvent, entriesOf, errorKey, greetingKey, isBullet, linkLine, localUserItem, rangeText, resultText, resultUrl,
  richLines, showTyping, spansOf, startFromParams, statusTone, stripBullet, trailLead, typedStep, withItem,
  type ActionItem, type AgentThread, type AskTarget, type Card, type LiveEvent, type ToolItem,
} from '../lib/agentModel';
import { useSettingsNav } from '../components/sheet';
import { ChoppyMark, Icon, type IconName } from '../components/icons';
import { Choppy, type Pose } from '../components/choppy';

// ---------- opening (AO-1, AO-T*) ----------
interface AskState { bg?: Location; open?: number }
/** Opens the sheet over the current page. Each opening starts a fresh chat, like oyenza's router.push. */
export function useOpenAssistant() {
  const nav = useNavigate();
  const loc = useLocation();
  return useCallback((target: AskTarget) => {
    const bg = (loc.state as AskState | null)?.bg ?? (loc.pathname === '/assistant' ? undefined : loc);
    nav(`${target.pathname}${target.search}`, { state: { bg, open: Date.now() } satisfies AskState });
  }, [nav, loc]);
}

// ---------- live events, one batch per frame (AO-8) ----------
function useLiveThread(set: (f: (th: AgentThread | null) => AgentThread | null) => void) {
  const queue = useRef<LiveEvent[]>([]);
  const frame = useRef<number | null>(null);
  const flush = useCallback(() => {
    frame.current = null;
    const evs = queue.current.splice(0);
    if (evs.length) set((th) => evs.reduce(applyEvent, th ?? EMPTY_THREAD));
  }, [set]);
  const hear = useCallback((e: LiveEvent) => { queue.current.push(e); frame.current ??= requestAnimationFrame(flush); }, [flush]);
  const stop = useCallback(() => { if (frame.current !== null) cancelAnimationFrame(frame.current); flush(); }, [flush]);
  return { hear, stop };
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const ACTION_ICONS: Record<string, IconName> = { add_transactions: 'plusCircle', update_transactions: 'pencil', set_budget: 'gauge', create_reminder: 'bell', export_to_sheets: 'apps', sync_calendar: 'calendar', notion_monthly_report: 'doc' };

export default function Assistant() {
  const loc = useLocation();
  // A new opening (launcher, home box) remounts the sheet; clearing ?ask=&send= keeps it.
  return <AssistantSheet key={(loc.state as AskState | null)?.open ?? 'direct'} />;
}

function AssistantSheet() {
  const { t } = useT();
  const nav = useNavigate();
  const loc = useLocation();
  const settingsNav = useSettingsNav();
  const [params, setParams] = useSearchParams();
  const signedIn = useSync((s) => !!s.userId);
  const [start] = useState(() => startFromParams(params.get('ask'), params.get('send')));
  const pending = useRef(start.autoSend);
  const [server, setServer] = useState<{ checked: boolean; enabled: boolean }>({ checked: false, enabled: true });
  const [thread, setThreadState] = useState<AgentThread | null>(null);
  const threadRef = useRef<AgentThread | null>(null);
  const setThread = useCallback((f: AgentThread | null | ((th: AgentThread | null) => AgentThread | null)) => {
    setThreadState((prev) => { const next = typeof f === 'function' ? f(prev) : f; threadRef.current = next; return next; });
  }, []);
  const [text, setText] = useState(start.composer);
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const live = useLiveThread(setThread);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);

  // AO-3: the server says whether the assistant is on.
  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    agentStatus().then((s) => alive && setServer({ checked: true, enabled: s.enabled })).catch(() => alive && setServer({ checked: false, enabled: true }));
    return () => { alive = false; };
  }, [signedIn]);
  const gate = !signedIn ? 'signIn' : server.checked && !server.enabled ? 'off' : null;
  const ready = signedIn && server.checked && !gate;

  const close = () => ((loc.state as AskState | null)?.bg ? nav(-1) : nav('/'));
  const busy = (on: boolean) => { runningRef.current = on; setRunning(on); };
  const fail = (e: unknown) => setError(t(errorKey(e instanceof AgentError ? e.code : '')));

  // AO-6
  const send = async (raw: string) => {
    const v = raw.trim();
    if (!v || runningRef.current) return;
    const before = threadRef.current;
    setText(''); setError(null); busy(true); stick.current = true;
    setThread(withItem(before, localUserItem(v)));
    try {
      await streamTurn({ threadId: before?.id || undefined, text: v, history: before?.items ?? [] }, live.hear);
      live.stop();
    } catch (e) { live.stop(); fail(e); } finally { busy(false); }
  };

  // AO-4: auto-send once everything is ready, after clearing the params.
  useEffect(() => {
    if (!ready || !pending.current) return;
    const q = pending.current;
    pending.current = null;
    setParams({}, { replace: true, state: loc.state });
    void send(q);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // AO-15 (clone: the device applies a confirmed card, then the server words the reply).
  const decide = async (item: ActionItem, approve: boolean) => {
    const th = threadRef.current;
    if (!th?.id || runningRef.current) return;
    setError(null); busy(true); stick.current = true;
    const result = approve ? applyAction(item) : undefined;
    if (approve) void syncNow().catch(() => {});
    const failed = !!result && typeof result === 'object' && 'error' in result;
    const updated: ActionItem = { ...item, status: !approve ? 'declined' : failed ? 'failed' : 'done', ...(result !== undefined ? { result } : {}) };
    setThread((cur) => applyEvent(cur ?? EMPTY_THREAD, { type: 'item', item: updated }));
    try {
      await streamTurn({ threadId: th.id, decision: { actionId: item.id, approve, result }, history: th.items.map((x) => (x.id === item.id ? updated : x)) }, live.hear);
      live.stop();
    } catch (e) { live.stop(); fail(e); } finally { busy(false); }
  };

  const newChat = () => { setThread(null); setError(null); input.current?.focus(); };

  // AO-5: follow new content while the reader is near the bottom.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const items = thread?.items ?? [];
  const entries = entriesOf(items);
  const canSend = !!text.trim() && !running;
  const onKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text); }
  };
  useLayoutEffect(() => { // grow the composer up to its max height
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [text]);

  return (
    <div className="qa-backdrop ao-backdrop" onClick={close}>
      <div className="qa-sheet ao-sheet" role="dialog" aria-modal="true" aria-label={t('agent.title')} onClick={(e) => e.stopPropagation()}>
        <div className="ao-head">
          <h2>{t('agent.title')}</h2>
          {thread?.id && !running && <button className="ao-new" onClick={newChat} aria-label={t('agent.newChat')} title={t('agent.newChat')}><Icon name="compose" /></button>}
          <button className="qa-close" onClick={close} aria-label={t('common.close')}>✕</button>
        </div>
        {gate ? (
          gate === 'signIn'
            ? <Gate pose="hero" title={t('agent.signIn')} body={t('agent.signInBody')} action={t('agent.signInAction')} onAction={() => settingsNav.push('/settings/account')} />
            : <Gate pose="sleep" title={t('agent.unavailable')} body={t('agent.unavailableBody')} />
        ) : (
          <>
            <div className="ao-timeline" ref={scroller} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - STICK_PX; }}>
              {!items.length && <Welcome onAsk={(q) => void send(q)} />}
              {entries.map((en, i) => (
                en.kind === 'user' ? <div key={en.id} className="ao-bubble">{en.text}</div>
                  : en.kind === 'assistant' ? (
                    <div key={en.id} className="ao-answer">
                      {en.text.trim() && <Typed text={en.text} />}
                      {!!en.visuals?.length && <div className="ao-cards">{en.visuals.map((c, k) => <AnswerCard key={k} card={c} />)}</div>}
                    </div>
                  ) : en.kind === 'tools' ? <ToolTrail key={en.id} items={en.items} running={running && i === entries.length - 1} />
                    : <ActionCard key={en.id} item={en} busy={running} onDecide={(ok) => void decide(en, ok)} />
              ))}
              {showTyping(items, running) && <Typing />}
              {error && <div className="ao-error-row"><Choppy pose="surprised" size={56} /><p className="ao-error" role="alert">{error}</p></div>}
            </div>
            <div className="ao-composer">
              {!items.length && <Choppy pose="peek" size={92} className="ao-peek" blink />}
              <textarea ref={input} rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} readOnly={running}
                placeholder={t('agent.placeholder')} aria-label={t('agent.placeholder')} autoFocus />
              <button className="ao-send" disabled={!canSend} onClick={() => void send(text)} aria-label={t('agent.send')}><Icon name="arrowUp" /></button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Gate({ pose, title, body, action, onAction }: { pose: Pose; title: string; body: string; action?: string; onAction?: () => void }) {
  return (
    <div className="ao-gate">
      <Choppy pose={pose} size={pose === 'hero' ? 190 : 140} />
      <h3>{title}</h3>
      <p>{body}</p>
      {action && <button className="primary" onClick={onAction}>{action}</button>}
    </div>
  );
}

function Welcome({ onAsk }: { onAsk: (q: string) => void }) {
  const { t } = useT();
  const greeting = t(`agent.greeting.${greetingKey(new Date().getHours())}` as TKey);
  const asks = (['agent.s1', 'agent.s2', 'agent.s3', 'agent.s4'] as const).map((k) => t(k));
  return (
    <div className="ao-welcome">
      <Choppy pose="happy" size={132} className="ao-welcome-choppy" />
      <h3>{greeting}</h3>
      <p>{t('agent.intro')}</p>
      <div className="ao-suggestions">{asks.map((q) => <button key={q} className="ao-chip" onClick={() => onAsk(q)}>{q}</button>)}</div>
    </div>
  );
}

function Typing() {
  const { t } = useT();
  return (
    <div className="ao-typing" role="progressbar" aria-label={t('agent.thinking')}>
      <span className="ao-typing-oyen" aria-hidden="true"><ChoppyMark /></span>
      <span className="ao-dots"><i /><i /><i /></span>
    </div>
  );
}

function ToolTrail({ items, running }: { items: ToolItem[]; running: boolean }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const many = items.length > 1;
  const lead = trailLead(items, running);
  const label = 'label' in lead ? lead.label : t('agent.looked', { n: lead.count });
  return (
    <button className="ao-trail" disabled={!many || running} onClick={() => setOpen((v) => !v)} aria-expanded={many ? open : undefined}>
      <span className="ao-trail-row">
        {running ? <span className="ao-spin" aria-hidden="true" /> : <Icon name="eye" />}
        <span className={open ? '' : 'ao-one-line'}>{label}</span>
        {many && !running && <Icon name="chevDown" className={open ? 'ao-flip' : ''} />}
      </span>
      {open && !running && items.map((x) => <span key={x.id} className="ao-trail-row"><Icon name="eye" /><span>{x.label}</span></span>)}
    </button>
  );
}

function ActionCard({ item, busy, onDecide }: { item: ActionItem; busy: boolean; onDecide: (approve: boolean) => void }) {
  const { t } = useT();
  const res = resultText(item.result);
  const url = resultUrl(item.result);
  return (
    <div className={`ao-action ${item.status === 'pending' ? 'pending' : ''}`}>
      <div className="ao-action-head"><Icon name={ACTION_ICONS[item.tool] ?? 'flash'} /><strong>{item.title}</strong></div>
      {item.detail && <p className="ao-action-detail">{item.detail}</p>}
      {item.status === 'pending' ? (
        <div className="ao-action-buttons">
          <button className="ghost" disabled={busy} onClick={() => onDecide(false)}>{t('agent.cancel')}</button>
          <button className="primary" disabled={busy} onClick={() => onDecide(true)}>{t('agent.confirm')}</button>
        </div>
      ) : (
        <div className="ao-action-buttons">
          <span className={`ao-status ${statusTone(item.status)}`}>{t(`agent.status.${item.status}` as TKey)}{res ? ` · ${res}` : ''}</span>
          {url && <a className="ao-open" href={url} target="_blank" rel="noopener noreferrer">{t('agent.open')} →</a>}
        </div>
      )}
    </div>
  );
}

// AO-10 typewriter.
function Typed({ text }: { text: string }) {
  const [still] = useState(reducedMotion);
  const [shown, setShown] = useState(still ? text.length : 0);
  useEffect(() => {
    if (still || shown >= text.length) return;
    const f = requestAnimationFrame(() => setShown((s) => typedStep(s, text.length)));
    return () => cancelAnimationFrame(f);
  }, [shown, still, text.length]);
  return <RichText text={still || shown >= text.length ? text : text.slice(0, shown)} />;
}

// AO-11
function Spans({ line }: { line: string }) {
  return <>{spansOf(line).map((s, i) => (s.url ? <a key={i} className="ao-link" href={s.url} target="_blank" rel="noopener noreferrer">{s.text}</a> : s.bold ? <strong key={i}>{s.text}</strong> : <span key={i}>{s.text}</span>))}</>;
}
function RichText({ text }: { text: string }) {
  return (
    <div className="ao-rich">
      {richLines(text).map((line, i) => {
        const link = linkLine(line);
        if (link) return (
          <a key={i} className="ao-link-row" href={link.url} target="_blank" rel="noopener noreferrer" aria-label={link.label}>
            <Icon name="map" /><span><strong>{link.label}</strong>{link.note && <small>{link.note}</small>}</span><Icon name="chev" />
          </a>
        );
        if (!line.trim()) return <p key={i} className="ao-blank" />;
        if (isBullet(line)) return <p key={i} className="ao-bullet"><i aria-hidden="true" /><span><Spans line={stripBullet(line)} /></span></p>;
        return <p key={i}><Spans line={line} /></p>;
      })}
    </div>
  );
}

// ---------- AO-13 answer cards (money kinds) ----------
function useCardMoney(currency: string) {
  const { lang } = useT();
  const hide = useStore((s) => s.settings.hideAmounts);
  return (n: number) => formatMoney(n, currency, lang, hide);
}
function CardShell({ title, sub, right, children }: { title: string; sub?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <div className="ao-card">
      <div className="ao-card-head"><div><strong>{title}</strong>{sub && <small>{sub}</small>}</div>{right && <span className="ao-card-total">{right}</span>}</div>
      {children}
    </div>
  );
}
function Tile({ emoji, color }: { emoji?: string; color?: string }) {
  return <span className="ao-tile" style={color ? { background: `color-mix(in srgb, ${color} 18%, transparent)` } : undefined} aria-hidden="true">{emoji ?? '•'}</span>;
}
function AnswerCard({ card }: { card: Card }) {
  const { t, lang } = useT();
  const money = useCardMoney(card.currency);
  const locale = lang === 'id' ? idLocale : undefined;
  const range = (a: string, b: string) => rangeText(a, b, lang);
  const count = (n: number) => (n === 1 ? t('agent.cards.count1') : t('agent.cards.count', { n }));
  switch (card.kind) {
    case 'categories': case 'merchants': case 'wallets': {
      const max = Math.max(1, ...card.rows.map((r) => r.total));
      return (
        <CardShell title={`${t(card.type === 'income' ? 'agent.cards.income' : 'agent.cards.spending')} ${t(`agent.cards.by.${card.kind}` as TKey)}`} sub={[range(card.start, card.end), card.category].filter(Boolean).join(' · ')} right={money(card.total)}>
          {card.rows.map((r, i) => (
            <div key={i} className="ao-row">
              <Tile emoji={r.emoji} color={r.color} />
              <div className="ao-row-main"><span>{r.name}</span><small>{count(r.count)}</small><span className="ao-meter"><i style={{ width: `${(r.total / max) * 100}%`, background: r.color ?? 'var(--chart)' }} /></span></div>
              <span className="ao-amt">{money(r.total)}</span>
            </div>
          ))}
          {card.rest && <p className="ao-card-foot">{t('agent.cards.others', { n: count(card.rest.count) })} · {money(card.rest.total)}</p>}
        </CardShell>
      );
    }
    case 'transactions':
      return (
        <CardShell title={card.title || t(card.type === 'income' ? 'agent.cards.income' : 'agent.cards.spending')} sub={`${range(card.start, card.end)} · ${count(card.count)}`} right={money(card.total)}>
          {card.rows.map((r) => (
            <div key={r.id} className="ao-row">
              <Tile emoji={r.emoji} color={r.color} />
              <div className="ao-row-main"><span>{r.title}</span><small>{[r.category, r.wallet, `${format(parseDay(r.day), 'd MMM', { locale })}${r.time ? ` ${r.time}` : ''}`].filter(Boolean).join(' · ')}</small></div>
              <span className="ao-amt">{r.type === 'income' ? '+' : ''}{money(r.amount)}</span>
            </div>
          ))}
          {card.more > 0 && <p className="ao-card-foot">{t('agent.cards.more', { n: card.more })}</p>}
        </CardShell>
      );
    case 'days': case 'weeks': case 'months': {
      const max = Math.max(1, ...card.bars.map((b) => b.total));
      const label = (b: { start: string; end: string }) => card.kind === 'months' ? format(parseDay(b.start), 'MMM', { locale })
        : card.kind === 'weeks' ? (b.start <= card.today && b.end >= card.today ? t('agent.cards.thisWeek') : format(parseDay(b.start), 'd MMM', { locale }))
          : card.bars.length <= 7 ? format(parseDay(b.start), 'EEE', { locale }) : String(Number(b.start.slice(8)));
      const first = card.bars[0]; const last = card.bars[card.bars.length - 1];
      return (
        <CardShell title={t(card.type === 'income' ? 'agent.cards.income' : 'agent.cards.spending')} sub={first && last ? range(first.start, last.end) : undefined} right={money(card.sum)}>
          <div className="ao-bars" role="img" aria-label={card.bars.map((b) => `${label(b)} ${money(b.total)}`).join(', ')}>
            {card.bars.map((b) => (
              <div key={b.start} className={`ao-bar ${b.start <= card.today && b.end >= card.today ? 'now' : ''} ${b.future ? 'future' : ''}`}>
                <span style={{ height: `${Math.max(2, (b.total / max) * 100)}%` }} />
                {(card.bars.length <= 14 || Number(b.start.slice(8)) % 5 === 1) && <small>{label(b)}</small>}
              </div>
            ))}
          </div>
        </CardShell>
      );
    }
    case 'subscriptions':
      return (
        <CardShell title={t('agent.cards.subscriptions')} sub={t('agent.cards.subsTotal', { x: money(card.monthly), n: card.active })}>
          {card.rows.map((r, i) => (
            <div key={i} className="ao-row">
              <Tile emoji="🔁" />
              <div className="ao-row-main"><span>{r.name}</span><small>{[r.cycle, r.date && t('agent.cards.due', { d: format(parseDay(r.date), 'd MMM', { locale }) })].filter(Boolean).join(' · ')}</small></div>
              <span className="ao-amt">{money(r.amount)}</span>
            </div>
          ))}
          {card.more > 0 && <p className="ao-card-foot">{t('agent.cards.more', { n: card.more })}</p>}
        </CardShell>
      );
    case 'budgets':
      return (
        <CardShell title={t('agent.cards.budgets')} sub={`${range(card.start, card.end)} · ${t('agent.cards.budgetDay', { d: card.day, n: card.days })}`}>
          {card.rows.map((r, i) => (
            <div key={i} className="ao-row">
              <Tile emoji={r.emoji} color={r.color} />
              <div className="ao-row-main"><span>{r.name}</span><small className={r.status}>{r.left >= 0 ? t('agent.cards.left', { x: money(r.left) }) : t('agent.cards.over', { x: money(-r.left) })}</small>
                <span className="ao-meter"><i className={r.status} style={{ width: `${Math.min(100, (r.spent / Math.max(1, r.budget)) * 100)}%` }} /></span></div>
              <span className="ao-amt">{money(r.spent)} / {money(r.budget)}</span>
            </div>
          ))}
        </CardShell>
      );
    case 'balances':
      return (
        <CardShell title={t('agent.cards.balances')} right={money(card.total)}>
          {card.rows.map((r, i) => (
            <div key={i} className="ao-row"><Tile emoji={r.emoji} color={r.color} /><div className="ao-row-main"><span>{r.name}</span></div><span className={`ao-amt ${r.balance < 0 ? 'neg' : ''}`}>{money(r.balance)}</span></div>
          ))}
        </CardShell>
      );
    default:
      return null;
  }
}

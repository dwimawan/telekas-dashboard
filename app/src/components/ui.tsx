import { Fragment, useMemo, type CSSProperties, type ReactNode } from 'react';

// Category/wallet tint for `.emoji` circles: the CSS mixes --c at 15 % over the surface.
export const tint = (color?: string): CSSProperties | undefined => (color ? ({ '--c': color } as CSSProperties) : undefined);
import { create } from 'zustand';
import { Choppy } from './choppy';
import { currencySymbol, formatMoney, formatShort } from '../lib/core';
import { useT, type TKey } from '../lib/i18n';

// Translated template whose {placeholders} hold React nodes (e.g. <Money/>).
export function Tpl({ k, vars }: { k: TKey; vars: Record<string, ReactNode> }) {
  const { t } = useT();
  const parts = t(k).split(/\{(\w+)\}/);
  return <>{parts.map((p, i) => (i % 2 ? <Fragment key={i}>{vars[p] ?? `{${p}}`}</Fragment> : p))}</>;
}
import { scoped, useSpace, useStore, type Category, type Wallet } from '../store/store';
import { institutionFor, type Institution } from '../lib/institutions';
import { BRANDS, letterBrand } from '../lib/brands';
import type { AccountKind } from '../store/store';

/** Wallet avatar: bank / e-wallet logo when the name matches a known institution, else a text tile or the emoji. */
export function WalletLogo({ wallet, size = 42 }: { wallet: Pick<Wallet, 'name' | 'emoji' | 'color'>; size?: number }) {
  const inst = institutionFor(wallet.name);
  const box: CSSProperties = { width: size, height: size, borderRadius: Math.round(size * 0.28) };
  if (inst?.logo) return <img className="wlogo" src={inst.logo} alt="" aria-hidden="true" style={box} />;
  if (inst) return <span className="wlogo wlogo-text" aria-hidden="true" style={{ ...box, background: inst.color, color: inst.textColor ?? '#fff', fontSize: Math.max(7, size * (inst.text.includes(' ') ? 0.24 : inst.text.length > 5 ? 0.2 : 0.3)) }}>{inst.text}</span>;
  return <span className="wlogo wlogo-emoji" aria-hidden="true" style={{ ...box, fontSize: size * 0.45, ...tint(wallet.color) }}>{wallet.emoji}</span>;
}

/** Subscription service tile: brand colour + glyph, full-bleed app icon, or a letter tile (oyenza service tiles). */
export function ServiceLogo({ id, name, size = 44 }: { id?: string; name: string; size?: number }) {
  const brand = id ? BRANDS[id] : undefined;
  const box: CSSProperties = { width: size, height: size, borderRadius: Math.round(size * 0.28) };
  if (brand?.img) return <img className="slogo" src={brand.img} alt="" aria-hidden="true" style={{ ...box, background: brand.bg }} />;
  if (brand?.glyph) {
    return (
      <span className="slogo" aria-hidden="true" style={{ ...box, background: brand.bg }}>
        <i style={{ background: brand.fg ?? '#fff', WebkitMaskImage: `url(${brand.glyph})`, maskImage: `url(${brand.glyph})` }} />
      </span>
    );
  }
  const l = letterBrand(name || '?');
  return <span className="slogo slogo-letter" aria-hidden="true" style={{ ...box, background: l.bg, fontSize: Math.round(size * 0.45) }}>{l.letter}</span>;
}

export const KIND_EMOJI: Record<AccountKind, string> = {
  bank: '🏦', ewallet: '👛', deposit: '🔒', broker: '📈', fund: '🌱', bonds: '📜', crypto_exchange: '🪙', crypto_wallet: '🔐',
  gold: '🥇', pension: '🧓', property: '🏠', other: '✨',
};

/** Institution tile for a wealth account (app icon, or brand text tile), else the account kind's emoji. */
export function AccountLogo({ inst, kind, size = 44, emoji }: { inst?: Institution; kind: AccountKind; size?: number; emoji?: string }) {
  const box: CSSProperties = { width: size, height: size, borderRadius: Math.round(size * 0.29) };
  if (inst?.logo) return <img className="wlogo" src={inst.logo} alt="" aria-hidden="true" style={box} />;
  if (inst) return <span className="wlogo wlogo-text" aria-hidden="true" style={{ ...box, background: inst.color, color: inst.textColor ?? '#fff', fontSize: Math.max(8, size * (inst.text.length > 4 ? 0.22 : 0.32)) }}>{inst.text}</span>;
  return <span className="wlogo wlogo-kind" aria-hidden="true" style={{ ...box, fontSize: size * 0.46 }}>{emoji ?? KIND_EMOJI[kind]}</span>;
}

/** Big "Rp 57,000": small muted currency, large figure (oyenza hero amount). */
export function BigMoney({ value, sign }: { value: number; sign?: boolean }) {
  const { lang } = useT();
  const hide = useStore((s) => s.settings.hideAmounts);
  const currency = useSpace()?.currency ?? 'IDR';
  const txt = formatMoney(Math.abs(value), currency, lang, hide);
  const m = txt.match(/^(\D*?)\s*([\d•].*)$/);
  const neg = sign !== false && value < 0 ? '−' : '';
  return <div className="big-amount money">{m ? <><span className="cur">{m[1]}</span><span className="num">{neg}{m[2]}</span></> : <span className="num">{neg}{txt}</span>}</div>;
}

// Active-space data (§8.2).
export function useActive() {
  const space = useSpace();
  const s = useStore();
  return useMemo(() => {
    const sid = space?.id;
    const wallets = scoped(s.wallets, sid).filter((w) => !w.archived);
    return {
      space, currency: space?.currency ?? 'IDR', mode: space?.trackingMode ?? 'cashflow',
      wallets, allWallets: scoped(s.wallets, sid), categories: scoped(s.categories, sid), transactions: scoped(s.transactions, sid),
      recurring: scoped(s.recurring, sid), subscriptions: scoped(s.subscriptions, sid), accounts: scoped(s.wealthAccounts, sid),
      snapshots: scoped(s.wealthSnapshots, sid), receivables: scoped(s.receivables, sid), debts: scoped(s.debts, sid), imports: scoped(s.imports, sid),
      settings: s.settings,
    };
  }, [space, s.wallets, s.categories, s.transactions, s.recurring, s.subscriptions, s.wealthAccounts, s.wealthSnapshots, s.receivables, s.debts, s.imports, s.settings]);
}

export function useCategoryLook() {
  const { t } = useT();
  const cats = useStore((s) => s.categories);
  return useMemo(() => {
    const m = new Map(cats.map((c) => [c.id, c]));
    return (id?: string): { name: string; emoji: string; color: string; cat?: Category } => {
      if (id === 'other') return { name: t('common.other'), emoji: '🧩', color: 'var(--muted)' };
      const c = id ? m.get(id) : undefined;
      return c ? { name: c.name, emoji: c.emoji, color: c.color, cat: c } : { name: t('common.uncategorized'), emoji: '🏷️', color: 'var(--muted)' };
    };
  }, [cats, t]);
}

export function useWalletName() {
  const ws = useStore((s) => s.wallets);
  return useMemo(() => { const m = new Map<string, Wallet>(ws.map((w) => [w.id, w])); return (id?: string) => (id ? m.get(id)?.name ?? '—' : '—'); }, [ws]);
}

export function Money({ value, sign, short, className }: { value: number; sign?: boolean; short?: boolean; className?: string }) {
  const { lang } = useT();
  const hide = useStore((s) => s.settings.hideAmounts);
  const currency = useSpace()?.currency ?? 'IDR';
  const txt = short && !hide ? currencySymbol(currency) + formatShort(Math.abs(value), lang) : formatMoney(Math.abs(value), currency, lang, hide); // oyenza: "Rp114k"
  const prefix = sign && value !== 0 ? (value > 0 ? '+' : '−') : !sign && value < 0 && !short ? '−' : '';
  return <span className={`money ${className ?? ''}`}>{prefix}{txt}</span>;
}

export const Card = ({ children, className, onClick }: { children: ReactNode; className?: string; onClick?: () => void }) =>
  <section className={`card ${className ?? ''} ${onClick ? 'tappable' : ''}`} onClick={onClick}>{children}</section>;

export const SectionTitle = ({ children, right }: { children: ReactNode; right?: ReactNode }) =>
  <div className="section-title"><h3>{children}</h3>{right}</div>;

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => <button key={o.value} role="tab" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

export function Stepper({ label, onPrev, onNext }: { label: string; onPrev: () => void; onNext?: () => void }) {
  const { t } = useT();
  return (
    <div className="stepper">
      <button aria-label={t('reports.prev')} onClick={onPrev}>‹</button>
      <strong>{label}</strong>
      <button aria-label={t('reports.next')} disabled={!onNext} onClick={onNext}>›</button>
    </div>
  );
}

export function Empty({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return <div className="empty"><Choppy pose="sleep" size={112} className="empty-choppy" /><h4>{title}</h4>{body && <p>{body}</p>}{action}</div>;
}

export function Bar({ value, max, color }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return <div className="bar"><div style={{ width: `${pct}%`, background: color ?? 'var(--chart)' }} /></div>;
}

export function Modal({ title, onClose, onBack, children, className }: { title: string; onClose: () => void; onBack?: () => void; children: ReactNode; className?: string }) {
  const { t } = useT();
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal ${className ?? ''}`} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          {onBack && <button className="ghost modal-back" onClick={onBack} aria-label={t('common.back')}>‹</button>}
          <h3>{title}</h3>
          {!onBack && <button className="ghost" onClick={onClose} aria-label={t('common.close')}>✕</button>}
        </div>
        {children}
      </div>
    </div>
  );
}

// Toasts (with optional undo, TX-4)
interface Toast { id: number; text: string; action?: { label: string; run: () => void } }
export const useToasts = create<{ items: Toast[] }>(() => ({ items: [] }));
let toastId = 0;
export function toast(text: string, action?: Toast['action'], ms = 5000) {
  const id = ++toastId;
  useToasts.setState((s) => ({ items: [...s.items, { id, text, action }] }));
  setTimeout(() => useToasts.setState((s) => ({ items: s.items.filter((x) => x.id !== id) })), ms);
}
export function Toasts() {
  const items = useToasts((s) => s.items);
  return (
    <div className="toasts" aria-live="polite">
      {items.map((x) => (
        <div key={x.id} className="toast">
          <span>{x.text}</span>
          {x.action && <button onClick={() => { x.action!.run(); useToasts.setState((s) => ({ items: s.items.filter((y) => y.id !== x.id) })); }}>{x.action.label}</button>}
        </div>
      ))}
    </div>
  );
}

// ---- Tiny SVG charts ----
export function Bars({ values, labels, highlight, height = 120, color = 'var(--chart)' }: { values: number[]; labels?: string[]; highlight?: number; height?: number; color?: string }) {
  const max = Math.max(1, ...values); const w = 100 / Math.max(1, values.length);
  return (
    <svg className="chart" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" role="img">
      {values.map((v, i) => {
        const h = (v / max) * (height - 4);
        return <rect key={i} x={i * w + w * 0.15} y={height - h} width={w * 0.7} height={Math.max(0, h)} rx={0.8} fill={color} opacity={highlight === undefined || highlight === i ? 1 : 0.45}><title>{labels?.[i]}</title></rect>;
      })}
    </svg>
  );
}

export function Line({ series, compare, height = 120 }: { series: number[]; compare?: number[]; height?: number }) {
  const all = [...series, ...(compare ?? [])];
  const max = Math.max(1, ...all); const min = Math.min(0, ...all);
  const n = Math.max(series.length, compare?.length ?? 0, 2);
  const pt = (v: number, i: number) => `${(i / (n - 1)) * 100},${height - 4 - ((v - min) / (max - min || 1)) * (height - 8)}`;
  return (
    <svg className="chart" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" role="img">
      {compare && <polyline points={compare.map(pt).join(' ')} fill="none" stroke="var(--chart-compare)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
      <polyline points={series.map(pt).join(' ')} fill="none" stroke="var(--chart)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Donut({ parts, selected, onSelect }: { parts: Array<{ key: string; value: number; color: string }>; selected?: string; onSelect?: (k: string) => void }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  let acc = 0; const R = 40; const C = 2 * Math.PI * R;
  return (
    <svg className="donut" viewBox="0 0 100 100" role="img">
      {parts.map((p) => {
        const len = (p.value / total) * C; const off = acc; acc += len;
        return <circle key={p.key} cx={50} cy={50} r={R} fill="none" stroke={p.color} strokeWidth={selected === p.key ? 16 : 12}
          strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} transform="rotate(-90 50 50)" style={{ cursor: onSelect ? 'pointer' : undefined }} onClick={() => onSelect?.(p.key)} />;
      })}
    </svg>
  );
}

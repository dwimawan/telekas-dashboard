// Settings building blocks recovered from oyenza (CLONE_SPEC §10.4): Sheet (desktop dialog / phone sheet), Section, Panel,
// ListRow, ChoiceList, RadioRow and the icon Dialog. Navigation helpers keep the settings stack on top of the page it was
// opened from (state.bg) and count how deep it is (state.depth) so "close flow" can pop all of it.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useNavigationType, type Location } from 'react-router-dom';
import { useT } from '../lib/i18n';
import { closeFlowTarget, closeSheetTarget, isSettingsPath } from '../lib/settingsModel';
import { Icon, type IconName } from './icons';
import { Overlay } from './pickers';

export interface SettingsNavState { bg?: Location; depth?: number }
const historyIdx = () => (window.history.state as { idx?: number } | null)?.idx ?? 0;

export function useSettingsNav() {
  const nav = useNavigate();
  const loc = useLocation();
  const st = (loc.state as SettingsNavState | null) ?? {};
  const inside = isSettingsPath(loc.pathname);
  /** Push a settings sheet. From outside settings it remembers the page underneath; inside, it keeps that page. */
  const push = (to: string) => nav(to, { state: inside ? { bg: st.bg, depth: (st.depth ?? 1) + 1 } : { bg: st.bg ?? loc, depth: 1 } satisfies SettingsNavState });
  /** ST-2 closeSheet: back one sheet, or Home when the sheet was opened by a direct link. */
  const closeSheet = () => { const tgt = closeSheetTarget(historyIdx()); if (tgt === '/') nav('/', { replace: true }); else nav(tgt); };
  /** useCloseFlow: leave settings entirely, back to the page it was opened from. */
  const closeFlow = () => { const tgt = st.bg ? closeFlowTarget(historyIdx(), st.depth ?? 1) : '/'; if (tgt === '/') nav('/', { replace: true }); else nav(tgt); };
  return { push, closeSheet, closeFlow };
}

// Back to a sheet restores where its list was scrolled (oyenza keeps the stack mounted); a fresh push starts at the top.
const scrollMemo = new Map<string, number>();

export function Sheet({ title, back, onClose, footer, children }: { title: string; back?: boolean; onClose?: () => void; footer?: ReactNode; children: ReactNode }) {
  const { t } = useT();
  const { closeSheet } = useSettingsNav();
  const close = onClose ?? closeSheet;
  const body = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const pop = useNavigationType() === 'POP';
  // Each settings route mounts its own Sheet. The enter animation belongs to opening settings only: when a sheet replaces
  // one already on screen (read during render, before the old one leaves the DOM), replaying it flashes the page behind.
  const [swap] = useState(() => !!document.querySelector('.st-backdrop'));
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = pop ? scrollMemo.get(pathname) ?? 0 : 0;
  }, [pathname, pop]);
  useEffect(() => { const el = body.current; return () => { if (el) scrollMemo.set(pathname, el.scrollTop); }; }, [pathname]);
  return (
    // Desktop: backdrop click = closeSheet (one step back). Escape does nothing here; only option sheets and dialogs close on it.
    <div className={`st-backdrop ${swap ? 'st-swap' : ''}`} onClick={close}>
      <div className="st-dialog" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="st-grabber" aria-hidden="true" />
        <header className="st-head">
          {back ? (
            <>
              <button type="button" className="st-iconbtn" aria-label={t('common.back')} onClick={closeSheet}><Icon name="chevLeft" /></button>
              <h2>{title}</h2>
            </>
          ) : (
            <>
              <h2 className="st-title-close">{title}</h2>
              <button type="button" className="st-iconbtn" aria-label={t('common.close')} onClick={close}><Icon name="close" /></button>
            </>
          )}
        </header>
        <div ref={body} className="st-body">{children}</div>
        {footer && <div className="st-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Section({ title, children }: { title?: string; children: ReactNode }) {
  return <section className="st-section">{title && <h3 className="st-section-title">{title}</h3>}<div className="st-section-body">{children}</div></section>;
}

export const Panel = ({ children, className }: { children: ReactNode; className?: string }) => <div className={`st-panel ${className ?? ''}`}>{children}</div>;

export interface ListRowProps {
  icon?: IconName; leading?: ReactNode; label: string; sub?: string; detail?: string; dot?: string; danger?: boolean;
  onPress?: () => void; switchValue?: boolean; onSwitch?: (v: boolean) => void;
}
/** One row: icon, label (+ sub), right-hand detail with optional status dot, then a chevron when it opens something or a
 *  switch. A switch row is not itself pressable. */
export function ListRow({ icon, leading, label, sub, detail, dot, danger, onPress, switchValue, onSwitch }: ListRowProps) {
  const isSwitch = onSwitch !== undefined;
  const inner = (
    <>
      {leading ?? (icon && <Icon name={icon} className="st-row-ico" />)}
      <span className="st-row-text"><span className="st-row-label">{label}</span>{sub && <small>{sub}</small>}</span>
      {detail && <span className="st-row-detail">{dot && <i className="st-dot" style={{ background: dot }} />}{detail}</span>}
      {isSwitch
        ? <input type="checkbox" role="switch" className="st-switch" aria-label={label} checked={!!switchValue} onChange={(e) => onSwitch(e.target.checked)} />
        : onPress && <Icon name="chev" className="st-row-chev" />}
    </>
  );
  if (!onPress || isSwitch) return <div className={`st-row ${danger ? 'danger' : ''}`}>{inner}</div>;
  return <button type="button" className={`st-row tap ${danger ? 'danger' : ''}`} onClick={onPress}>{inner}</button>;
}

export const CheckCircle = ({ on }: { on: boolean }) => <span className={`st-check ${on ? 'on' : ''}`} aria-hidden="true">{on && <Icon name="check" />}</span>;

export interface Choice<K extends string> { key: K; title: string; body?: string; icon?: IconName; lead?: ReactNode }
/** Big-tile choice list (language, tracking mode, currency): tapping only moves the draft; the sheet footer saves. */
export function ChoiceList<K extends string>({ options, value, onChange, label, disabled }: { options: Array<Choice<K>>; value: K; onChange: (k: K) => void; label: string; disabled?: boolean }) {
  return (
    <div className="st-panel" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" role="radio" aria-checked={o.key === value} disabled={disabled} className="st-choice" onClick={() => onChange(o.key)}>
          {o.lead ?? (o.icon && <span className="st-choice-ico"><Icon name={o.icon} /></span>)}
          <span className="st-row-text"><span className="st-choice-title">{o.title}</span>{o.body && <small>{o.body}</small>}</span>
          <CheckCircle on={o.key === value} />
        </button>
      ))}
    </div>
  );
}

/** Radio row used by the budget-period list: tap commits right away. */
export const RadioRow = ({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) => (
  <button type="button" role="radio" aria-checked={on} className="st-radio-row" onClick={onPress}><span className="qa-radio" aria-hidden="true" />{label}</button>
);

export interface DialogAction { label: string; variant?: 'primary' | 'secondary'; onPress?: () => void; stay?: boolean }
/** oyenza Dialog: icon tile, title, body, optional bullets, stacked buttons. A button closes the dialog first, then runs. */
export function InfoDialog({ open, onClose, icon, title, body, bullets, actions }: { open: boolean; onClose: () => void; icon?: IconName; title: string; body?: string; bullets?: string[]; actions: DialogAction[] }) {
  if (!open) return null;
  return (
    <Overlay onClose={onClose} className="st-dlg" role="alertdialog" label={title}>
      {icon && <span className="st-dlg-ico"><Icon name={icon} /></span>}
      <h3 className="st-dlg-title">{title}</h3>
      {body && <p className="st-dlg-body">{body}</p>}
      {bullets && bullets.length > 0 && <ul className="st-dlg-bullets">{bullets.map((b) => <li key={b}>{b}</li>)}</ul>}
      <div className="st-dlg-actions">
        {actions.map((a, i) => (
          <button key={a.label} type="button" data-autofocus={i === 0 || undefined} className={a.variant === 'secondary' ? 'st-btn secondary' : 'st-btn'}
            onClick={() => { if (!a.stay) onClose(); a.onPress?.(); }}>{a.label}</button>
        ))}
      </div>
    </Overlay>
  );
}

export const SaveButton = ({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) =>
  <button type="button" className="st-btn wide" disabled={disabled} onClick={onPress}>{label}</button>;

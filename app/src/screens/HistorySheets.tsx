// Phone sheets of History (observed on oyenza.app /history at 430px): period, filter and recurring transactions.
import { useState } from 'react';
import { format } from 'date-fns';
import { id as idLocale } from 'date-fns/locale';
import { RANGE_KEYS, type RangeKey, type TxType } from '../lib/core';
import { SOURCE_GROUPS, resumeDate } from '../lib/history';
import { useT } from '../lib/i18n';
import { useStore, type Recurring } from '../store/store';
import { Modal, Money, tint, useActive, useCategoryLook } from '../components/ui';
import { DateField } from '../components/pickers';
import { Icon } from '../components/icons';
import { openQuickAdd } from './QuickAdd';

export function PeriodSheet({ value, from, to, onFrom, onTo, onPick, onApplyDates, onClose }: {
  value: RangeKey | 'custom'; from: string; to: string; onFrom: (v: string) => void; onTo: (v: string) => void;
  onPick: (k: RangeKey) => void; onApplyDates: () => void; onClose: () => void;
}) {
  const { t } = useT();
  const [picking, setPicking] = useState(value === 'custom');
  const row = (key: string, label: string, on: boolean, press: () => void) => (
    <button key={key} type="button" role="radio" aria-checked={on} className="st-radio-row" onClick={press}><span className="qa-radio" />{label}</button>
  );
  return (
    <Modal title={t('history.period')} onClose={onClose} className="sheet">
      <div className="st-panel" role="radiogroup" aria-label={t('history.period')}>
        {RANGE_KEYS.map((k) => row(k, t(`range.${k}`), !picking && value === k, () => { onPick(k); onClose(); }))}
        {row('custom', t('history.pickDates'), picking, () => setPicking(true))}
      </div>
      {picking && (
        <div className="hs-dates">
          <label>{t('history.from')}<DateField label={t('history.from')} value={from} onChange={onFrom} /></label>
          <label>{t('history.to')}<DateField label={t('history.to')} value={to} min={from || undefined} onChange={onTo} /></label>
          <button type="button" className="st-btn" disabled={!from || !to || to < from} onClick={() => { onApplyDates(); onClose(); }}>{t('history.apply')}</button>
        </div>
      )}
    </Modal>
  );
}

export interface Filters<S extends string> { cats: Set<string>; wallets: Set<string>; sources: Set<string>; type: 'all' | TxType; sort: S }

// Choices are a draft until Apply, as on oyenza.
export function FilterSheet<S extends string>({ initial, sorts, onApply, onClear, onClose }: {
  initial: Filters<S>; sorts: readonly S[]; onApply: (f: Filters<S>) => void; onClear: () => void; onClose: () => void;
}) {
  const { t } = useT();
  const a = useActive();
  const [draft, setDraft] = useState(initial);
  const flip = (field: 'cats' | 'wallets' | 'sources', id: string) => setDraft((d) => {
    const next = new Set(d[field]); if (next.has(id)) next.delete(id); else next.add(id);
    return { ...d, [field]: next };
  });
  const chip = (key: string, label: string, on: boolean, press: () => void) => (
    <button key={key} type="button" aria-pressed={on} className={`h-chip ${on ? 'on' : ''}`} onClick={press}>{label}</button>
  );
  const section = (title: string, chips: React.ReactNode) => (<><p className="hs-title">{title}</p><div className="hs-chips">{chips}</div></>);
  return (
    <Modal title={t('history.filter')} onClose={onClose} className="sheet">
      {/* Only cash-flow spaces have more than one kind of entry to tell apart. */}
      {a.mode === 'cashflow' && section(t('history.type'), (['all', 'expense', 'income', 'transfer', 'adjustment'] as const).map((x) =>
        chip(x, x === 'all' ? t('common.all') : t(`tx.${x}`), draft.type === x, () => setDraft((d) => ({ ...d, type: x })))))}
      {section(t('history.categories'), a.categories.filter((c) => c.kind === 'expense' || a.mode === 'cashflow').map((c) =>
        chip(c.id, `${c.emoji} ${c.name}`, draft.cats.has(c.id), () => flip('cats', c.id))))}
      {section(t('history.wallet'), a.wallets.map((w) => chip(w.id, w.name, draft.wallets.has(w.id), () => flip('wallets', w.id))))}
      {section(t('history.source'), SOURCE_GROUPS.map((s) => chip(s, t(`source.${s}`), draft.sources.has(s), () => flip('sources', s))))}
      {section(t('history.sort'), sorts.map((s) => chip(s, t(`sort.${s}` as 'sort.newest'), draft.sort === s, () => setDraft((d) => ({ ...d, sort: s })))))}
      <div className="hs-foot">
        <button type="button" className="st-btn secondary" onClick={() => { onClear(); onClose(); }}>{t('history.clearAll')}</button>
        <button type="button" className="st-btn" onClick={() => { onApply(draft); onClose(); }}>{t('history.apply')}</button>
      </div>
    </Modal>
  );
}

export function RecurringSheet({ onClose }: { onClose: () => void }) {
  const { t, lang } = useT();
  const a = useActive();
  const look = useCategoryLook();
  const update = useStore((s) => s.updateRecurring);
  const rules = [...a.recurring].sort((x, y) => Number(y.active) - Number(x.active) || x.nextDate.localeCompare(y.nextDate));
  const toggle = (r: Recurring) => update(r.id, r.active ? { active: false } : { active: true, nextDate: resumeDate(r.nextDate, r.frequency) });
  return (
    <Modal title={t('rec.title')} onClose={onClose} className="sheet">
      {rules.length ? (
        <div className="st-panel">
          {rules.map((r) => {
            const l = look(r.categoryId);
            return (
              <div key={r.id} className="hs-rec">
                <span className="emoji" style={tint('color' in l ? l.color : undefined)}>{l.emoji}</span>
                <div className="grow">
                  <div className="hs-rec-title">{r.title || l.name}</div>
                  <div className="hs-rec-meta">{r.type === 'expense' ? '- ' : r.type === 'income' ? '+ ' : ''}<Money value={r.amount} /> · {t(`freq.${r.frequency}`)}</div>
                  <div className="hs-rec-next">{r.active ? t('rec.next', { d: format(new Date(r.nextDate), 'EEE, d MMM yyyy', { locale: lang === 'id' ? idLocale : undefined }) }) : t('rec.paused')}</div>
                </div>
                <input type="checkbox" role="switch" className="switch" checked={r.active} onChange={() => toggle(r)} aria-label={r.title || l.name} />
              </div>
            );
          })}
        </div>
      ) : <p className="muted">{t('rec.empty')}</p>}
      <div className="hs-foot">
        <button type="button" className="st-btn" onClick={() => { onClose(); openQuickAdd({ kind: 'manual', recurring: true }); }}><Icon name="plus" />{t('rec.add')}</button>
      </div>
    </Modal>
  );
}

// Transactions: History (§7.2) and add/edit form.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useOpenTx } from './TxDetail';
import { addDays, format } from 'date-fns';
import { dayKey, formatMoney, parseAmountInput, parseDay, rangeFor, type RangeKey, type Range, type TxType, inRange } from '../lib/core';
import { useT } from '../lib/i18n';
import { useStore, type Transaction } from '../store/store';
import { Card, Empty, Money, Segmented, tint, toast, useActive, useCategoryLook, useWalletName } from '../components/ui';
import { exportCsv } from '../lib/insights';
import { openAdd } from './QuickAdd';
import { DateField, Select } from '../components/pickers';
import { Icon } from '../components/icons';
import { sourceGroup } from '../lib/history';
import { FilterSheet, PeriodSheet, RecurringSheet } from './HistorySheets';

export function TxRow({ tx, selectable, selected, onToggle }: { tx: Transaction; selectable?: boolean; selected?: boolean; onToggle?: () => void }) {
  const look = useCategoryLook(); const walletName = useWalletName(); const openTx = useOpenTx(); const { t } = useT();
  const l = tx.type === 'transfer' ? { emoji: '🔁', name: t('tx.transfer') } : tx.type === 'adjustment' ? { emoji: '⚖️', name: t('tx.adjustment') } : look(tx.categoryId);
  const sub = tx.type === 'transfer' ? `${walletName(tx.walletId)} → ${walletName(tx.toWalletId)}` : [tx.title && 'name' in l && tx.type !== 'adjustment' ? l.name : null, walletName(tx.walletId), tx.note].filter(Boolean).join(' · ');
  const signed = tx.type === 'expense' ? -tx.amount : tx.type === 'transfer' ? 0 : tx.amount;
  return (
    <div className={`tx-row ${selected ? 'selected' : ''}`} onClick={() => (selectable ? onToggle?.() : openTx(tx.id))} role="button" tabIndex={0}>
      {selectable && <input type="checkbox" checked={!!selected} readOnly aria-label={t('tx.select')} />}
      <span className="emoji" style={tint('color' in l ? l.color : undefined)}>{l.emoji}</span>
      <div className="grow"><div className="title">{tx.title || l.name}{tx.recurringId && <span className="tx-rec" aria-label="recurring"> ⟳</span>}</div>
        <div className="muted small tx-sub">{sub}</div><div className="tx-time">{format(new Date(tx.date), 'HH:mm')}</div></div>
      <div className="tx-col tx-cat">{tx.type === 'transfer' || tx.type === 'adjustment' ? l.name : 'name' in l ? l.name : ''}</div>
      <div className="tx-col tx-wal">{tx.type === 'transfer' ? `${walletName(tx.walletId)} → ${walletName(tx.toWalletId)}` : walletName(tx.walletId)}</div>
      <div className={`amount ${tx.type}`}>{tx.type === 'transfer' ? <Money value={tx.amount} /> : <Money value={signed} sign />}</div>
    </div>
  );
}

// HI-4: group by local day with expense and income totals.
export function DayGroups({ txs, selectable, selected, onToggle, keepOrder }: { txs: Transaction[]; selectable?: boolean; selected?: Set<string>; onToggle?: (id: string) => void; keepOrder?: boolean }) {
  const { t } = useT();
  const groups = useMemo(() => {
    const m = new Map<string, Transaction[]>();
    for (const x of txs) { const k = dayKey(x.date); m.set(k, [...(m.get(k) ?? []), x]); }
    const g = [...m.entries()];
    return keepOrder ? g : g.sort((a, b) => b[0].localeCompare(a[0]));
  }, [txs, keepOrder]);
  const today = dayKey(new Date()); const yesterday = dayKey(addDays(new Date(), -1));
  const label = (day: string) => (day === today ? t('range.today') : day === yesterday ? t('history.yesterday') : format(parseDay(day), 'EEE, d MMM yyyy'));
  return (
    <div className="day-groups">
      {groups.map(([day, list]) => {
        const exp = list.filter((x) => x.type === 'expense').reduce((s, x) => s + x.amount, 0);
        const inc = list.filter((x) => x.type === 'income').reduce((s, x) => s + x.amount, 0);
        return (
          <Card key={day} className="day">
            <div className="day-head"><strong>{label(day)}</strong><span className="muted small">{exp > 0 && <Money value={-exp} sign />}{inc > 0 && <> · <Money value={inc} sign /></>}</span></div>
            {(keepOrder ? list : list.sort((a, b) => b.date.localeCompare(a.date))).map((x) => <TxRow key={x.id} tx={x} selectable={selectable} selected={selected?.has(x.id)} onToggle={() => onToggle?.(x.id)} />)}
          </Card>
        );
      })}
    </div>
  );
}

type TypeFilter = 'all' | TxType;
type SortKey = 'newest' | 'oldest' | 'largest' | 'smallest';
const SORT_KEYS: readonly SortKey[] = ['newest', 'oldest', 'largest', 'smallest'];
const RANGE_CHIPS: RangeKey[] = ['period', 'last30', 'last90', 'year', 'all'];
const SEARCH_ICON = 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4';
const Ico = ({ d }: { d: string }) => <svg className="h-ico" viewBox="0 0 24 24" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>;

// History (oyenza /history). Wide: title + summary, Select / Export / Add, search + range chips, type and filter chips, sort, day groups.
// Phone: Recurring / Select, title, search, Period and Filter chips that open sheets, summary, day groups.
export default function History() {
  const { t } = useT();
  const a = useActive();
  const look = useCategoryLook(); const walletName = useWalletName();
  const del = useStore((s) => s.deleteTransactions);
  const [params, setParams] = useSearchParams();
  const [rangeKey, setRangeKey] = useState<RangeKey | 'custom'>('period');
  const [custom, setCustom] = useState<Range | null>(null);
  const [cats, setCats] = useState<Set<string>>(new Set());
  const [wallets, setWallets] = useState<Set<string>>(new Set());
  const [type, setType] = useState<TypeFilter>('all');
  const [recurringOnly, setRecurringOnly] = useState(false);
  const [sources, setSources] = useState<Set<string>>(new Set());
  const [sheet, setSheet] = useState<'period' | 'filter' | 'recurring' | null>(null);
  const [sort, setSort] = useState<SortKey>('newest');
  const [panel, setPanel] = useState<'cats' | 'wallets' | 'dates' | null>(null);
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // URL params are consumed once, then cleared.
  useEffect(() => {
    const category = params.get('category'); const f = params.get('from'); const tt = params.get('to');
    if (!category && !f) return;
    if (category !== null) setCats(new Set([category]));
    if (f && tt) { setCustom({ start: parseDay(f), end: addDays(parseDay(tt), 1) }); setRangeKey('custom'); }
    setParams({}, { replace: true });
  }, [params, setParams]);

  const range = rangeKey === 'custom' && custom ? custom : rangeFor(rangeKey === 'custom' ? 'period' : rangeKey, a.settings.budgetStartDay);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = a.transactions.filter((x) => {
      if (!inRange(x.date, range)) return false;
      if (type !== 'all' && x.type !== type) return false;
      if (recurringOnly && !x.recurringId) return false;
      if (sources.size && !sources.has(sourceGroup(x.source) ?? '')) return false;
      if (cats.size && !cats.has(x.categoryId ?? '')) return false;
      if (wallets.size && !wallets.has(x.walletId) && !(x.toWalletId && wallets.has(x.toWalletId))) return false; // HI-1
      if (!needle) return true;
      return [x.title, x.note, look(x.categoryId).name, walletName(x.walletId), String(x.amount)].some((f) => f?.toLowerCase().includes(needle)); // HI-2
    });
    const by: Record<SortKey, (x: Transaction, y: Transaction) => number> = {
      newest: (x, y) => y.date.localeCompare(x.date), oldest: (x, y) => x.date.localeCompare(y.date),
      largest: (x, y) => y.amount - x.amount, smallest: (x, y) => x.amount - y.amount,
    };
    return out.sort(by[sort]);
  }, [a.transactions, range, type, recurringOnly, sources, cats, wallets, q, sort, look, walletName]);

  const out = list.filter((x) => x.type === 'expense').reduce((s, x) => s + x.amount, 0);
  const inc = list.filter((x) => x.type === 'income').reduce((s, x) => s + x.amount, 0);
  const toggle = (setFn: (s: Set<string>) => void, s: Set<string>, id: string) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); setFn(n); };
  const bulkDelete = () => {
    const ids = [...selected]; const undo = del(ids);
    setSelected(new Set()); setSelecting(false);
    toast(t('tx.deleted', { n: ids.length }), { label: t('common.undo'), run: undo });
  };
  const download = () => {
    const csv = exportCsv(list, { currency: a.currency, categoryName: (id) => look(id).name, walletName });
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const el = document.createElement('a'); el.href = url; el.download = `transactions-${dayKey(new Date())}.csv`; el.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const applyDates = () => {
    if (!from || !to || to < from) return;
    setCustom({ start: parseDay(from), end: addDays(parseDay(to), 1) }); setRangeKey('custom'); setPanel(null);
  };
  const types: TypeFilter[] = ['all', 'expense', 'income', 'transfer', 'adjustment'];
  const typeLabel = (x: TypeFilter) => (x === 'all' ? t('common.all') : t(`tx.${x}`));
  const filtered = cats.size > 0 || wallets.size > 0 || q || type !== 'all' || recurringOnly || sources.size > 0;
  const clearFilters = () => { setCats(new Set()); setWallets(new Set()); setSources(new Set()); setQ(''); setType('all'); setRecurringOnly(false); };
  const activeFilters = [cats.size, wallets.size, sources.size, type !== 'all', recurringOnly].filter(Boolean).length;
  const rangeLabel = rangeKey === 'custom' && custom ? `${format(custom.start, 'd MMM')} – ${format(addDays(custom.end, -1), 'd MMM')}` : t(`range.${rangeKey === 'custom' ? 'period' : rangeKey}`);
  const summary = <>{t('history.summary', { n: list.length, out: formatMoney(out, a.currency, a.settings.language) })}
    {a.mode === 'cashflow' && inc > 0 && <> · {t('history.in', { v: formatMoney(inc, a.currency, a.settings.language) })}</>}</>;
  const toggleSelecting = () => { setSelecting(!selecting); setSelected(new Set()); };

  return (
    <div className="screen history">
      <div className="hm-head">
        <h1 className="page-title">{t('tab.history')}</h1>
        <div className="hm-actions">
          <button type="button" className="hm-round" onClick={() => setSheet('recurring')} aria-label={t('rec.title')}><Icon name="repeat" /></button>
          <button type="button" className="hm-pill" onClick={toggleSelecting}>{selecting ? t('common.cancel') : t('tx.select')}</button>
        </div>
      </div>

      <div className="page-head h-head h-wide">
        <div>
          <h1 className="page-title">{t('history.title')}</h1>
          <p className="h-sum">{summary}</p>
        </div>
        <div className="h-actions">
          <button className="soft-btn" onClick={toggleSelecting}>{selecting ? t('common.cancel') : t('tx.select')}</button>
          <button className="soft-btn" onClick={download} disabled={!list.length}>{t('history.exportCsv')}</button>
          <button className="soft-btn h-add" onClick={() => openAdd()}>＋ {t('nav.addTx')}</button>
        </div>
      </div>

      <div className="h-row">
        <label className="h-search"><Ico d={SEARCH_ICON} />
          <input type="search" placeholder={t('common.search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('common.search')} />
        </label>
        <div className="h-wide-chips">
        {RANGE_CHIPS.map((k) => <button key={k} className={`h-chip ${rangeKey === k ? 'on' : ''}`} onClick={() => setRangeKey(k)}>{t(`range.${k}`)}</button>)}
        <button className={`h-chip ${rangeKey === 'custom' ? 'on' : ''}`} onClick={() => setPanel(panel === 'dates' ? null : 'dates')}>
          {rangeKey === 'custom' && custom ? rangeLabel : t('history.pickDates')}
        </button>
        </div>
      </div>

      <div className="hm-chips">
        <button type="button" className="h-chip" onClick={() => setSheet('period')}><Icon name="calendar" />{rangeLabel}</button>
        <button type="button" className="h-chip" onClick={() => setSheet('filter')}><Icon name="sliders" />{t('history.filter')}{activeFilters ? ` · ${activeFilters}` : ''}</button>
      </div>
      <p className="hm-sum">{summary}</p>

      <div className="h-row h-wide">
        {types.map((x) => <button key={x} className={`h-chip ${type === x ? 'on' : ''}`} onClick={() => setType(x)}>{typeLabel(x)}</button>)}
        <button className={`h-chip ${cats.size ? 'on' : ''}`} onClick={() => setPanel(panel === 'cats' ? null : 'cats')}>{t('history.categories')}{cats.size ? ` · ${cats.size}` : ''} ▾</button>
        <button className={`h-chip ${wallets.size ? 'on' : ''}`} onClick={() => setPanel(panel === 'wallets' ? null : 'wallets')}>{t('history.wallet')}{wallets.size ? ` · ${wallets.size}` : ''} ▾</button>
        <button className={`h-chip ${recurringOnly ? 'on' : ''}`} onClick={() => setRecurringOnly(!recurringOnly)}>⟳ {t('history.recurring')}</button>
        {filtered && <button className="h-chip ghost" onClick={clearFilters}>{t('history.clear')}</button>}
      </div>

      {panel === 'cats' && (
        <div className="h-panel h-wide">{a.categories.filter((c) => c.kind === 'expense' || a.mode === 'cashflow').map((c) => (
          <button key={c.id} className={`h-chip ${cats.has(c.id) ? 'on' : ''}`} onClick={() => toggle(setCats, cats, c.id)}>{c.emoji} {c.name}</button>))}</div>
      )}
      {panel === 'wallets' && (
        <div className="h-panel h-wide">{a.wallets.map((w) => (
          <button key={w.id} className={`h-chip ${wallets.has(w.id) ? 'on' : ''}`} onClick={() => toggle(setWallets, wallets, w.id)}>{w.emoji} {w.name}</button>))}</div>
      )}
      {panel === 'dates' && (
        <div className="h-panel h-dates h-wide">
          <label>{t('history.from')}<DateField label={t('history.from')} value={from} onChange={setFrom} /></label>
          <label>{t('history.to')}<DateField label={t('history.to')} value={to} min={from || undefined} onChange={setTo} /></label>
          <button className="h-chip on" onClick={applyDates} disabled={!from || !to || to < from}>{t('history.apply')}</button>
        </div>
      )}

      <div className="h-sort h-wide">
        <Select<SortKey> label={t('history.sort')} value={sort} onChange={setSort} options={SORT_KEYS.map((k) => ({ key: k, label: t(`sort.${k}`) }))} />
      </div>

      {selecting && selected.size > 0 && (
        <div className="selection-bar"><span>{t('tx.selected', { n: selected.size })}</span><button className="danger" onClick={bulkDelete}>{t('common.delete')}</button></div>
      )}
      {list.length
        ? <DayGroups txs={list} keepOrder={sort !== 'newest'} selectable={selecting} selected={selected} onToggle={(id) => toggle(setSelected, selected, id)} />
        : <Empty title={t('history.empty')} />}

      {sheet === 'period' && <PeriodSheet value={rangeKey} from={from} to={to} onFrom={setFrom} onTo={setTo} onPick={setRangeKey} onApplyDates={applyDates} onClose={() => setSheet(null)} />}
      {sheet === 'filter' && <FilterSheet initial={{ cats, wallets, sources, type, sort }} sorts={SORT_KEYS} onClear={() => { clearFilters(); setSort('newest'); }} onClose={() => setSheet(null)}
        onApply={(f) => { setCats(f.cats); setWallets(f.wallets); setSources(f.sources); setType(f.type); setSort(f.sort); setRecurringOnly(false); }} />}
      {sheet === 'recurring' && <RecurringSheet onClose={() => setSheet(null)} />}
    </div>
  );
}

const toLocalInput = (iso: string) => format(new Date(iso), "yyyy-MM-dd'T'HH:mm");

export function TxForm() {
  const { t } = useT();
  const { id } = useParams();
  const nav = useNavigate();
  const a = useActive();
  const store = useStore();
  const existing = id ? store.transactions.find((x) => x.id === id) : undefined;
  const [type, setType] = useState<TxType>(existing?.type ?? 'expense');
  const [amount, setAmount] = useState(existing ? String(existing.amount) : '');
  const [title, setTitle] = useState(existing?.title ?? '');
  const [categoryId, setCategoryId] = useState(existing?.categoryId ?? '');
  const [walletId, setWalletId] = useState(existing?.walletId ?? a.wallets.find((w) => w.favorite)?.id ?? a.wallets[0]?.id ?? '');
  const [toWalletId, setToWalletId] = useState(existing?.toWalletId ?? '');
  const [date, setDate] = useState(toLocalInput(existing?.date ?? new Date().toISOString()));
  const [note, setNote] = useState(existing?.note ?? '');

  const value = parseAmountInput(amount);
  const kindCats = a.categories.filter((c) => c.kind === (type === 'income' ? 'income' : 'expense'));
  const valid = value > 0 && walletId && (type !== 'transfer' || (toWalletId && toWalletId !== walletId));
  const types: TxType[] = a.mode === 'expense' ? ['expense'] : ['expense', 'income', 'transfer'];
  if (existing?.type === 'adjustment') types.push('adjustment');

  const save = () => {
    if (!valid) return;
    const payload = {
      type, amount: Math.abs(value), title: title.trim() || undefined, categoryId: type === 'transfer' || type === 'adjustment' ? undefined : categoryId || undefined,
      walletId, toWalletId: type === 'transfer' ? toWalletId : undefined, note: note.trim() || undefined, date: new Date(date).toISOString(),
    };
    if (existing) store.updateTransaction(existing.id, payload); else store.addTransaction(payload);
    nav(-1);
  };
  const remove = () => {
    if (!existing) return;
    const undo = store.deleteTransactions([existing.id]);
    toast(t('tx.deleted', { n: 1 }), { label: t('common.undo'), run: undo });
    nav(-1);
  };

  return (
    <div className="screen form">
      <h2>{existing ? t('tx.editTitle') : t('tx.new')}</h2>
      {types.length > 1 && <Segmented value={type} onChange={setType} options={types.map((x) => ({ value: x, label: t(`tx.${x}`) }))} />}
      <label>{t('tx.amount')}<input className="amount-input" inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" /></label>
      {value > 0 && <p className="muted small"><Money value={value} /></p>}
      <label>{t('tx.title')}<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      {type !== 'transfer' && type !== 'adjustment' && (
        <label>{t('tx.category')}
          <Select label={t('tx.category')} value={categoryId} onChange={setCategoryId}
            options={[{ key: '', label: t('common.uncategorized') }, ...kindCats.map((c) => ({ key: c.id, label: c.name, emoji: c.emoji }))]} />
        </label>
      )}
      <label>{t('tx.wallet')}
        <Select label={t('tx.wallet')} value={walletId} onChange={setWalletId} options={a.wallets.map((w) => ({ key: w.id, label: w.name, emoji: w.emoji }))} />
      </label>
      {type === 'transfer' && (
        <label>{t('tx.toWallet')}
          <Select label={t('tx.toWallet')} value={toWalletId} onChange={setToWalletId} options={a.wallets.filter((w) => w.id !== walletId).map((w) => ({ key: w.id, label: w.name, emoji: w.emoji }))} />
        </label>
      )}
      <label>{t('tx.date')}<DateField label={t('tx.date')} time value={date} onChange={setDate} /></label>
      <label>{t('tx.note')}<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="actions">
        {existing && <button className="danger" onClick={remove}>{t('common.delete')}</button>}
        <button className="ghost" onClick={() => nav(-1)}>{t('common.cancel')}</button>
        <button className="primary" disabled={!valid} onClick={save}>{t('common.save')}</button>
      </div>
    </div>
  );
}

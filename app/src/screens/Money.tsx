// Wallets / Spending sources (§7.4) and Wealth (§7.6).
import { Fragment, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Link } from 'react-router-dom';
import { dayKey, parseAmountInput, parseDay, walletBalance } from '../lib/core';
import { ACCOUNT_KINDS, ASSET_CLASSES, KIND_CLASS, isStale, netWorthBreakdown, wealthSeries, type AssetClass } from '../lib/insights';
import { useT, type TKey } from '../lib/i18n';
import { useStore, type AccountKind, type WalletType, type WealthAccount } from '../store/store';
import { AccountLogo, BigMoney, Empty, KIND_EMOJI, Line, Modal, Money, Segmented, Tpl, WalletLogo, useActive } from '../components/ui';
import { INSTITUTIONS, WALLET_INSTITUTIONS, institutionFor, type Institution } from '../lib/institutions';
import { DateField, Select } from '../components/pickers';

// Spending sources always live at /wallets; Wealth has its own /wealth entry under Features (as in oyenza).
export default function WalletsTab() {
  return <Wallets />;
}

function AddWalletModal({ onClose }: { onClose: () => void }) {
  const { t, lang } = useT();
  const addWallet = useStore((s) => s.addWallet);
  const a = useActive();
  const [name, setName] = useState(''); const [type, setType] = useState<WalletType>('bank'); const [opening, setOpening] = useState('');
  const save = () => { if (!name.trim()) return; addWallet({ name: name.trim(), type }, a.mode === 'expense' ? 0 : parseAmountInput(opening)); onClose(); };
  void lang;
  return (
    <Modal title={t('wallets.add')} onClose={onClose}>
      <div className="inst-preview"><WalletLogo wallet={{ name, emoji: '👛', color: '' }} size={72} /></div>
      <div className="inst-chips" role="list">
        {WALLET_INSTITUTIONS.map((i) => (
          <button key={i.slug} type="button" role="listitem" className={`inst-chip ${institutionFor(name)?.slug === i.slug ? 'on' : ''}`}
            onClick={() => { setName(i.name); if (i.walletType) setType(i.walletType); }}>
            <WalletLogo wallet={{ name: i.name, emoji: '', color: '' }} size={22} />{i.name}
          </button>
        ))}
      </div>
      <label>{t('wallets.name')}<input autoFocus value={name} placeholder="BCA Main, Cash, GoPay" onChange={(e) => { setName(e.target.value); const m = institutionFor(e.target.value); if (m?.walletType) setType(m.walletType); }} /></label>
      <label>{t('wallets.type')}<Select<WalletType> label={t('wallets.type')} value={type} onChange={setType} options={(['cash', 'bank', 'ewallet', 'credit'] as const).map((x) => ({ key: x, label: t(`wallets.type.${x}`) }))} /></label>
      {a.mode === 'cashflow' && <label>{t('wallets.opening')}<input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} /></label>}
      <div className="actions"><button className="primary" onClick={save}>{t('common.save')}</button></div>
    </Modal>
  );
}

function ReconcileModal({ walletId, onClose }: { walletId: string; onClose: () => void }) {
  const { t, lang } = useT();
  const s = useStore();
  const w = s.wallets.find((x) => x.id === walletId);
  const [val, setVal] = useState(String(walletBalance(walletId, s.transactions)));
  if (!w) return null;
  return (
    <Modal title={`${w.emoji} ${w.name}`} onClose={onClose}>
      <label>{t('wallets.reconcile')}<input inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} /></label>
      <label className="check"><input type="checkbox" checked={!!w.favorite} onChange={(e) => s.updateWallet(w.id, { favorite: e.target.checked })} /> {t('wallets.favorite')}</label>
      <div className="actions">
        <button className="danger" onClick={() => { s.updateWallet(w.id, { archived: true }); onClose(); }}>{t('wealth.archive')}</button>
        <button className="primary" onClick={() => { s.reconcileWallet(w.id, parseAmountInput(val), lang); onClose(); }}>{t('common.save')}</button>
      </div>
    </Modal>
  );
}

function Wallets() {
  const { t } = useT();
  const a = useActive();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const expenseMode = a.mode === 'expense';
  // SS-3: credit wallets only listed in expense mode. SS-4: favourites first.
  const list = a.wallets.filter((w) => expenseMode || w.type !== 'credit').sort((x, y) => Number(!!y.favorite) - Number(!!x.favorite) || x.createdAt.localeCompare(y.createdAt));
  const balances = new Map(list.map((w) => [w.id, walletBalance(w.id, a.transactions)]));
  const total = [...balances.values()].reduce((s, v) => s + v, 0);
  return (
    <div className="screen sources">
      <div className="page-head">
        <h1 className="page-title">{expenseMode ? t('tab.spending') : t('tab.wallets')}</h1>
        <button className="add-wallet" onClick={() => setAdding(true)}><span aria-hidden="true">＋</span> {t('wallets.add')}</button>
      </div>
      {!expenseMode && ( // SS-2
        <header className="hero"><p className="muted">{t('wallets.total')}</p><h1><Money value={total} /></h1><Link className="btn" to="/add">{t('wallets.transfer')}</Link></header>
      )}
      <h2 className="r-title src-title">{t('wallets.yours')}</h2>
      <div className="src-list">
        {list.map((w) => (
          <button key={w.id} type="button" className="src-row" onClick={() => setEditing(w.id)}>
            <WalletLogo wallet={w} />
            <div className="grow"><div className="src-name">{w.name}{w.favorite && <span className="src-star" aria-label="favorite"> ★</span>}</div>
              <div className="src-sub">{expenseMode ? `${t('wallets.spendingSource')} · ${a.transactions.filter((x) => x.walletId === w.id && x.type === 'expense').length}` : t(`wallets.type.${w.type}`)}</div>
            </div>
            {!expenseMode && <Money value={balances.get(w.id) ?? 0} />}
            <span className="src-chev" aria-hidden="true">›</span>
          </button>
        ))}
      </div>
      {adding && <AddWalletModal onClose={() => setAdding(false)} />}
      {editing && <ReconcileModal walletId={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

// ---- Wealth ----
// Layout follows oyenza.app/wealth: "Add account" sheet with a search box and grouped logo grid, then a form with the
// institution logo on top and the fields in an inset card. Accounts list like the subscriptions list.
const CLASS_COLOR: Record<AssetClass, string> = {
  cash: '#8a81f8', invest: '#5bc46a', crypto: '#f5a524', gold: '#d4a72c', property: '#4aa3df', goods: '#e86f9a', collectibles: '#c27cf2', pension: '#2ec4b6', other: '#8e8e93',
};
// Generic picker tiles (no brand): kind + emoji + label key.
const GENERIC: Array<{ id: string; kind: AccountKind; emoji: string; label: TKey }> = [
  { id: 'cash', kind: 'bank', emoji: '💵', label: 'wealth.pick.cash' },
  { id: 'deposit', kind: 'deposit', emoji: '🔒', label: 'wealth.kind.deposit' },
  { id: 'bonds', kind: 'bonds', emoji: '📜', label: 'wealth.kind.bonds' },
  { id: 'crypto', kind: 'crypto_exchange', emoji: '🪙', label: 'wealth.kind.crypto_exchange' },
  { id: 'pension', kind: 'pension', emoji: '🧓', label: 'wealth.kind.pension' },
  { id: 'property', kind: 'property', emoji: '🏠', label: 'wealth.kind.property' },
  { id: 'other', kind: 'other', emoji: '✨', label: 'wealth.kind.other' },
];
const accountInst = (x: Pick<WealthAccount, 'institution' | 'name'>) => institutionFor(x.institution) ?? institutionFor(x.name);

type Draft = { name: string; kind: AccountKind; inst?: Institution; emoji?: string };

function AccountPicker({ onPick }: { onPick: (d: Draft) => void }) {
  const { t } = useT();
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const hit = (s: string) => !query || s.toLowerCase().includes(query);
  const insts = INSTITUTIONS.filter((i) => i.wealth && (hit(i.name) || i.aliases?.some(hit)));
  const generic = GENERIC.filter((g) => hit(t(g.label)));
  const groups: Array<{ key: TKey; items: Institution[] }> = [
    { key: 'wealth.group.bank', items: insts.filter((i) => i.group === 'bank') },
    { key: 'wealth.group.invest', items: insts.filter((i) => i.group === 'invest') },
  ];
  return (
    <>
      <div className="search-box"><span aria-hidden="true">⌕</span><input autoFocus value={q} placeholder={t('wealth.searchPh')} onChange={(e) => setQ(e.target.value)} /></div>
      {groups.filter((g) => g.items.length).map((g) => (
        <section key={g.key}>
          <p className="pick-label">{t(g.key)}</p>
          <div className="logo-grid">
            {g.items.map((i) => (
              <button key={i.slug} type="button" className="logo-cell" onClick={() => onPick({ name: i.name, kind: i.kind, inst: i })}>
                <AccountLogo inst={i} kind={i.kind} size={52} /><span>{i.name}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {(generic.length > 0 || query) && (
        <section>
          <p className="pick-label">{t('wealth.group.other')}</p>
          <div className="logo-grid">
            {generic.map((g) => (
              <button key={g.id} type="button" className="logo-cell" onClick={() => onPick({ name: g.id === 'other' ? q.trim() : t(g.label), kind: g.kind, emoji: g.emoji })}>
                <AccountLogo kind={g.kind} emoji={g.emoji} size={52} /><span>{t(g.label)}</span>
              </button>
            ))}
            {query && !insts.length && (
              <button type="button" className="logo-cell" onClick={() => onPick({ name: q.trim(), kind: 'other' })}>
                <AccountLogo kind="other" size={52} /><span>{t('subs.customAdd', { q: q.trim() })}</span>
              </button>
            )}
          </div>
        </section>
      )}
      <p className="pick-note">Logos are their owners’ trademarks, used only to mark your account.</p>
    </>
  );
}

function AccountModal({ account, onClose }: { account?: WealthAccount; onClose: () => void }) {
  const { t } = useT();
  const s = useStore();
  const existingInst = account ? accountInst(account) : undefined;
  const [draft, setDraft] = useState<Draft | null>(account ? { name: account.name, kind: account.kind, inst: existingInst } : null);
  const [name, setName] = useState(account?.name ?? '');
  const [kind, setKind] = useState<AccountKind>(account?.kind ?? 'bank');
  const [balance, setBalance] = useState(account ? String(account.balance) : '');
  const [asOf, setAsOf] = useState(dayKey(new Date()));
  const snaps = account ? s.wealthSnapshots.filter((x) => x.accountId === account.id).sort((x, y) => y.date.localeCompare(x.date)) : [];
  const pick = (d: Draft) => { setDraft(d); setName(d.name); setKind(d.kind); };
  const save = () => {
    const value = parseAmountInput(balance); const date = asOf > dayKey(new Date()) ? dayKey(new Date()) : asOf;
    const institution = draft?.inst?.slug ?? account?.institution;
    if (account) { s.updateWealthAccount(account.id, { name: name.trim() || account.name, kind, institution }); s.recordBalance(account.id, value, date); }
    else if (name.trim()) s.addWealthAccount({ name: name.trim(), kind, institution, balance: value, balanceAt: date });
    onClose();
  };
  if (!draft) return <Modal title={t('wealth.addAccount')} onClose={onClose} className="sheet"><AccountPicker onPick={pick} /></Modal>;
  return (
    <Modal title={account ? account.name : ''} onClose={onClose} onBack={account ? onClose : () => setDraft(null)} className="sheet">
      <div className="acct-logo"><AccountLogo inst={draft.inst} kind={kind} emoji={draft.emoji} size={62} /></div>
      <div className="inset">
        <label>{t('wallets.name')}<input autoFocus={!account} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>{account ? t('wealth.record') : t('wealth.balance')}
          <span className="money-input"><span className="cur">Rp</span><input inputMode="decimal" placeholder="0" value={balance} onChange={(e) => setBalance(e.target.value)} /></span>
        </label>
        <label>{t('wealth.asOf')}<DateField label={t('wealth.asOf')} max={dayKey(new Date())} value={asOf} onChange={setAsOf} /></label>
        <label>{t('wealth.kind')}<Select<AccountKind> label={t('wealth.kind')} value={kind} onChange={setKind} options={ACCOUNT_KINDS.map((k) => ({ key: k, label: t(`wealth.kind.${k}`), emoji: KIND_EMOJI[k] }))} /></label>
      </div>
      {snaps.length > 0 && (
        <>
          <p className="pick-label">{t('wealth.history')}</p>
          <div className="inset snaps">{snaps.map((sn) => <div key={sn.id} className="row"><span className="grow">{format(parseDay(sn.date), 'd MMM yyyy')}</span><Money value={sn.value} /><button className="ghost" onClick={() => s.deleteSnapshot(sn.id)} aria-label={t('common.delete')}>✕</button></div>)}</div>
        </>
      )}
      <button className="primary wide save-btn" onClick={save}>{t('wealth.save')}</button>
      {account && <button className="soft-wide" onClick={() => { s.updateWealthAccount(account.id, { archived: !account.archived }); onClose(); }}>{account.archived ? t('wealth.unarchive') : t('wealth.archive')}</button>}
    </Modal>
  );
}

function SimpleAddModal({ kind, onClose }: { kind: 'debt' | 'receivable'; onClose: () => void }) {
  const { t } = useT();
  const s = useStore();
  const [name, setName] = useState(''); const [amount, setAmount] = useState('');
  const save = () => {
    const v = parseAmountInput(amount); if (!name.trim() || v <= 0) return;
    if (kind === 'debt') s.addDebt({ type: 'other', name: name.trim(), outstanding: v }); else s.addReceivable({ name: name.trim(), amount: v, paid: 0, status: 'unpaid' });
    onClose();
  };
  return (
    <Modal title={t(kind === 'debt' ? 'wealth.addDebt' : 'wealth.addReceivable')} onClose={onClose} className="sheet">
      <div className="inset">
        <label>{t('wallets.name')}<input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>{t('tx.amount')}<span className="money-input"><span className="cur">Rp</span><input inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} /></span></label>
      </div>
      <button className="primary wide save-btn" onClick={save}>{t('common.save')}</button>
    </Modal>
  );
}

const RANGES = { m1: 30, m3: 91, y1: 365, all: 'all' as const };

export function Wealth() {
  const { t } = useT();
  const a = useActive();
  const [range, setRange] = useState<keyof typeof RANGES>('m1');
  const [modal, setModal] = useState<{ type: 'account'; account?: WealthAccount } | { type: 'debt' | 'receivable' } | null>(null);
  const expenseMode = a.mode === 'expense';
  const wallets = expenseMode ? [] : a.wallets; // WE-8
  const inp = { wallets, txs: a.transactions, accounts: a.accounts, receivables: a.receivables, debts: a.debts };
  const nw = useMemo(() => netWorthBreakdown(inp), [wallets, a.transactions, a.accounts, a.receivables, a.debts]); // eslint-disable-line react-hooks/exhaustive-deps
  const series = useMemo(() => wealthSeries({ ...inp, snapshots: a.snapshots }, RANGES[range]), [wallets, a.transactions, a.accounts, a.snapshots, a.receivables, a.debts, range]); // eslint-disable-line react-hooks/exhaustive-deps
  // WE-2: change over min(historyDays, 30).
  const firstDate = [...a.snapshots.map((x) => x.date), ...a.transactions.map((x) => dayKey(x.date))].sort()[0];
  const historyDays = firstDate ? Math.floor((Date.now() - new Date(firstDate).getTime()) / 864e5) : 0;
  const d = Math.min(historyDays, 30);
  const past = d > 0 ? wealthSeries({ ...inp, snapshots: a.snapshots }, d + 1)[0]?.value ?? nw.total : nw.total;
  const change = nw.total - past;
  const live = a.accounts.filter((x) => !x.archived); const archived = a.accounts.filter((x) => x.archived);
  const classes = ASSET_CLASSES.filter((c) => nw.byClass[c] > 0);
  const positive = classes.reduce((s, c) => s + nw.byClass[c], 0) + nw.receivables;
  const empty = !live.length && !wallets.length && !a.debts.length && !a.receivables.length;
  const accountRow = (x: WealthAccount) => {
    const inst = accountInst(x);
    return (
      <button key={x.id} type="button" className={`list-row big ${x.archived ? 'paused' : ''}`} onClick={() => setModal({ type: 'account', account: x })}>
        <AccountLogo inst={inst} kind={x.kind} size={44} />
        <span className="grow"><span className="lr-name">{x.name}</span>
          <span className="lr-sub">{inst && inst.name !== x.name ? `${inst.name} · ` : ''}{t(`wealth.kind.${x.kind}`)} · {format(parseDay(x.balanceAt), 'd MMM')}{isStale(x) && <span className="warn"> · {t('wealth.stale')}</span>}</span>
        </span>
        <Money value={x.balance} className="lr-amt" />
        <span className="src-chev" aria-hidden="true">›</span>
      </button>
    );
  };

  return (
    <div className="screen wealth">
      <div className="page-head">
        <h1 className="page-title">{t('wealth.title')}</h1>
        <button className="add-wallet" onClick={() => setModal({ type: 'account' })}><span aria-hidden="true">＋</span> {t('wealth.addAccount')}</button>
      </div>
      {empty ? <Empty title={t('wealth.empty')} action={<button className="primary" onClick={() => setModal({ type: 'account' })}>{t('wealth.addAccount')}</button>} /> : (
        <div className="two-col">
          <div className="col-main">
            <header className="subs-hero">
              <p className="hero-label">{t('wealth.netWorth')}</p>
              <BigMoney value={nw.total} />
              <p className={`hero-line ${change > 0 ? 'up' : change < 0 ? 'down' : ''}`}>{d === 0 ? t('wealth.noHistory') : change === 0 ? t('wealth.flat', { d }) : <Tpl k={change > 0 ? 'wealth.up' : 'wealth.down'} vars={{ x: <Money value={Math.abs(change)} short />, d }} />}</p>
            </header>
            <div className="list-card pad chart-card">
              <Segmented value={range} onChange={setRange} options={(Object.keys(RANGES) as Array<keyof typeof RANGES>).map((k) => ({ value: k, label: { m1: '1M', m3: '3M', y1: '1Y', all: t('common.all') }[k] }))} />
              <Line series={series.map((x) => x.value)} />
            </div>

            {wallets.length > 0 && (
              <>
                <div className="list-head"><h2 className="r-title">{t('wealth.wallets')}</h2><Money value={wallets.reduce((s, w) => s + walletBalance(w.id, a.transactions), 0)} className="muted" /></div>
                <div className="list-card">
                  {wallets.map((w) => (
                    <div key={w.id} className="list-row big">
                      <WalletLogo wallet={w} size={44} />
                      <span className="grow"><span className="lr-name">{w.name}</span><span className="lr-sub">{t(`wallets.type.${w.type}`)}</span></span>
                      <Money value={walletBalance(w.id, a.transactions)} className="lr-amt" />
                    </div>
                  ))}
                </div>
              </>
            )}
            {ASSET_CLASSES.map((cls) => {
              const accs = live.filter((x) => KIND_CLASS[x.kind] === cls);
              if (!accs.length) return null;
              return (
                <Fragment key={cls}>
                  <div className="list-head"><h2 className="r-title">{t(`wealth.class.${cls}`)}</h2><Money value={accs.reduce((s, x) => s + x.balance, 0)} className="muted" /></div>
                  <div className="list-card">{accs.map(accountRow)}</div>
                </Fragment>
              );
            })}
            {a.receivables.length > 0 && (
              <>
                <div className="list-head"><h2 className="r-title">{t('wealth.receivables')}</h2><Money value={nw.receivables} className="muted" /></div>
                <div className="list-card">{a.receivables.map((r) => <div key={r.id} className="list-row big"><AccountLogo kind="other" emoji="🤝" size={44} /><span className="grow"><span className="lr-name">{r.name}</span></span><Money value={Math.max(0, r.amount - r.paid)} className="lr-amt" /></div>)}</div>
              </>
            )}
            {a.debts.length > 0 && (
              <>
                <div className="list-head"><h2 className="r-title">{t('wealth.debts')}</h2><Money value={-nw.debts} className="muted" /></div>
                <div className="list-card">{a.debts.map((x) => <div key={x.id} className="list-row big"><AccountLogo kind="other" emoji="🧾" size={44} /><span className="grow"><span className="lr-name">{x.name}</span></span><Money value={-x.outstanding} className="lr-amt" /></div>)}</div>
              </>
            )}
            {archived.length > 0 && (
              <>
                <h2 className="r-title list-title">{t('wealth.archived')}</h2>
                <div className="list-card">{archived.map(accountRow)}</div>
              </>
            )}
          </div>

          <aside className="col-side">
            <h2 className="r-title">{t('wealth.allocation')}</h2>
            <p className="hero-line side-sub">{t('wealth.accounts', { n: live.length + wallets.length })}</p>
            {positive > 0 && (
              <div className="list-card pad">
                <div className="alloc-bar">{classes.map((c) => <span key={c} style={{ width: `${(nw.byClass[c] / positive) * 100}%`, background: CLASS_COLOR[c] }} />)}
                  {nw.receivables > 0 && <span style={{ width: `${(nw.receivables / positive) * 100}%`, background: 'var(--faint)' }} />}</div>
                {classes.map((c) => (
                  <div key={c} className="alloc-row"><span className="dot" style={{ background: CLASS_COLOR[c] }} /><span className="grow">{t(`wealth.class.${c}`)}</span>
                    <span className="muted small">{Math.round((nw.byClass[c] / positive) * 100)}%</span><Money value={nw.byClass[c]} /></div>
                ))}
                {nw.receivables > 0 && <div className="alloc-row"><span className="dot" style={{ background: 'var(--faint)' }} /><span className="grow">{t('wealth.receivables')}</span><Money value={nw.receivables} /></div>}
                {nw.debts > 0 && <div className="alloc-row debt"><span className="dot" style={{ background: 'var(--danger)' }} /><span className="grow">{t('wealth.debts')}</span><Money value={-nw.debts} /></div>}
              </div>
            )}
            <div className="side-actions">
              <button className="soft-btn" onClick={() => setModal({ type: 'receivable' })}>＋ {t('wealth.addReceivable')}</button>
              <button className="soft-btn" onClick={() => setModal({ type: 'debt' })}>＋ {t('wealth.addDebt')}</button>
            </div>
          </aside>
        </div>
      )}
      {modal?.type === 'account' && <AccountModal account={modal.account} onClose={() => setModal(null)} />}
      {(modal?.type === 'debt' || modal?.type === 'receivable') && <SimpleAddModal kind={modal.type} onClose={() => setModal(null)} />}
    </div>
  );
}

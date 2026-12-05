// Transaction detail (oyenza /tx/:id): a sheet over History with the category-tinted header, signed amount,
// Edit / Log again, an info list (wallet, category, space, source), an inline note and Delete.
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, type Location } from 'react-router-dom';
import { currencySymbol, formatMoney } from '../lib/core';
import { useT } from '../lib/i18n';
import { useStore } from '../store/store';
import { recorderName, useMembers } from '../store/sync';
import { WalletLogo, toast, useActive, useCategoryLook } from '../components/ui';
import { openQuickAdd } from './QuickAdd';
import { format } from 'date-fns';
import { id as idLocale } from 'date-fns/locale';
import { useOpenAssistant } from './Assistant';
import { askLeadDate, prefillTarget } from '../lib/agentModel';
import { OptionPicker, type PickerSpec } from '../components/pickers';

/** Router state carried by /tx/:id when opened over another page (oyenza keeps that page behind the sheet). */
export interface TxBgState { bg?: Location }

/** Open a transaction's detail sheet over the current page; the URL becomes /tx/:id and closing returns here. */
export function useOpenTx() {
  const nav = useNavigate();
  const loc = useLocation();
  return (id: string) => nav(`/tx/${id}`, { state: { bg: (loc.state as TxBgState | null)?.bg ?? loc } satisfies TxBgState });
}

const Ico = ({ d }: { d: string }) => <svg className="td-ico" viewBox="0 0 24 24" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const PEN = 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4';
const AGAIN = 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5';
const NOTE = 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h4';
const PLUS = 'M12 5v14M5 12h14';
const ASK = 'M5 5h14v10H9l-4 4zM9 9h6M9 12h4';
const TRASH = 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6';

export default function TxDetail() {
  const { id } = useParams();
  const { t, lang } = useT();
  const nav = useNavigate();
  const a = useActive();
  const look = useCategoryLook();
  const tx = useStore((s) => s.transactions.find((x) => x.id === id));
  const [picker, setPicker] = useState<PickerSpec | null>(null);
  const spaces = useStore((s) => s.spaces);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState(tx?.note ?? '');
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const route = useLocation();
  const bg = (route.state as TxBgState | null)?.bg;
  // Opened over a page: go back to it. Direct visit (/tx/:id typed or reloaded without state): fall back to History.
  const close = () => (bg ? nav(-1) : nav('/history'));
  const openAssistant = useOpenAssistant();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (picker) setPicker(null);
      else if (!document.querySelector('.qa-backdrop:not(.td-backdrop)')) close(); // quick-add edit sheet handles its own Esc
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (noteOpen) noteRef.current?.focus(); }, [noteOpen]);
  useEffect(() => { setNote(tx?.note ?? ''); }, [tx?.note]);

  const members = useMembers((s) => s.list);
  const loc = lang === 'id' ? 'id-ID' : 'en-US';
  const body = !tx ? <p className="muted td-missing">{t('td.missing')}</p> : (() => {
    const cat = tx.type === 'transfer' ? { emoji: '🔁', name: t('tx.transfer'), color: undefined }
      : tx.type === 'adjustment' ? { emoji: '⚖️', name: t('tx.adjustment'), color: undefined } : look(tx.categoryId);
    const color = ('color' in cat && cat.color) || '#8a8a8e';
    const wallet = a.allWallets.find((w) => w.id === tx.walletId);
    const toWallet = a.allWallets.find((w) => w.id === tx.toWalletId);
    const sign = tx.type === 'expense' ? '−' : tx.type === 'income' ? '+' : '';
    const num = formatMoney(Math.abs(tx.amount), a.currency, lang).replace(currencySymbol(a.currency), '').trim();
    const d = new Date(tx.date);
    const when = `${d.toLocaleDateString(loc, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · ${d.toLocaleTimeString(loc, { hour: 'numeric', minute: '2-digit' })}`;
    const upd = useStore.getState().updateTransaction;
    const status = tx.type === 'adjustment' ? undefined : tx.checkedAt ? 'checked' : tx.source === 'manual' || tx.source === 'goal' ? undefined : 'unchecked';
    const walletOpts = (skip?: string) => a.wallets.filter((w) => w.id !== skip).map((w) => ({
      key: w.id, label: w.name, icon: <WalletLogo wallet={w} size={22} />, sub: w.type === 'cash' ? undefined : t(`wallets.type.${w.type}`),
    }));
    const addWallet = { label: t('wallets.add'), run: () => nav('/wallets') };
    const pickFrom = () => setPicker({ title: t('td.from'), options: walletOpts(tx.type === 'transfer' ? tx.toWalletId : undefined), value: tx.walletId, add: addWallet,
      onPick: (k) => upd(tx.id, { walletId: k }) });
    const pickTo = () => setPicker({ title: t('td.to'), options: walletOpts(tx.walletId), value: tx.toWalletId ?? '', add: addWallet,
      onPick: (k) => upd(tx.id, { toWalletId: k }) });
    const pickCat = () => setPicker({
      title: t('tx.category'), value: tx.categoryId ?? '', add: { label: t('td.addCategory'), run: () => nav(`/settings/categories?kind=${tx.type === 'income' ? 'income' : 'expense'}`) },
      options: a.categories.filter((c) => c.kind === (tx.type === 'income' ? 'income' : 'expense')).map((c) => ({ key: c.id, label: c.name, emoji: c.emoji })),
      onPick: (k) => upd(tx.id, { categoryId: k }),
    });
    // Moving spaces: wallet and category must belong to the target space, so re-pick them there (same name, else first wallet / none).
    const pickSpace = () => setPicker({
      title: t('td.space'), heading: t('td.whichSpace'), value: tx.spaceId, add: { label: t('td.newSpace'), run: () => nav('/settings') },
      options: spaces.map((sp) => ({ key: sp.id, label: sp.name, emoji: sp.emoji })),
      onPick: (k) => {
        if (k === tx.spaceId) return;
        const st = useStore.getState();
        const ws = st.wallets.filter((w) => w.spaceId === k && !w.archived);
        const pickW = (id?: string) => { const n = st.wallets.find((w) => w.id === id)?.name; return (ws.find((w) => w.name === n) ?? ws[0])?.id; };
        const walletId = pickW(tx.walletId);
        if (!walletId) return;
        const oldCat = st.categories.find((c) => c.id === tx.categoryId);
        const categoryId = oldCat ? st.categories.find((c) => c.spaceId === k && c.kind === oldCat.kind && c.name === oldCat.name)?.id : undefined;
        upd(tx.id, { spaceId: k, walletId, categoryId, toWalletId: tx.type === 'transfer' ? pickW(tx.toWalletId) : undefined });
        toast(t('td.movedTo', { name: spaces.find((sp) => sp.id === k)?.name ?? '' }));
        close();
      },
    });
    const saveNote = () => { const v = note.trim(); if (v !== (tx.note ?? '')) useStore.getState().updateTransaction(tx.id, { note: v || undefined }); setNoteOpen(false); };
    const logAgain = () => {
      const st = useStore.getState();
      const nid = st.addTransaction({ type: tx.type, amount: tx.amount, title: tx.title, categoryId: tx.categoryId, walletId: tx.walletId, toWalletId: tx.toWalletId, date: new Date().toISOString(), source: 'manual' });
      toast(t('td.loggedAgain'), { label: t('common.undo'), run: () => { useStore.getState().deleteTransactions([nid]); } });
      close();
    };
    const remove = () => {
      const undo = useStore.getState().deleteTransactions([tx.id]);
      toast(t('tx.deleted', { n: 1 }), { label: t('common.undo'), run: undo });
      close();
    };
    return (
      <>
        <div className="td-top" style={{ background: `linear-gradient(180deg, color-mix(in srgb, ${color} 38%, transparent), transparent)` }} />
        <div className="td-hero">
          <span className="td-icon" style={{ boxShadow: `0 0 0 2px ${color}`, background: `color-mix(in srgb, ${color} 22%, var(--card))` }} aria-hidden="true">{cat.emoji}</span>
          <h3 className="td-title">{tx.title || cat.name}</h3>
          <div className={`td-amount ${tx.type}`}><sup>{sign}{currencySymbol(a.currency)}</sup>{num}</div>
          <p className="td-when">{when}</p>
          <div className="td-actions">
            <button className="td-edit" onClick={() => openQuickAdd({ kind: 'edit', id: tx.id })}><Ico d={PEN} />{t('common.edit')}</button>
            <button className="td-again" onClick={logAgain}><Ico d={AGAIN} />{t('td.logAgain')}</button>
          </div>
        </div>
        <div className="td-list">
          {/* Status (oyenza statusOf): checked once the category was confirmed; manual entries need no check, adjustments have none. */}
          {status && (
            <div className="td-row">
              <span>{t('td.status')}</span>
              {status === 'checked'
                ? <span className="td-val"><span className="td-ok" aria-hidden="true">✓</span>{t('td.checked')}</span>
                : <span className="td-val"><span className="muted">{t('td.unchecked')}</span>
                  <button type="button" className="td-mark" onClick={() => {
                    upd(tx.id, { checkedAt: new Date().toISOString() });
                    toast(t('td.markedRight'), { label: t('common.undo'), run: () => useStore.getState().updateTransaction(tx.id, { checkedAt: undefined }) });
                  }}>✓ {t('td.markRight')}</button></span>}
            </div>
          )}
          <button className="td-row" onClick={pickFrom}>
            <span>{t('td.from')}</span>
            <span className="td-val">{wallet && <WalletLogo wallet={wallet} size={20} />}{wallet?.name ?? '—'}<b className="td-chev">›</b></span>
          </button>
          {tx.type === 'transfer' && (
            <button className="td-row" onClick={pickTo}>
              <span>{t('td.to')}</span><span className="td-val">{toWallet && <WalletLogo wallet={toWallet} size={20} />}{toWallet?.name ?? '—'}<b className="td-chev">›</b></span>
            </button>
          )}
          {tx.type !== 'transfer' && tx.type !== 'adjustment' && (
            <button className="td-row" onClick={pickCat}>
              <span>{t('tx.category')}</span><span className="td-val"><span aria-hidden="true">{cat.emoji}</span>{cat.name}<b className="td-chev">›</b></span>
            </button>
          )}
          {(() => { const sp = spaces.find((x) => x.id === tx.spaceId) ?? a.space; return sp && (
            <button className="td-row" onClick={pickSpace}><span>{t('td.space')}</span><span className="td-val"><span aria-hidden="true">{sp.emoji}</span>{sp.name}<b className="td-chev">›</b></span></button>
          ); })()}
          <div className="td-row"><span>{t('td.loggedFrom')}</span><span className="td-val">{t(`src.${tx.source}`)}</span></div>
          {(() => { const who = recorderName(tx.createdBy, members); return who && (members?.length ?? 0) > 1
            ? <div className="td-row"><span>{t('td.recordedBy')}</span><span className="td-val">{who.you ? t('td.you') : who.name}</span></div> : null; })()}
        </div>
        {noteOpen ? (
          <div className="td-note-edit">
            <textarea ref={noteRef} rows={3} maxLength={500} value={note} placeholder={t('td.note')} aria-label={t('td.note')} onChange={(e) => setNote(e.target.value)}
              onBlur={saveNote} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveNote(); if (e.key === 'Escape') { e.stopPropagation(); setNote(tx.note ?? ''); setNoteOpen(false); } }} />
          </div>
        ) : (
          <button className="td-card td-note" onClick={() => setNoteOpen(true)}>
            <Ico d={NOTE} />
            <span className="td-note-text">{tx.note || t('td.addNote')}</span>
            {!tx.note && <Ico d={PLUS} />}
          </button>
        )}
        {/* AO-T6: the composer starts with a lead naming this transaction; nothing is sent until the user writes. */}
        <button className="td-card td-ask" onClick={() => openAssistant(prefillTarget(t('td.askLead', {
          title: tx.title || cat.name, amount: formatMoney(Math.abs(tx.amount), a.currency, lang), date: format(d, askLeadDate(d), { locale: lang === 'id' ? idLocale : undefined }),
        })))}>
          <Ico d={ASK} />
          <span className="td-note-text"><span>{t('td.ask')}</span><small>{t('td.askSub')}</small></span>
        </button>
        <button className="td-card td-delete" onClick={remove}><Ico d={TRASH} />{t('td.delete')}</button>
      </>
    );
  })();

  return (
    <div className="qa-backdrop td-backdrop" onClick={close}>
      <div className="qa-sheet td-sheet" role="dialog" aria-modal="true" aria-label={tx?.title ?? t('history.title')} onClick={(e) => e.stopPropagation()}>
        <button className="qa-close td-close" onClick={close} aria-label={t('common.close')}>✕</button>
        {body}
      </div>
      {picker && <OptionPicker spec={picker} onClose={() => setPicker(null)} />}
    </div>
  );
}

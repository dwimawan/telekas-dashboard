// Quick add sheet (add/index + add/review, spec §5.9 and §6): type, talk or snap a receipt.
// The server turns it into drafts; nothing is saved until the user confirms the review list.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DateField, DatePicker, OptionPicker, Select, type DateSpec, type PickerSpec } from '../components/pickers';
import { create } from 'zustand';
import { currencySymbol, dayKey, parseAmountInput, uid, type Frequency, type Lang, type TxType } from '../lib/core';
import { AiFailure, parseNote, recordingToWav, scanReceipt, voiceNote, type AiCtx, type AiDraft } from '../lib/ai';
import { useT, type TKey } from '../lib/i18n';
import { addStart } from '../lib/settingsModel';
import { useStore, type TxSource } from '../store/store';
import { WalletLogo, tint, toast, useActive } from '../components/ui';

// `start` lets other screens open the sheet straight into one way in (Overview: Receipt, Voice, typed note).
// manual: straight to the form, prefilled (oyenza /add/manual?date&title&amount&walletId, used by the day sheet's cash chips).
export interface ManualPrefill { title?: string; amount?: number; walletId?: string; date?: string; recurring?: boolean }
export type QuickStart = { kind: 'voice' } | { kind: 'receipt' } | { kind: 'note'; text: string } | { kind: 'edit'; id: string } | ({ kind: 'manual' } & ManualPrefill);
export const useQuickAdd = create<{ open: boolean; start?: QuickStart }>(() => ({ open: false }));
export const openQuickAdd = (start?: QuickStart) => useQuickAdd.setState({ open: true, start });
/** Generic Add entry (buttons, N key): opens the user's main way to log (settings.addWay, §10.4 ST-5). */
export const openAdd = () => openQuickAdd(addStart(useStore.getState().settings.addWay));
const closeQuickAdd = () => useQuickAdd.setState({ open: false, start: undefined });

type Phase = 'idle' | 'listening' | 'thinking';
interface Row { key: string; type: 'expense' | 'income'; amount: string; title: string; categoryId?: string; walletId: string; date: string; source: TxSource }
interface Recording { mr: MediaRecorder; stream: MediaStream; chunks: Blob[]; cancelled: boolean }

const MAX_SECONDS = 60;
export const VOICE_KEY = 'reoyenza.voiceLang';
const HINTS: TKey[] = ['ai.hint1', 'ai.hint2', 'ai.hint3'];
const ERRORS: Record<string, TKey> = {
  offline: 'ai.err.offline', ai_no_server: 'ai.err.noServer', ai_not_configured: 'ai.err.noKey', ai_rate_limited: 'ai.err.busy',
  ai_quota: 'ai.err.quota', ai_key_rejected: 'ai.err.key', too_large: 'ai.err.tooLarge', ai_auth: 'ai.err.signIn',
};

function readVoiceLang(fallback: Lang): Lang {
  try { const v = localStorage.getItem(VOICE_KEY); return v === 'en' || v === 'id' ? v : fallback; } catch { return fallback; }
}

// ---- original line-art mascot + icons ----
function Cat({ mood }: { mood: Phase }) {
  return (
    <svg className={`qa-cat ${mood}`} viewBox="0 0 200 130" aria-hidden="true">
      <path d="M40 132C33 100 37 72 52 54L57 20Q59 12 66 16L93 40Q100 39 108 39L139 10Q147 4 150 13L159 57C170 74 168 102 161 132Z" fill="#F28C28" />
      <path d="M57 20Q59 12 66 16L86 34Q69 39 57 50Z" fill="#C4561B" />
      <g className="qa-eyes"><circle cx="82" cy="82" r="9" fill="#1b1b1b" /><circle cx="122" cy="82" r="9" fill="#1b1b1b" /></g>
    </svg>
  );
}
const Paws = () => (
  <svg className="qa-paws" viewBox="0 0 130 40" aria-hidden="true">
    {[33, 97].map((x) => (
      <g key={x}>
        <circle cx={x} cy="20" r="17" fill="#F28C28" stroke="#D2691E" strokeWidth="2" />
        {[-5, 0, 5].map((d) => <path key={d} d={`M${x + d} 11v8`} stroke="#B9531A" strokeWidth="2" strokeLinecap="round" />)}
      </g>
    ))}
  </svg>
);
const Icon = ({ d }: { d: string }) => (
  <svg className="qa-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const MIC = 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3';
const UPDOWN = 'M8 9l4-4 4 4M8 15l4 4 4-4';

// Speech language: pill label is short, the picker rows say which variant (oyenza: VoiceLang pill + OptionSheet).
const LANGS: { key: Lang; pill: string; label: string }[] = [
  { key: 'id', pill: 'Bahasa Indonesia', label: 'Bahasa Indonesia' },
  { key: 'en', pill: 'English', label: 'English (US)' },
];

type Overlay = { kind: 'options'; spec: PickerSpec } | { kind: 'date'; spec: DateSpec };

const RECEIPT = 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3';
const PEN = 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4';
const SEND = 'M5 12h13M13 6l6 6-6 6';

// "N" opens the sheet from anywhere (DESIGN.md §7: the Add pill shows the shortcut), except while typing.
function isTyping(el: EventTarget | null) {
  const e = el as HTMLElement | null;
  return !!e && (e.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName));
}

export default function QuickAdd() {
  const open = useQuickAdd((s) => s.open);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTyping(e.target)) return;
      if (useQuickAdd.getState().open || document.querySelector('.modal-backdrop, .qa-pick-backdrop')) return;
      e.preventDefault();
      openAdd();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return open ? <Sheet /> : null;
}

function Sheet() {
  const { t, lang } = useT();
  const a = useActive();
  const [editId] = useState(() => { const s0 = useQuickAdd.getState().start; return s0?.kind === 'edit' ? s0.id : undefined; });
  const [prefill] = useState(() => { const s0 = useQuickAdd.getState().start; return s0?.kind === 'manual' ? s0 : undefined; });
  const [view, setView] = useState<'input' | 'review' | 'manual'>(editId || prefill ? 'manual' : 'input');
  const [text, setText] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<TKey | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [voiceLang, setVoiceLang] = useState<Lang>(() => readVoiceLang(lang));
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const setPicker = (spec: PickerSpec | null) => setOverlay(spec && { kind: 'options', spec });
  const [hint, setHint] = useState(0);
  const [secs, setSecs] = useState(0);
  const rec = useRef<Recording | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const today = dayKey(new Date());
  const defaultWallet = a.wallets.find((w) => w.favorite)?.id ?? a.wallets[0]?.id ?? '';

  const stopRecording = (cancel: boolean) => {
    const r = rec.current;
    if (!r) return;
    rec.current = null;
    r.cancelled = cancel;
    if (r.mr.state !== 'inactive') r.mr.stop();
    r.stream.getTracks().forEach((tr) => tr.stop());
  };

  useEffect(() => {
    areaRef.current?.focus();
    // An open picker or dialog takes its own Escape (components/pickers).
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeQuickAdd(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); stopRecording(true); };
  }, []);
  useEffect(() => {
    if (phase !== 'idle' || error) return;
    const id = window.setInterval(() => setHint((h) => (h + 1) % HINTS.length), 4000);
    return () => window.clearInterval(id);
  }, [phase, error]);
  useEffect(() => {
    if (phase !== 'listening') return;
    const id = window.setInterval(() => setSecs((x) => x + 1), 1000);
    return () => window.clearInterval(id);
  }, [phase]);
  useEffect(() => { if (phase === 'listening' && secs >= MAX_SECONDS) stopRecording(false); }, [phase, secs]);

  const ctx = (): AiCtx => ({
    lang, currency: a.currency, today,
    categories: a.categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
    wallets: a.wallets.map((w) => ({ id: w.id, name: w.name, type: w.type })),
  });
  const fail = (e: unknown) => {
    setPhase('idle');
    setError(ERRORS[e instanceof AiFailure ? e.code : ''] ?? 'ai.err.failed');
  };
  const accept = (drafts: AiDraft[], source: TxSource) => {
    const usable = a.mode === 'expense' ? drafts.filter((d) => d.type === 'expense') : drafts;
    const skipped = drafts.length - usable.length;
    setPhase('idle');
    if (!usable.length) { setError(skipped ? 'ai.incomeSkipped' : 'ai.nothing'); return; }
    if (skipped) toast(t('ai.incomeSkippedN', { n: skipped }));
    setRows((r) => [...r, ...usable.map((d) => ({
      key: uid(), type: d.type, amount: d.amount ? String(d.amount) : '', title: d.title,
      categoryId: d.categoryId, walletId: d.walletId ?? defaultWallet, date: d.date, source,
    }))]);
    setText(''); setError(null); setView('review');
  };
  const parse = async (note: string, source: TxSource) => {
    setError(null); setPhase('thinking');
    try { accept(await parseNote(note, ctx()), source); } catch (e) { fail(e); }
  };
  const send = () => { const v = text.trim(); if (v && phase === 'idle') void parse(v, 'chat'); };

  const talk = async () => {
    if (phase === 'listening') { stopRecording(false); return; }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setError('ai.err.noMic'); return; }
    setError(null);
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { setError('ai.err.micDenied'); return; }
    const mr = new MediaRecorder(stream);
    const r: Recording = { mr, stream, chunks: [], cancelled: false };
    mr.ondataavailable = (e) => { if (e.data.size) r.chunks.push(e.data); };
    mr.onstop = async () => {
      if (r.cancelled) return;
      setPhase('thinking');
      try {
        const { text: heard, drafts } = await voiceNote(await recordingToWav(new Blob(r.chunks, { type: mr.mimeType })), voiceLang, ctx());
        const said = heard.trim();
        if (!said) { setPhase('idle'); setError('ai.err.silent'); return; }
        setText(said);
        accept(drafts, 'voice');
      } catch (e) { fail(e); }
    };
    rec.current = r;
    setSecs(0); setPhase('listening');
    mr.start();
  };

  const onFile = async (file?: File) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    setError(null); setPhase('thinking');
    try { accept(await scanReceipt(file, ctx()), 'scan'); } catch (e) { fail(e); }
  };
  const pickLang = (v: Lang) => {
    setVoiceLang(v);
    try { localStorage.setItem(VOICE_KEY, v); } catch { /* private mode */ }
  };

  // Consume a start request once, on open. Runs inside the click's user activation, so the file picker and mic prompt are allowed.
  useEffect(() => {
    const start = useQuickAdd.getState().start;
    if (!start) return;
    useQuickAdd.setState({ start: undefined });
    if (start.kind === 'edit' || start.kind === 'manual') return;
    if (start.kind === 'receipt') fileRef.current?.click();
    else if (start.kind === 'voice') void talk();
    else if (start.text.trim()) { setText(start.text); void parse(start.text.trim(), 'chat'); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const bubble: string = error ? t(error) : phase === 'listening' ? t('ai.listening') : phase === 'thinking' ? t('ai.thinking') : t(HINTS[hint]);
  const busy = phase !== 'idle';
  const mmss = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

  return (
    <div className="qa-backdrop" onClick={() => closeQuickAdd()}>
      <div className="qa-sheet" role="dialog" aria-modal="true" aria-label={t('ai.title')} onClick={(e) => e.stopPropagation()}>
        <div className="qa-head">
          {view === 'input' && (
            <button type="button" className="qa-lang qa-soft" disabled={busy}
              onClick={() => setPicker({ title: t('ai.voiceLang'), options: LANGS, value: voiceLang, onPick: (k) => pickLang(k as Lang) })}
              aria-label={t('ai.voiceLang')} aria-haspopup="dialog">
              <Icon d={MIC} />
              <span>{LANGS.find((l) => l.key === voiceLang)?.pill}</span>
              <Icon d={UPDOWN} />
            </button>
          )}
          <button className="qa-close" onClick={() => closeQuickAdd()} aria-label={t('common.close')}>✕</button>
        </div>
        {view === 'input' ? (
          <>
            <div className="qa-stage">
              <div className={`qa-bubble ${error ? 'err' : ''}`} role="status" aria-live="polite">{bubble}</div>
              <Cat mood={phase} />
            </div>
            <div className="qa-box">
              <Paws />
              <textarea
                ref={areaRef} value={text} maxLength={1000} disabled={busy} placeholder={t('ai.typeHere')} aria-label={t('ai.typeHere')}
                onChange={(e) => { setText(e.target.value); if (error) setError(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
              />
              <p className="qa-foot">{t('ai.reads')}</p>
            </div>
            <div className="qa-row">
              <button className={`qa-main ${phase}`} onClick={text.trim() && phase === 'idle' ? send : () => void talk()} disabled={phase === 'thinking'}>
                {phase === 'listening' ? <><span className="qa-rec" />{t('ai.stop')} · {mmss}</>
                  : phase === 'thinking' ? t('ai.reading')
                  : text.trim() ? <><Icon d={SEND} />{t('ai.send')}</>
                  : <><Icon d={MIC} />{t('ai.talk')}</>}
              </button>
              <button className="qa-side qa-soft" onClick={() => fileRef.current?.click()} disabled={busy}><Icon d={RECEIPT} />{t('ai.receipt')}</button>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
            </div>
            <button className="qa-hand qa-soft" onClick={() => setView('manual')}><Icon d={PEN} />{t('ai.byHand')}</button>
            {rows.length > 0 && <button className="qa-pending" onClick={() => setView('review')}>{t('ai.pending', { n: rows.length })} ›</button>}
          </>
        ) : view === 'manual' ? (
          <ManualForm editId={editId} prefill={prefill} openPicker={setPicker} openDate={(spec) => setOverlay({ kind: 'date', spec })} />
        ) : (
          <Review rows={rows} setRows={setRows} today={today} onMore={() => setView('input')} />
        )}
      </div>
      {overlay?.kind === 'options' && <OptionPicker spec={overlay.spec} onClose={() => setOverlay(null)} />}
      {overlay?.kind === 'date' && <DatePicker spec={overlay.spec} onClose={() => setOverlay(null)} />}
    </div>
  );
}

function Review({ rows, setRows, today, onMore }: { rows: Row[]; setRows: (f: (r: Row[]) => Row[]) => void; today: string; onMore: () => void }) {
  const { t } = useT();
  const a = useActive();
  const patch = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const remove = (key: string) => setRows((rs) => rs.filter((r) => r.key !== key));
  const ok = (r: Row) => parseAmountInput(r.amount) > 0 && !!r.walletId;
  const ready = rows.length > 0 && rows.every(ok);

  const save = () => {
    const st = useStore.getState();
    const ids = rows.map((r) => st.addTransaction({
      type: r.type, amount: parseAmountInput(r.amount), title: r.title.trim() || undefined, categoryId: r.categoryId,
      walletId: r.walletId, date: r.date, source: r.source,
    }));
    toast(t('ai.saved', { n: ids.length }), { label: t('common.undo'), run: () => { useStore.getState().deleteTransactions(ids); } });
    closeQuickAdd();
  };

  return (
    <div className="qa-review">
      <h3>{t('ai.review')}</h3>
      {!rows.length && <p className="muted">{t('ai.nothing')}</p>}
      <div className="qa-list">
        {rows.map((r) => {
          const cats = a.categories.filter((c) => c.kind === r.type);
          const cat = cats.find((c) => c.id === r.categoryId);
          return (
            <div key={r.key} className="qa-draft">
              <div className="qa-draft-top">
                <span className="emoji" aria-hidden="true" style={tint(cat?.color)}>{cat?.emoji ?? '🏷️'}</span>
                <input className="qa-title" value={r.title} placeholder={t('tx.title')} aria-label={t('tx.title')} onChange={(e) => patch(r.key, { title: e.target.value })} />
                <button className="qa-x" onClick={() => remove(r.key)} aria-label={t('common.delete')}>✕</button>
              </div>
              <div className="qa-grid">
                <input className={`qa-amount ${parseAmountInput(r.amount) > 0 ? '' : 'missing'}`} inputMode="decimal" placeholder={t('tx.amount')} aria-label={t('tx.amount')}
                  value={r.amount} onChange={(e) => patch(r.key, { amount: e.target.value })} />
                <Select label={t('tx.category')} value={r.categoryId ?? ''} onChange={(v) => patch(r.key, { categoryId: v || undefined })}
                  options={[{ key: '', label: t('common.uncategorized') }, ...cats.map((c) => ({ key: c.id, label: c.name, emoji: c.emoji }))]} />
                <Select label={t('tx.wallet')} value={r.walletId} onChange={(v) => patch(r.key, { walletId: v })}
                  options={a.wallets.map((w) => ({ key: w.id, label: w.name, emoji: w.emoji }))} />
                <DateField label={t('tx.date')} value={r.date} max={today} onChange={(v) => patch(r.key, { date: v || today })} />
              </div>
              {a.mode === 'cashflow' && (
                <div className="qa-type">
                  {(['expense', 'income'] as const).map((ty) => (
                    <button key={ty} className={`chip ${r.type === ty ? 'on' : ''}`}
                      onClick={() => patch(r.key, { type: ty, categoryId: ty === r.type ? r.categoryId : undefined })}>{t(`tx.${ty}`)}</button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {rows.length > 0 && !ready && <p className="qa-warn">{t('ai.needAmount')}</p>}
      <div className="qa-actions">
        <button className="qa-soft" onClick={onMore}>+ {t('ai.addMore')}</button>
        <button className="qa-main" onClick={save} disabled={!ready}>{t('ai.saveN', { n: rows.length })}</button>
      </div>
    </div>
  );
}

// "Fill in by hand" stays inside the sheet (oyenza /add/manual): amount card, title, category + wallet pickers,
// Today / Select Date, note, then a full-width Save pinned to the bottom.
const CHEVRON = 'M6 9l6 6 6-6';
const TRASH = 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6';
const CAL = 'M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z';
const FREQS: Frequency[] = ['daily', 'weekly', 'biweekly', 'monthly', 'bimonthly', 'quarterly', 'yearly'];

function ManualForm({ editId, prefill, openPicker, openDate }: { editId?: string; prefill?: ManualPrefill; openPicker: (p: PickerSpec) => void; openDate: (d: DateSpec) => void }) {
  const { t, lang } = useT();
  const a = useActive();
  // Edit mode (oyenza /add/manual?id=…): same form, prefilled, date on "Select Date", trash beside Save.
  const [ex] = useState(() => (editId ? useStore.getState().transactions.find((x) => x.id === editId) : undefined));
  const types: TxType[] = a.mode === 'expense' ? ['expense'] : ['expense', 'income', 'transfer'];
  const [type, setType] = useState<TxType>(ex?.type ?? 'expense');
  const [amount, setAmount] = useState(ex ? String(ex.amount) : prefill?.amount ? String(prefill.amount) : '');
  const [title, setTitle] = useState(ex?.title ?? prefill?.title ?? '');
  const cats = a.categories.filter((c) => c.kind === (type === 'income' ? 'income' : 'expense'));
  const [categoryId, setCategoryId] = useState(ex ? ex.categoryId ?? '' : cats[0]?.id ?? '');
  const [walletId, setWalletId] = useState(ex?.walletId ?? (prefill?.walletId && a.wallets.some((w) => w.id === prefill.walletId) ? prefill.walletId : undefined) ?? a.wallets.find((w) => w.favorite)?.id ?? a.wallets[0]?.id ?? '');
  const [toWalletId, setToWalletId] = useState(ex?.toWalletId ?? '');
  const [when, setWhen] = useState<'today' | 'pick' | 'recurring'>(prefill?.recurring ? 'recurring' : ex || (prefill?.date && dayKey(prefill.date) !== dayKey(new Date())) ? 'pick' : 'today');
  const [picked, setPicked] = useState(() => (ex ? new Date(ex.date) : prefill?.date ? new Date(prefill.date) : new Date()));
  const [start, setStart] = useState(() => new Date());
  const [freq, setFreq] = useState<Frequency>('monthly');
  const [note, setNote] = useState(ex?.note ?? '');
  const amountRef = useRef<HTMLInputElement>(null);
  useEffect(() => { amountRef.current?.focus(); }, []);

  const value = parseAmountInput(amount);
  const isTransfer = type === 'transfer';
  const valid = value > 0 && !!walletId && (!isTransfer || (!!toWalletId && toWalletId !== walletId));
  const loc = lang === 'id' ? 'id-ID' : 'en-US';
  const fmt = (d: Date) => `${d.toLocaleTimeString(loc, { hour: 'numeric', minute: '2-digit' })} - ${d.toLocaleDateString(loc, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}`;
  const pickDate = () => { setWhen('pick'); openDate({ title: t('mf.txDate'), value: picked, onPick: setPicked }); };
  const pickStart = () => openDate({ title: t('mf.startDate'), value: start, onPick: setStart });
  const cat = cats.find((c) => c.id === categoryId);
  const wallet = a.wallets.find((w) => w.id === walletId);
  const toWallet = a.wallets.find((w) => w.id === toWalletId);

  const switchType = (ty: TxType) => {
    setType(ty);
    if (ty === 'transfer' && when === 'recurring') setWhen('today');
    const next = a.categories.filter((c) => c.kind === (ty === 'income' ? 'income' : 'expense'));
    if (!next.some((c) => c.id === categoryId)) setCategoryId(next[0]?.id ?? '');
  };
  const save = () => {
    if (!valid) return;
    const st = useStore.getState();
    if (when === 'recurring') {
      // Same path as subscriptions: store a rule, then materialise anything already due (start today or earlier).
      const iso = start.toISOString();
      st.addRecurring({
        type, amount: Math.abs(value), walletId, categoryId: categoryId || undefined, title: title.trim() || cat?.name || t('mf.recurring'),
        frequency: freq, startDate: iso, nextDate: iso, active: true, anchor: dayKey(start),
      });
      st.runRecurring();
      toast(t('ai.saved', { n: 1 }));
      closeQuickAdd();
      return;
    }
    const fields = {
      type, amount: Math.abs(value), title: title.trim() || undefined, categoryId: isTransfer ? undefined : categoryId || undefined,
      walletId, toWalletId: isTransfer ? toWalletId : undefined, note: note.trim() || undefined,
      date: (when === 'today' ? new Date() : picked).toISOString(),
    };
    if (ex) { st.updateTransaction(ex.id, fields); closeQuickAdd(); return; }
    st.addTransaction({ ...fields, source: 'manual' });
    toast(t('ai.saved', { n: 1 }));
    closeQuickAdd();
  };
  const row = (icon: ReactNode, label: string, aria: string, spec: PickerSpec) => (
    <button type="button" className="mf-field mf-select" aria-label={`${aria}: ${label}`} onClick={() => openPicker(spec)}>
      {icon}
      <span className="mf-select-label">{label}</span>
      <span className="mf-chev" aria-hidden="true"><Icon d={CHEVRON} /></span>
    </button>
  );
  const walletOpts = (skip?: string) => a.wallets.filter((w) => w.id !== skip).map((w) => ({ key: w.id, label: w.name, emoji: w.emoji }));

  return (
    <div className="mf">
      <div className="mf-card">
        {types.length > 1 && (
          <div className="mf-seg" role="radiogroup" aria-label={t('tx.new')}>
            {types.map((ty) => (
              <button key={ty} type="button" role="radio" aria-checked={type === ty} className={type === ty ? 'on' : ''} onClick={() => switchType(ty)}>{t(`tx.${ty}`)}</button>
            ))}
          </div>
        )}
        <label className="mf-amount">
          <span className="mf-cur">{currencySymbol(a.currency)}</span>
          <input ref={amountRef} inputMode="decimal" placeholder="0" aria-label={t('tx.amount')} value={amount}
            style={{ width: `${Math.max(1, amount.length) + 0.4}ch` }}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))}
            onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
        </label>
        <input className="mf-field" value={title} maxLength={120} placeholder={t('mf.titlePh')} aria-label={t('tx.title')} onChange={(e) => setTitle(e.target.value)} />
        {!isTransfer && row(cat?.emoji && <span className="mf-emoji" aria-hidden="true">{cat.emoji}</span>, cat?.name ?? t('common.uncategorized'), t('tx.category'),
          { title: t('tx.category'), options: cats.map((c) => ({ key: c.id, label: c.name, emoji: c.emoji })), value: categoryId, onPick: setCategoryId })}
        {row(wallet && <WalletLogo wallet={wallet} size={22} />, wallet?.name ?? t('tx.wallet'), t('tx.wallet'),
          { title: t('tx.wallet'), options: walletOpts(), value: walletId, onPick: (k) => { setWalletId(k); if (k === toWalletId) setToWalletId(''); } })}
        {isTransfer && row(toWallet && <WalletLogo wallet={toWallet} size={22} />, toWallet?.name ?? t('tx.toWallet'), t('tx.toWallet'),
          { title: t('tx.toWallet'), options: walletOpts(walletId), value: toWalletId, onPick: setToWalletId })}
        <hr className="mf-sep" />
        <div className="mf-seg" role="radiogroup" aria-label={t('tx.date')}>
          {(isTransfer || ex ? (['today', 'pick'] as const) : (['today', 'pick', 'recurring'] as const)).map((w) => (
            <button key={w} type="button" role="radio" aria-checked={when === w} className={when === w ? 'on' : ''}
              onClick={() => (w === 'pick' ? pickDate() : setWhen(w))}>
              {t(w === 'today' ? 'mf.today' : w === 'pick' ? 'mf.pickDate' : 'mf.recurring')}
            </button>
          ))}
        </div>
        {when === 'today' && <p className="mf-when">{fmt(new Date())}</p>}
        {when === 'pick' && <button type="button" className="mf-when mf-when-btn" onClick={pickDate}>{fmt(picked)}</button>}
        {when === 'recurring' && (
          <>
            <span className="mf-label">{t('mf.startDate')}</span>
            <button type="button" className="mf-field mf-start" onClick={pickStart}><Icon d={CAL} />{fmt(start)}</button>
            <div className="mf-freq" role="radiogroup" aria-label={t('mf.repeats')}>
              {FREQS.map((f) => (
                <button key={f} type="button" role="radio" aria-checked={freq === f} className={freq === f ? 'on' : ''} onClick={() => setFreq(f)}>{t(`freq.${f}`)}</button>
              ))}
            </div>
          </>
        )}
      </div>
      {when !== 'recurring' && <textarea className="mf-note" rows={2} maxLength={500} value={note} placeholder={t('mf.notePh')} aria-label={t('tx.note')} onChange={(e) => setNote(e.target.value)} />}
      <div className="mf-foot">
        {ex && <button type="button" className="mf-del" aria-label={t('common.delete')} onClick={() => {
          const undo = useStore.getState().deleteTransactions([ex.id]);
          toast(t('tx.deleted', { n: 1 }), { label: t('common.undo'), run: undo }); closeQuickAdd();
        }}><Icon d={TRASH} /></button>}
        <button type="button" className="mf-save" disabled={!valid} onClick={save}>{t('common.save')}</button>
      </div>
    </div>
  );
}

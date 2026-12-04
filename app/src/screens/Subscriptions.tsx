// Subscriptions (§7.7). Layout follows oyenza.app/langganan: hero total + "Next" pill, bill calendar with service
// logos on bill days, "Your subscriptions" list on the left; "Next 30 days" on the right (desktop).
import { useMemo, useState } from 'react';
import { addDays, addMonths, endOfMonth, format, getDay, startOfMonth } from 'date-fns';
import { dayKey, parseAmountInput, parseDay } from '../lib/core';
import { SERVICES, billsBetween, defaultSubCategoryId, detectSubscriptions, nextBill, perMonth, subscriptionSummary, type Service, type Suggestion } from '../lib/insights';
import { useT } from '../lib/i18n';
import { SUB_CATEGORIES, useStore, type Cycle, type SubCategory, type Subscription } from '../store/store';
import { Bar, BigMoney, Empty, Modal, Money, Segmented, ServiceLogo, Tpl, useActive } from '../components/ui';
import { DateField, Select } from '../components/pickers';

const CYCLES: Cycle[] = ['weekly', 'monthly', 'quarterly', 'yearly'];
const SUFFIX: Record<Cycle, string> = { weekly: '/wk', monthly: '/mo', quarterly: '/3 mo', yearly: '/yr' };
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const findService = (id?: string) => (id ? SERVICES.find((x) => x.id === id) : undefined);

// Step 1 of adding: pick a service (oyenza "Add subscription" sheet).
function ServicePicker({ onPick }: { onPick: (svc: Service | null, name?: string) => void }) {
  const { t } = useT();
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const list = query ? SERVICES.filter((x) => x.name.toLowerCase().includes(query) || x.aliases.some((a) => a.includes(query))) : SERVICES;
  return (
    <>
      <div className="search-box"><span aria-hidden="true">⌕</span><input autoFocus value={q} placeholder={t('subs.searchPh')} onChange={(e) => setQ(e.target.value)} /></div>
      {!query && <p className="pick-label">{t('subs.popular')}</p>}
      <div className="pick-list">
        {list.map((svc) => (
          <button key={svc.id} type="button" className="pick-row" onClick={() => onPick(svc)}>
            <ServiceLogo id={svc.id} name={svc.name} size={38} />
            <span className="grow"><span className="pick-name">{svc.name}</span>
              <span className="pick-sub">{t(`subcat.${svc.category}`)}{svc.price ? <> · <Tpl k="subs.aMonth" vars={{ x: <Money value={svc.price} /> }} /></> : null}</span>
            </span>
          </button>
        ))}
        <button type="button" className="pick-row" onClick={() => onPick(null, q.trim())}>
          <span className="slogo slogo-add" style={{ width: 38, height: 38, borderRadius: 11 }} aria-hidden="true">＋</span>
          <span className="grow"><span className="pick-name">{query ? t('subs.customAdd', { q: q.trim() }) : t('subs.custom')}</span></span>
        </button>
      </div>
    </>
  );
}

function SubForm({ sub, draft, onClose }: { sub?: Subscription; draft?: Suggestion; onClose: () => void }) {
  const { t } = useT();
  const a = useActive();
  const s = useStore();
  const [picking, setPicking] = useState(!sub && !draft);
  const [service, setService] = useState(sub?.service ?? draft?.service?.id ?? '');
  const [name, setName] = useState(sub?.name ?? draft?.name ?? '');
  const [amount, setAmount] = useState(sub ? String(sub.amount) : draft ? String(draft.amount) : '');
  const [cycle, setCycle] = useState<Cycle>(sub?.cycle ?? draft?.cycle ?? 'monthly');
  const [anchor, setAnchor] = useState(sub?.anchor ?? draft?.anchor ?? dayKey(new Date()));
  const [since, setSince] = useState(sub?.since ?? '');
  const [category, setCategory] = useState<SubCategory>(sub?.category ?? draft?.category ?? 'other');
  const [notes, setNotes] = useState(sub?.notes ?? '');
  const [log, setLog] = useState(sub ? !!sub.recurringId : !!a.wallets.length);
  const [walletId, setWalletId] = useState(a.wallets[0]?.id ?? '');

  const pick = (svc: Service | null, typed?: string) => {
    setService(svc?.id ?? '');
    setName(svc?.name ?? typed ?? '');
    setCategory(svc?.category ?? 'other');
    if (svc?.price && !amount) setAmount(String(svc.price));
    setPicking(false);
  };
  const save = () => {
    const value = parseAmountInput(amount);
    if (!name.trim() || value <= 0) return;
    const svc = findService(service);
    const fields = { name: name.trim(), service: service || undefined, amount: value, cycle, anchor, since: since || undefined, category, notes: notes.trim() || undefined, active: sub?.active ?? true };
    const logTo = log && walletId ? { walletId, categoryId: defaultSubCategoryId(a.categories, svc) } : undefined;
    if (sub) s.updateSubscription(sub.id, fields, logTo ?? (sub.recurringId && !log ? null : undefined));
    else s.addSubscription(fields, logTo);
    onClose();
  };

  if (picking) return <Modal title={t('subs.add')} onClose={onClose} className="sheet"><ServicePicker onPick={pick} /></Modal>;
  return (
    <Modal title={t('subs.subscription')} onClose={onClose} onBack={sub ? onClose : () => setPicking(true)} className="sheet">
      <div className="svc-head">
        <ServiceLogo id={service || undefined} name={name} size={54} />
        <div><div className="svc-name">{name || '—'}</div><div className="svc-cat">{t(`subcat.${category}`)}</div>
          {!sub && <button type="button" className="link-btn" onClick={() => setPicking(true)}>{t('subs.change')}</button>}</div>
      </div>
      <div className="amount-hero">
        <span className="muted">{t('subs.eachBill')}</span>
        <div className="amount-field"><span className="cur">Rp</span><input inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={t('subs.eachBill')} /></div>
      </div>
      <p className="field-label">{t('subs.bills')}</p>
      <Segmented value={cycle} onChange={setCycle} options={CYCLES.map((c) => ({ value: c, label: t(`subs.cycleShort.${c}`) }))} />
      <label>{t('subs.name')}<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>{t('subs.nextBill')}<DateField label={t('subs.nextBill')} value={anchor} onChange={setAnchor} /></label>
      <label>{t('tx.category')}<Select<SubCategory> label={t('tx.category')} value={category} onChange={setCategory} options={SUB_CATEGORIES.map((c) => ({ key: c, label: t(`subcat.${c}`) }))} /></label>
      <label className="switch-row">
        <span className="switch-ico" aria-hidden="true">⇄</span>
        <span className="grow"><span className="switch-title">{t('subs.logTitle')}</span><span className="switch-sub">{t('subs.logBody')}</span></span>
        <input type="checkbox" className="switch" checked={log} onChange={(e) => setLog(e.target.checked)} />
      </label>
      {log && <label>{t('subs.paidFrom')}<Select label={t('subs.paidFrom')} value={walletId} onChange={setWalletId} options={a.wallets.map((w) => ({ key: w.id, label: w.name, emoji: w.emoji }))} /></label>}
      <label>{t('subs.since')}<DateField label={t('subs.since')} clearable value={since} onChange={setSince} /></label>
      <label>{t('subs.notes')}<input value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      <button className="primary wide save-btn" onClick={save}>{t('common.save')}</button>
      {sub && (
        <div className="actions">
          <button className="ghost" onClick={() => { s.updateSubscription(sub.id, { active: !sub.active }); onClose(); }}>{sub.active ? t('subs.pause') : t('subs.resume')}</button>
          <button className="danger" onClick={() => { s.deleteSubscription(sub.id); onClose(); }}>{t('common.delete')}</button>
        </div>
      )}
    </Modal>
  );
}

export default function Subscriptions() {
  const { t } = useT();
  const a = useActive();
  const s = useStore();
  const [form, setForm] = useState<{ sub?: Subscription; draft?: Suggestion } | null>(null);
  const [monthOffset, setMonthOffset] = useState(0);
  const [day, setDay] = useState<string | null>(null);
  const sum = subscriptionSummary(a.subscriptions);
  const found = useMemo(() => detectSubscriptions(a.transactions, a.subscriptions, a.settings.hiddenSuggestions), [a.transactions, a.subscriptions, a.settings.hiddenSuggestions]);

  const month = addMonths(startOfMonth(new Date()), monthOffset);
  const active = useMemo(() => a.subscriptions.filter((x) => x.active), [a.subscriptions]);
  const billsInMonth = useMemo(() => {
    const m = new Map<string, Subscription[]>();
    for (const sub of active) for (const d of billsBetween(sub, month, addDays(endOfMonth(month), 1))) m.set(d, [...(m.get(d) ?? []), sub]);
    return m;
  }, [active, monthOffset]); // eslint-disable-line react-hooks/exhaustive-deps
  const todayKey = dayKey(new Date());
  const today = parseDay(todayKey);
  const upcoming = active.flatMap((sub) => billsBetween(sub, today, addDays(today, 30)).map((d) => ({ d, sub }))).sort((x, y) => x.d.localeCompare(y.d) || y.sub.amount - x.sub.amount);
  const upcomingTotal = upcoming.reduce((acc, x) => acc + x.sub.amount, 0);
  const byCat = SUB_CATEGORIES.map((c) => ({ c, v: active.filter((x) => x.category === c).reduce((acc, x) => acc + perMonth(x), 0) })).filter((x) => x.v > 0).sort((x, y) => y.v - x.v);
  const lead = (getDay(month) + 6) % 7; // Monday-first grid
  const days = Array.from({ length: endOfMonth(month).getDate() }, (_, i) => dayKey(addDays(month, i)));
  const list = [...a.subscriptions].sort((x, y) => Number(y.active) - Number(x.active) || (nextBill(x) ?? '9').localeCompare(nextBill(y) ?? '9'));

  return (
    <div className="screen subs">
      <div className="page-head">
        <h1 className="page-title">{t('subs.title')}</h1>
        <button className="add-wallet" onClick={() => setForm({})}><span aria-hidden="true">＋</span> {t('subs.add')}</button>
      </div>
      {!a.subscriptions.length && !found.length ? (
        <Empty title={t('subs.emptyTitle')} body={t('subs.emptyBody')} action={<button className="primary" onClick={() => setForm({})}>{t('subs.add')}</button>} />
      ) : (
        <div className="two-col">
          <div className="col-main">
            <header className="subs-hero">
              <p className="hero-label">{t('subs.perMonth')}</p>
              <BigMoney value={sum.monthly} />
              <p className="hero-line"><Tpl k="subs.line" vars={{ n: sum.count, y: <Money value={sum.yearly} short /> }} /></p>
              {sum.next && (
                <button type="button" className="next-pill" onClick={() => setForm({ sub: sum.next!.s })}>
                  <ServiceLogo id={sum.next.s.service} name={sum.next.s.name} size={26} />
                  <span><Tpl k="subs.next" vars={{ name: sum.next.s.name, amount: <Money value={sum.next.s.amount} />, when: format(parseDay(sum.next.date!), 'd MMM') }} /></span>
                </button>
              )}
            </header>

            <section className="bill-cal">
              <div className="bill-cal-head">
                <div><h2 className="r-title">{t('subs.calendar')}</h2><p className="hero-line">{t('subs.tapDay')}</p></div>
                <div className="month-step">
                  <button type="button" aria-label={t('reports.prev')} onClick={() => setMonthOffset((o) => o - 1)}>‹</button>
                  <strong>{format(month, 'MMM yyyy')}</strong>
                  <button type="button" aria-label={t('reports.next')} onClick={() => setMonthOffset((o) => o + 1)}>›</button>
                </div>
              </div>
              <div className="bc-head">{WEEKDAYS.map((w) => <span key={w}>{w}</span>)}</div>
              <div className="bc-grid">
                {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
                {days.map((d) => {
                  const bills = billsInMonth.get(d) ?? [];
                  return (
                    <button key={d} type="button" className={`bc-cell ${bills.length ? 'has' : ''} ${d === todayKey ? 'today' : ''} ${day === d ? 'on' : ''}`} onClick={() => setDay(d === day ? null : d)}>
                      <span className="bc-num">{parseDay(d).getDate()}</span>
                      {bills.length > 0 && (
                        <span className="bc-logos">
                          {bills.slice(0, 3).map((x) => <ServiceLogo key={x.id} id={x.service} name={x.name} size={20} />)}
                          {bills.length > 3 && <span className="bc-more">+{bills.length - 3}</span>}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {day && (
                <div className="list-card bc-day">
                  {(billsInMonth.get(day) ?? []).map((x) => (
                    <button key={x.id} type="button" className="list-row" onClick={() => setForm({ sub: x })}>
                      <ServiceLogo id={x.service} name={x.name} size={32} />
                      <span className="grow"><span className="lr-name">{x.name}</span><span className="lr-sub">{format(parseDay(day), 'EEE, d MMM')}</span></span>
                      <Money value={x.amount} className="lr-amt" />
                    </button>
                  ))}
                  {!billsInMonth.get(day) && <p className="muted small bc-none">{t('subs.noBills')} · {format(parseDay(day), 'EEE, d MMM')}</p>}
                </div>
              )}
            </section>

            {list.length > 0 && <h2 className="r-title list-title">{t('subs.yours')}</h2>}
            {list.length > 0 && <div className="list-card">
              {list.map((x) => {
                const nb = nextBill(x);
                return (
                  <button key={x.id} type="button" className={`list-row big ${x.active ? '' : 'paused'}`} onClick={() => setForm({ sub: x })}>
                    <ServiceLogo id={x.service} name={x.name} size={44} />
                    <span className="grow"><span className="lr-name">{x.name}</span>
                      <span className="lr-sub">{t(`subs.cycleShort.${x.cycle}`)}{x.active && nb ? ` · ${format(parseDay(nb), 'd MMM')}` : ''}{!x.active ? ` · ${t('subs.paused')}` : ''}{x.recurringId ? ' · ⇄' : ''}</span>
                    </span>
                    <span className="lr-amt"><Money value={x.amount} />{x.cycle !== 'monthly' && <span className="muted small">{SUFFIX[x.cycle]}</span>}</span>
                    <span className="src-chev" aria-hidden="true">›</span>
                  </button>
                );
              })}
            </div>}
          </div>

          <aside className="col-side">
            <h2 className="r-title">{t('subs.upcoming')}</h2>
            <p className="hero-line side-sub"><Money value={upcomingTotal} /></p>
            {upcoming.length > 0 ? (
              <div className="list-card">
                {upcoming.map(({ d, sub }) => (
                  <button key={sub.id + d} type="button" className="list-row" onClick={() => setForm({ sub })}>
                    <ServiceLogo id={sub.service} name={sub.name} size={32} />
                    <span className="grow"><span className="lr-name">{sub.name}</span><span className="lr-sub">{format(parseDay(d), 'EEE, d MMM')}</span></span>
                    <Money value={sub.amount} className="lr-amt" />
                  </button>
                ))}
              </div>
            ) : <p className="muted small">{t('subs.noBills')}</p>}

            {byCat.length > 0 && (
              <>
                <h2 className="r-title side-title">{t('subs.byCategory')}</h2>
                <div className="list-card pad">
                  {byCat.map(({ c, v }) => (
                    <div key={c} className="cat-line">
                      <div className="row-line"><span>{t(`subcat.${c}`)}</span><span><Money value={v} /><span className="muted small">/mo</span></span></div>
                      <Bar value={v} max={byCat[0].v} />
                    </div>
                  ))}
                </div>
              </>
            )}

            {found.length > 0 && (
              <>
                <h2 className="r-title side-title">{t('subs.found')}</h2>
                <p className="hero-line side-sub">{t('subs.foundBody')}</p>
                <div className="list-card">
                  {found.map((f) => (
                    <div key={f.key} className="list-row">
                      <ServiceLogo id={f.service?.id} name={f.name} size={32} />
                      <span className="grow"><span className="lr-name">{f.name}</span><span className="lr-sub">{f.count}× · {t(`subs.cycleShort.${f.cycle}`)} · <Money value={f.amount} /></span></span>
                      <button className="ghost small-btn" onClick={() => s.updateSettings({ hiddenSuggestions: { ...a.settings.hiddenSuggestions, [f.key]: true } })}>{t('subs.hide')}</button>
                      <button className="primary small-btn" onClick={() => setForm({ draft: f })}>{t('common.add')}</button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </aside>
        </div>
      )}
      {form && <SubForm sub={form.sub} draft={form.draft} onClose={() => setForm(null)} />}
    </div>
  );
}

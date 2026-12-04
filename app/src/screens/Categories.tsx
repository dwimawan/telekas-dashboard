// Settings → Category & Budget: list by kind, inline budget, and create / edit / delete (CLONE_SPEC §3.6, TX-5, §8.6).
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { parseAmountInput } from '../lib/core';
import { CATEGORY_COLORS, CATEGORY_EMOJIS, CATEGORY_NAME_MAX, categoryNameError, categoryUsage, firstEmoji } from '../lib/categoryModel';
import { useT } from '../lib/i18n';
import { useStore, type Category } from '../store/store';
import { Card, Empty, Modal, Segmented, tint, toast, useActive } from '../components/ui';
import { askConfirm } from '../components/pickers';
import { SaveButton, Sheet } from '../components/sheet';

type Kind = Category['kind'];

export function CategoriesPage() {
  const { t } = useT();
  const a = useActive();
  const update = useStore((s) => s.updateCategory);
  const [params] = useSearchParams();
  const [kind, setKind] = useState<Kind>(params.get('kind') === 'income' ? 'income' : 'expense');
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const list = a.categories.filter((c) => c.kind === kind);
  return (
    <>
      <Sheet title={t('st.categoryBudget')} back footer={<SaveButton label={t('cat.add')} disabled={!a.space} onPress={() => setEditing('new')} />}>
        <Segmented<Kind> value={kind} onChange={setKind} options={[{ value: 'expense', label: t('tx.expense') }, { value: 'income', label: t('tx.income') }]} />
        {list.length === 0 ? <Empty title={t('cat.empty')} /> : (
          <Card>
            {list.map((c) => (
              <div key={c.id} className="row">
                <button type="button" className="cat-edit" aria-label={`${t('common.edit')}: ${c.name}`} onClick={() => setEditing(c)}>
                  <span className="emoji" style={tint(c.color)}>{c.emoji}</span><span className="grow">{c.name}</span><span className="chev" aria-hidden="true">›</span>
                </button>
                {kind === 'expense' && (
                  // Uncontrolled input: the key remounts it when the budget changes from the editor or from sync.
                  <input key={c.budget ?? ''} className="budget-input" inputMode="decimal" aria-label={`${t('home.budget')}: ${c.name}`} placeholder={t('home.budget')} defaultValue={c.budget ?? ''}
                    onBlur={(e) => { const budget = parseAmountInput(e.target.value) || undefined; if (budget !== c.budget) update(c.id, { budget }); }} />
                )}
              </div>
            ))}
          </Card>
        )}
      </Sheet>
      {editing && <CategoryEditor category={editing === 'new' ? undefined : editing} kind={kind} onClose={() => setEditing(null)} />}
    </>
  );
}

function CategoryEditor({ category, kind, onClose }: { category?: Category; kind: Kind; onClose: () => void }) {
  const { t } = useT();
  const a = useActive();
  const s = useStore();
  const [name, setName] = useState(category?.name ?? '');
  const [emoji, setEmoji] = useState(category?.emoji ?? '🏷️');
  const [color, setColor] = useState(category?.color ?? CATEGORY_COLORS[0]);
  const [budget, setBudget] = useState(category?.budget ? String(category.budget) : '');
  const error = categoryNameError(name, kind, a.categories, category?.id);
  // A category made elsewhere (import, bot) may carry a colour outside the presets: keep it selectable.
  const [colors] = useState(() => (CATEGORY_COLORS.includes(color) ? CATEGORY_COLORS : [color, ...CATEGORY_COLORS]));

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (error) return;
    const fields = { name: name.trim(), emoji, color, budget: kind === 'expense' ? parseAmountInput(budget) || undefined : undefined };
    if (category) s.updateCategory(category.id, fields); else s.addCategory({ kind, ...fields });
    onClose();
  };
  const remove = async () => {
    if (!category) return;
    const use = categoryUsage(category.id, a.transactions, a.recurring);
    if (!await askConfirm(t('cat.deleteConfirm', { name: category.name, n: use.transactions, r: use.recurring }), { ok: t('common.delete'), danger: true })) return;
    useStore.getState().deleteCategory(category.id);
    toast(t('cat.deleted', { name: category.name }));
    onClose();
  };

  return (
    <Modal title={t(category ? 'cat.edit' : 'cat.add')} onClose={onClose}>
      <form className="cat-form" onSubmit={save}>
        <label>{t('cat.name')}<input autoFocus value={name} maxLength={CATEGORY_NAME_MAX} onChange={(e) => setName(e.target.value)} /></label>
        {error === 'duplicate' && <p className="cat-error" role="alert">{t('cat.duplicate')}</p>}
        <span>{t('cat.icon')}</span>
        <div className="cat-emojis" role="group" aria-label={t('cat.icon')}>
          {CATEGORY_EMOJIS.map((x) => <button key={x} type="button" aria-pressed={x === emoji} onClick={() => setEmoji(x)}>{x}</button>)}
        </div>
        <div className="cat-custom">
          <span className="emoji" style={tint(color)}>{emoji}</span>
          <input value="" placeholder={t('cat.customEmoji')} aria-label={t('cat.customEmoji')} onChange={(e) => { const x = firstEmoji(e.target.value); if (x) setEmoji(x); }} />
        </div>
        <span>{t('cat.color')}</span>
        <div className="cat-colors" role="group" aria-label={t('cat.color')}>
          {colors.map((x) => <button key={x} type="button" aria-label={x} aria-pressed={x === color} style={{ background: x }} onClick={() => setColor(x)} />)}
        </div>
        {kind === 'expense' && <label>{t('home.budget')}<input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} /></label>}
        <div className="actions">
          {category && <button type="button" className="danger cat-delete" onClick={remove}>{t('common.delete')}</button>}
          <button type="button" className="ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="primary" disabled={!!error}>{t('common.save')}</button>
        </div>
      </form>
    </Modal>
  );
}

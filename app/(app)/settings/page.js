"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronLeft, Plus, Trash2 } from "lucide-react";
import { useDashboard } from "@/components/dashboard-provider";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AI_PROVIDER_OPTIONS, BUILT_IN_CATEGORIES, WEEK_DAY_OPTIONS } from "@/lib/settings-schema";
import { cn } from "@/lib/utils";

const SELECT_CLASS = "h-11 w-full rounded-[14px] bg-secondary px-4 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export default function SettingsPage() {
  const { settingsState, applySettings, reloadSettings, settingsError } = useDashboard();
  const [notice, setNotice] = useState("");

  let content;
  if (!settingsState) {
    content = <Skeleton className="h-64 rounded-card-lg" />;
  } else if (!settingsState.configured) {
    content = (
      <Card className="rounded-card-lg p-4 text-sm font-semibold text-muted-foreground">
        {settingsError ||
          "Penyimpanan pengaturan belum disiapkan. Jalankan migrasi telekas_settings di Supabase, lalu muat ulang halaman ini."}
      </Card>
    );
  } else {
    content = (
      <SettingsForm
        key={settingsState.updatedAt}
        notice={notice}
        state={settingsState}
        onSaved={(next) => {
          applySettings(next);
          setNotice("Pengaturan tersimpan.");
        }}
        onReload={reloadSettings}
        onEdit={() => setNotice("")}
      />
    );
  }

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5">
      <div className="flex items-center gap-2">
        <Link href="/profile" aria-label="Kembali ke profil" className="rounded-full p-1.5 text-muted-foreground hover:text-foreground">
          <ChevronLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-2xl font-extrabold">Pengaturan</h1>
      </div>
      {content}
    </div>
  );
}

function Section({ title, hint, children }) {
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-0.5 pl-1">
        <h2 className="text-[15px] font-extrabold">{title}</h2>
        <p className="text-xs font-semibold text-muted-foreground">{hint}</p>
      </div>
      <Card className="flex flex-col gap-3 rounded-card-lg p-4">{children}</Card>
    </section>
  );
}

function IconButton({ label, className, ...props }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn("shrink-0 rounded-full p-2 text-muted-foreground hover:text-foreground disabled:opacity-30", className)}
      {...props}
    />
  );
}

function AiProviderSection({ value, onChange }) {
  // Which providers have an API key on the server; null while unknown.
  const [keys, setKeys] = useState(null);
  useEffect(() => {
    fetch("/api/ai")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setKeys(data?.providers ?? null))
      .catch(() => {});
  }, []);

  return (
    <Section title="Input AI" hint="Pembaca input suara & teks di menu Transaksi. Berlaku untuk semua pengguna.">
      {AI_PROVIDER_OPTIONS.map(([id, label, note]) => (
        <label key={id} className="flex cursor-pointer items-start gap-3">
          <input
            type="radio"
            name="ai-provider"
            className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
            checked={value === id}
            onChange={() => onChange(id)}
          />
          <span className="flex flex-col gap-0.5">
            <span className="text-sm font-bold">{label}</span>
            <span className="text-xs font-semibold text-muted-foreground">{note}</span>
            {keys && !keys[id] && (
              <span className="text-xs font-bold text-destructive">API key belum dipasang di server</span>
            )}
          </span>
        </label>
      ))}
    </Section>
  );
}

function SettingsForm({ state, notice, onSaved, onReload, onEdit }) {
  const nextId = useRef(0);
  const withId = (item) => ({ ...item, id: nextId.current++ });

  const [draft, setDraft] = useState(() => {
    const { settings } = state;
    const sources = settings.sources.map((name) => withId({ name }));
    return {
      aiProvider: settings.aiProvider,
      monthlyStartDay: settings.monthlyStartDay,
      weekStartDay: settings.weekStartDay,
      sources,
      defaultId: sources.find((s) => s.name === settings.defaultSource)?.id ?? sources[0]?.id,
      categories: settings.categories.map((c) =>
        withId({ name: c.name, keywords: c.keywords.join(", "), builtIn: BUILT_IN_CATEGORIES.includes(c.name) })
      ),
    };
  });
  const [openId, setOpenId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);

  const update = (patch) => {
    onEdit();
    setDraft((prev) => ({ ...prev, ...patch }));
  };
  const updateItem = (key, id, patch) =>
    update({ [key]: draft[key].map((item) => (item.id === id ? { ...item, ...patch } : item)) });
  const removeItem = (key, id) => update({ [key]: draft[key].filter((item) => item.id !== id) });

  const addSource = () => update({ sources: [...draft.sources, withId({ name: "" })] });
  const addCategory = () => {
    const category = withId({ name: "", keywords: "", builtIn: false });
    update({ categories: [category, ...draft.categories] });
    setOpenId(category.id);
  };
  const move = (index, delta) => {
    const categories = [...draft.categories];
    [categories[index], categories[index + delta]] = [categories[index + delta], categories[index]];
    update({ categories });
  };

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setConflict(false);
    const settings = {
      aiProvider: draft.aiProvider,
      monthlyStartDay: draft.monthlyStartDay,
      weekStartDay: draft.weekStartDay,
      sources: draft.sources.map((s) => s.name.trim()),
      defaultSource: draft.sources.find((s) => s.id === draft.defaultId)?.name.trim() ?? "",
      categories: draft.categories.map((c) => ({
        name: c.name.trim(),
        keywords: c.keywords.split(/[,\n]/).map((k) => k.trim()).filter(Boolean),
      })),
    };
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings, updatedAt: state.updatedAt }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setConflict(res.status === 409);
        throw new Error(data.error || "Gagal menyimpan pengaturan");
      }
      onSaved(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      <AiProviderSection value={draft.aiProvider} onChange={(aiProvider) => update({ aiProvider })} />

      <Section title="Periode" hint="Dipakai dashboard dan laporan bot.">
        <label className="flex flex-col gap-1.5 text-[13px] font-bold text-muted-foreground">
          Tanggal awal periode bulanan
          <select
            className={SELECT_CLASS}
            value={draft.monthlyStartDay}
            onChange={(e) => update({ monthlyStartDay: Number(e.target.value) })}
          >
            {Array.from({ length: 28 }, (_, i) => i + 1).map((day) => (
              <option key={day} value={day}>Tanggal {day}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-bold text-muted-foreground">
          Hari pertama dalam seminggu
          <select className={SELECT_CLASS} value={draft.weekStartDay} onChange={(e) => update({ weekStartDay: e.target.value })}>
            {WEEK_DAY_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      </Section>

      <Section title="Sumber dana" hint="Di bot ditulis @nama. Titik hijau = dipakai kalau pesan tanpa @.">
        {draft.sources.map((source) => (
          <div key={source.id} className="flex items-center gap-2">
            <input
              type="radio"
              name="default-source"
              aria-label={`Jadikan ${source.name || "baris ini"} default`}
              className="h-4 w-4 shrink-0 accent-primary"
              checked={draft.defaultId === source.id}
              onChange={() => update({ defaultId: source.id })}
            />
            <Input
              aria-label="Nama sumber dana"
              required
              maxLength={32}
              pattern="[A-Za-z0-9_\-]+"
              title="Huruf, angka, - atau _ (tanpa spasi)"
              value={source.name}
              onChange={(e) => updateItem("sources", source.id, { name: e.target.value })}
            />
            <IconButton
              label={`Hapus ${source.name || "sumber dana"}`}
              disabled={draft.defaultId === source.id}
              onClick={() => removeItem("sources", source.id)}
            >
              <Trash2 className="h-4 w-4" />
            </IconButton>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={addSource}>
          <Plus className="h-4 w-4" /> Sumber dana
        </Button>
      </Section>

      <Section
        title="Kategori & kata kunci"
        hint="Bot memeriksa dari atas ke bawah; kategori pertama yang kata kuncinya ada di pesan yang dipakai. Mengubah daftar ini tidak mengubah transaksi lama."
      >
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={addCategory}>
          <Plus className="h-4 w-4" /> Kategori
        </Button>
        {draft.categories.map((category, index) => {
          const count = category.keywords.split(/[,\n]/).filter((k) => k.trim()).length;
          const open = openId === category.id;
          return (
            <div key={category.id} className="flex flex-col gap-2 border-t border-secondary pt-3">
              <div className="flex items-center gap-1">
                <Input
                  aria-label="Nama kategori"
                  required
                  maxLength={64}
                  readOnly={category.builtIn}
                  className={cn(category.builtIn && "opacity-60")}
                  value={category.name}
                  onChange={(e) => updateItem("categories", category.id, { name: e.target.value })}
                />
                <IconButton label="Naikkan prioritas" disabled={index === 0} onClick={() => move(index, -1)}>
                  <ArrowUp className="h-4 w-4" />
                </IconButton>
                <IconButton label="Turunkan prioritas" disabled={index === draft.categories.length - 1} onClick={() => move(index, 1)}>
                  <ArrowDown className="h-4 w-4" />
                </IconButton>
                <IconButton label="Hapus kategori" disabled={category.builtIn} onClick={() => removeItem("categories", category.id)}>
                  <Trash2 className="h-4 w-4" />
                </IconButton>
              </div>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : category.id)}
                className="self-start text-xs font-bold text-primary hover:underline"
              >
                {open ? "Tutup kata kunci" : `Kata kunci (${count})`}
              </button>
              {open && (
                <textarea
                  aria-label={`Kata kunci ${category.name}`}
                  rows={5}
                  placeholder="pisahkan dengan koma, mis. bensin, spbu, parkir"
                  className="w-full rounded-[14px] bg-secondary px-4 py-3 text-sm font-semibold text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={category.keywords}
                  onChange={(e) => updateItem("categories", category.id, { keywords: e.target.value })}
                />
              )}
            </div>
          );
        })}
      </Section>

      <div className="sticky bottom-24 flex flex-col gap-2 lg:bottom-4">
        {notice && (
          <div role="status" className="rounded-xl border border-primary/30 bg-background px-4 py-3 text-sm font-semibold text-primary">
            {notice}
          </div>
        )}
        {error && (
          <div role="alert" className="rounded-xl border border-destructive/30 bg-background px-4 py-3 text-sm text-destructive">
            {error}
            {conflict && (
              <button type="button" onClick={onReload} className="ml-2 font-bold underline">
                Muat ulang
              </button>
            )}
          </div>
        )}
        <Button type="submit" size="lg" disabled={saving}>
          {saving ? "Menyimpan…" : "Simpan pengaturan"}
        </Button>
      </div>
    </form>
  );
}

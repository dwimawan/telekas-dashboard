"use client";

import { useMemo, useState } from "react";
import { useDashboard } from "@/components/dashboard-provider";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn, formatRupiah } from "@/lib/utils";
import { toISODate } from "@/lib/dates";

const JENIS = ["Pengeluaran", "Pemasukan"];

// Add / edit / delete sheet. `target` is null (closed), { tx: null } (new),
// { tx } (edit) or { tx, confirmDelete: true }. Mount with a fresh `key` per open.
export default function TransactionSheet({ target, onClose }) {
  return (
    <Sheet open={!!target} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="lg:mx-auto lg:max-w-lg">
        {target && <TransactionForm target={target} onClose={onClose} />}
      </SheetContent>
    </Sheet>
  );
}

function Field({ label, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-[13px] font-bold text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

// Autocomplete lists used by TransactionFields; render once per sheet.
export function TransactionDatalists() {
  const { cycleTx, wideTx, settings } = useDashboard();
  const options = useMemo(() => {
    const all = [...wideTx, ...cycleTx];
    const unique = (key) => [...new Set(all.map((t) => t[key]).filter(Boolean))].sort();
    // Managed lists from Pengaturan; history is only the fallback.
    const categories = settings?.categories.map((c) => c.name) ?? [];
    const sources = settings?.sources ?? [];
    return {
      kategori: categories.length ? categories : unique("kategori"),
      source: sources.length ? sources : unique("source"),
    };
  }, [cycleTx, wideTx, settings]);

  return Object.entries(options).map(([key, values]) => (
    <datalist key={key} id={`tx-${key}`}>
      {values.map((value) => (
        <option key={value} value={value} />
      ))}
    </datalist>
  ));
}

// The editable fields of one transaction. `onChange` receives a partial patch.
export function TransactionFields({ value, onChange }) {
  const set = (key) => (e) => onChange({ [key]: e.target.value });
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        {JENIS.map((jenis) => (
          <button
            key={jenis}
            type="button"
            aria-pressed={value.jenis === jenis}
            onClick={() => onChange({ jenis })}
            className={cn(
              "rounded-full border px-4 py-2 text-[13px] font-bold",
              value.jenis === jenis
                ? "border-primary bg-primary text-primary-foreground"
                : "border-input bg-secondary text-secondary-foreground"
            )}
          >
            {jenis}
          </button>
        ))}
      </div>
      <Field label="Nominal (Rp)">
        <Input type="number" inputMode="numeric" min="1" step="1" required value={value.nominal} onChange={set("nominal")} />
      </Field>
      <Field label="Keterangan">
        <Input maxLength={500} value={value.keterangan} onChange={set("keterangan")} />
      </Field>
      <Field label="Tanggal">
        <Input type="date" required className="[color-scheme:dark]" value={value.tanggal} onChange={set("tanggal")} />
      </Field>
      <Field label="Kategori">
        <Input list="tx-kategori" maxLength={64} required value={value.kategori} onChange={set("kategori")} />
      </Field>
      <Field label="Sumber dana">
        <Input list="tx-source" maxLength={64} required value={value.source} onChange={set("source")} />
      </Field>
    </>
  );
}

function TransactionForm({ target, onClose }) {
  const { tx } = target;
  const { reload } = useDashboard();
  const [form, setForm] = useState(() => ({
    jenis: tx?.jenis || "Pengeluaran",
    tanggal: tx?.tanggal || toISODate(new Date()),
    nominal: tx ? String(tx.nominal) : "",
    keterangan: tx?.keterangan || "",
    kategori: tx?.kategori || "",
    source: tx?.source || "",
  }));
  const [confirmDelete, setConfirmDelete] = useState(!!target.confirmDelete);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function send(method, body) {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(tx ? `/api/transactions/${tx.id}` : "/api/transactions", {
        method,
        headers: { "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (res.status === 404) await reload();
        throw new Error(data.error || "Gagal menyimpan perubahan");
      }
      await reload();
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  function submit(e) {
    e.preventDefault();
    send(tx ? "PATCH" : "POST", { ...form, nominal: Number(form.nominal) });
  }

  const title = confirmDelete ? "Hapus transaksi?" : tx ? "Edit transaksi" : "Tambah transaksi";

  return (
    <>
      <SheetHeader>
        <SheetTitle>{title}</SheetTitle>
        <button type="button" onClick={onClose} className="text-sm font-bold text-muted-foreground">
          Tutup
        </button>
      </SheetHeader>
      <SheetDescription className={confirmDelete || tx ? "" : "sr-only"}>
        {confirmDelete
          ? `${tx.keterangan || tx.kategori} · ${formatRupiah(tx.nominal)} · ${tx.tanggal}`
          : tx
            ? `Dibuat oleh ${tx.createdBy}`
            : "Isi data transaksi baru"}
      </SheetDescription>

      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {confirmDelete ? (
        <div className="flex gap-3">
          <Button
            variant="secondary"
            size="lg"
            className="flex-1"
            disabled={saving}
            onClick={() => (target.confirmDelete ? onClose() : setConfirmDelete(false))}
          >
            Batal
          </Button>
          <Button
            size="lg"
            className="flex-1 bg-destructive text-white hover:bg-destructive/90"
            disabled={saving}
            onClick={() => send("DELETE")}
          >
            {saving ? "Menghapus…" : "Hapus"}
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <TransactionFields value={form} onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))} />
          <TransactionDatalists />
          <Button type="submit" size="lg" disabled={saving}>
            {saving ? "Menyimpan…" : "Simpan"}
          </Button>
          {tx && (
            <button type="button" disabled={saving} onClick={() => setConfirmDelete(true)} className="text-sm font-bold text-destructive">
              Hapus transaksi
            </button>
          )}
        </form>
      )}
    </>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import { Mic, Square, Trash2 } from "lucide-react";
import { useDashboard } from "@/components/dashboard-provider";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { TransactionDatalists, TransactionFields } from "@/components/transaction-form";
import { useRecorder } from "@/components/use-recorder";
import { AI_PROVIDER_OPTIONS, toAiProvider } from "@/lib/settings-schema";

const MAX_TEXT = 1000;

// JSON body, or a recorded WAV blob as is.
async function post(url, body, fallback) {
  const audio = body instanceof Blob;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": audio ? "audio/wav" : "application/json" },
    body: audio ? body : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || fallback);
  return data;
}

export default function AiInputSheet({ open, onClose }) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="lg:mx-auto lg:max-w-lg">
        <AiInput onClose={onClose} />
      </SheetContent>
    </Sheet>
  );
}

function AiInput({ onClose }) {
  const { reload, settings } = useDashboard();
  const [text, setText] = useState("");
  const [drafts, setDrafts] = useState([]);
  const [provider, setProvider] = useState("");
  const [transcribing, setTranscribing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mic = useRecorder({ onAudio: transcribe, onError: setError });
  const providerName = AI_PROVIDER_OPTIONS.find(([id]) => id === toAiProvider(settings?.aiProvider))[1];

  // The transcript lands in the textbox so it can be corrected before "Proses".
  async function transcribe(wav) {
    setTranscribing(true);
    setError("");
    try {
      const data = await post("/api/ai", wav, "Gagal memproses rekaman.");
      if (!data.text) throw new Error("Tidak terdengar suara. Coba lagi.");
      setText((prev) => (prev.trim() ? `${prev.trim()}, ${data.text}` : data.text).slice(0, MAX_TEXT));
    } catch (err) {
      setError(err.message);
    }
    setTranscribing(false);
  }

  function toggleMic() {
    if (mic.recording) return mic.stop();
    setError("");
    mic.start();
  }

  async function parse() {
    setBusy(true);
    setError("");
    try {
      const data = await post("/api/ai", { text }, "Gagal memproses teks.");
      if (!data.transactions.length) throw new Error('Tidak ada transaksi terbaca. Contoh: "kopi 20 ribu pakai gopay".');
      setProvider(data.provider);
      setDrafts(data.transactions.map((tx, id) => ({ ...tx, id, nominal: tx.nominal ? String(tx.nominal) : "" })));
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    let saved = 0;
    try {
      for (const { id, ...draft } of drafts) {
        await post("/api/transactions", { ...draft, nominal: Number(draft.nominal) }, "Gagal menyimpan transaksi.");
        saved += 1;
      }
      await reload();
      onClose();
    } catch (err) {
      // Saved rows leave the list so that retrying does not duplicate them.
      setDrafts(drafts.slice(saved));
      setError(saved ? `${saved} sudah tersimpan. ${err.message}` : err.message);
      if (saved) await reload();
      setBusy(false);
    }
  }

  const updateDraft = (id, patch) => setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  const preview = drafts.length > 0;

  return (
    <>
      <SheetHeader>
        <SheetTitle>{preview ? "Cek sebelum simpan" : "Input dengan AI"}</SheetTitle>
        <button type="button" onClick={onClose} className="text-sm font-bold text-muted-foreground">
          Tutup
        </button>
      </SheetHeader>
      <SheetDescription>
        {preview
          ? `Hasil baca ${provider}. Belum tersimpan.`
          : 'Ucapkan atau ketik, mis. "kopi 20 ribu pakai gopay, kemarin bensin 50rb".'}
      </SheetDescription>

      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {preview ? (
        <form onSubmit={save} className="flex flex-col gap-4 pb-2">
          {drafts.map((draft, index) => (
            <div key={draft.id} className="flex flex-col gap-3 rounded-2xl border border-input p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-extrabold">Transaksi {index + 1}</span>
                <button
                  type="button"
                  aria-label={`Buang transaksi ${index + 1}`}
                  disabled={busy}
                  onClick={() => setDrafts((prev) => prev.filter((d) => d.id !== draft.id))}
                  className="rounded-full p-1.5 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <TransactionFields value={draft} onChange={(patch) => updateDraft(draft.id, patch)} />
            </div>
          ))}
          <TransactionDatalists />
          <div className="flex gap-3">
            <Button type="button" variant="secondary" size="lg" disabled={busy} onClick={() => setDrafts([])}>
              Ulangi
            </Button>
            <Button type="submit" size="lg" className="flex-1" disabled={busy}>
              {busy ? "Menyimpan…" : `Simpan ${drafts.length} transaksi`}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-4 pb-2">
          <textarea
            aria-label="Catatan transaksi"
            rows={4}
            maxLength={MAX_TEXT}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="makan siang 35rb, parkir 5 ribu cash"
            className="w-full rounded-[14px] bg-secondary px-4 py-3 text-sm font-semibold text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <div className="flex gap-3">
            {mic.supported && (
              <Button type="button" variant="secondary" size="lg" aria-pressed={mic.recording} disabled={busy || transcribing} onClick={toggleMic}>
                {mic.recording ? <Square className="h-5 w-5 text-destructive" /> : <Mic className="h-5 w-5" />}
                {mic.recording ? "Selesai" : transcribing ? "Menulis…" : "Bicara"}
              </Button>
            )}
            <Button type="button" size="lg" className="flex-1" disabled={busy || transcribing || mic.recording || !text.trim()} onClick={parse}>
              {busy ? "Memproses…" : "Proses"}
            </Button>
          </div>
          {mic.recording && (
            <p role="status" className="text-xs font-bold text-destructive">
              Merekam… tekan Selesai kalau sudah (maks. {mic.maxSeconds} detik).
            </p>
          )}
          {!mic.supported && (
            <p className="text-xs font-semibold text-muted-foreground">
              Browser ini tidak bisa merekam. Ketik, atau pakai mikrofon di keyboard.
            </p>
          )}
          <p className="text-xs font-semibold text-muted-foreground">
            Suara & teks diproses {providerName}.{" "}
            <Link href="/settings" className="font-bold text-primary hover:underline">
              Ganti di Pengaturan
            </Link>
          </p>
        </div>
      )}
    </>
  );
}

import { deleteTransaction, parseInput, updateTransaction } from "@/lib/transactions";
import { handleWrite, json } from "@/lib/api";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => json({ error: "Transaksi tidak ditemukan atau sudah dihapus" }, 404);

// Any logged-in user may edit or delete any transaction (shared household book).
export async function PATCH(request, { params }) {
  return handleWrite(request, async () => {
    if (!UUID.test(params.id)) return notFound();
    const fields = parseInput(await request.json().catch(() => null));
    if (!fields) return json({ error: "Data transaksi tidak valid" }, 400);
    const transaction = await updateTransaction(params.id, fields);
    return transaction ? json({ transaction }) : notFound();
  });
}

export async function DELETE(request, { params }) {
  return handleWrite(request, async () => {
    if (!UUID.test(params.id)) return notFound();
    return (await deleteTransaction(params.id)) ? json({ ok: true }) : notFound();
  });
}

import "server-only";

export function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export async function fetchTransactions({ start, end, createdBy } = {}) {
  if (process.env.TRANSACTION_STORE !== "supabase") {
    const { fetchTransactions: sheets } = await import("./sheets");
    const { parseTanggal, toISODate } = await import("./dates");
    return (await sheets()).filter(tx => {
      const date = parseTanggal(tx.tanggal);
      const iso = date && toISODate(date);
      return iso && (!start || iso >= start) && (!end || iso <= end) && (!createdBy || tx.createdBy.toLowerCase() === createdBy.toLowerCase());
    }).sort((a, b) => parseTanggal(b.tanggal) - parseTanggal(a.tanggal));
  }
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Storage configuration unavailable");
  if (key.startsWith("sb_publishable_")) throw new Error("Backend requires a secret key");
  const headers = { apikey: key };
  if (!key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${key}`;
  const params = new URLSearchParams({ select: "id,record_order,transaction_date,jenis,nominal,kategori,keterangan,source,sumber_data,created_by,recorded_at", deleted_at: "is.null", order: "transaction_date.desc,record_order.desc,id.desc", limit: "500" });
  if (start) params.append("transaction_date", `gte.${start}`);
  if (end) params.append("transaction_date", `lte.${end}`);
  if (createdBy) params.set("created_by", `eq.${createdBy}`);
  const rows = [];
  for (;;) {
    const response = await fetch(`${url.replace(/\/$/, "")}/rest/v1/transactions?${params}`, { headers, cache: "no-store", signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`Storage unavailable (${response.status})`);
    const page = await response.json();
    if (!page.length) break;
    rows.push(...page);
    const last = page.at(-1);
    params.set("or", `(transaction_date.lt.${last.transaction_date},and(transaction_date.eq.${last.transaction_date},record_order.lt.${last.record_order}),and(transaction_date.eq.${last.transaction_date},record_order.eq.${last.record_order},id.lt.${last.id}))`);
  }
  return rows.map(row => {
    const nominal = Number(row.nominal);
    if (!Number.isSafeInteger(nominal)) throw new Error("Invalid stored amount");
    return { id: row.id, tanggal: row.transaction_date, jenis: row.jenis, nominal, kategori: row.kategori, keterangan: row.keterangan, source: row.source, sumberData: row.sumber_data, createdBy: row.created_by, timestamp: row.recorded_at };
  });
}

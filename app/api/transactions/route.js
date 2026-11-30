import { NextResponse } from "next/server";
import { createTransaction, fetchTransactions, parseInput, validDate } from "@/lib/transactions";
import { getUsername } from "@/lib/session";
import { handleWrite, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const start = searchParams.get("start");
    const end = searchParams.get("end");
    const createdByParam = searchParams.get("createdBy");

    const username = getUsername(request);
    if (!username) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
    const createdBy = searchParams.has("createdBy") ? createdByParam : (username || "");

    if ((start && !validDate(start)) || (end && !validDate(end)) || (start && end && start > end) || (createdBy && (createdBy.length > 128 || /[\x00-\x1f]/.test(createdBy)))) {
      return NextResponse.json({ error: "Parameter filter tidak valid" }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
    }
    const transactions = await fetchTransactions({ start, end, createdBy });
    return NextResponse.json({ transactions }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: "Gagal memuat transaksi. Silakan coba kembali." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}

export async function POST(request) {
  return handleWrite(request, async (username) => {
    const fields = parseInput(await request.json().catch(() => null));
    if (!fields) return json({ error: "Data transaksi tidak valid" }, 400);
    return json({ transaction: await createTransaction(fields, username) }, 201);
  });
}

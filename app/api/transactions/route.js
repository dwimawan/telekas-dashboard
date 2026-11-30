import { NextResponse } from "next/server";
import { fetchTransactions, validDate } from "@/lib/transactions";
import { verify } from "@/lib/auth";

export const dynamic = "force-dynamic";

function getUsername(request) {
  try {
    const token = request.cookies.get("telefinance_token")?.value;
    if (!token) return null;
    const payload = verify(token);
    const credentials = JSON.parse(process.env.CREDENTIALS || "{}");
    return payload?.username && Object.hasOwn(credentials, payload.username) ? payload.username : null;
  } catch {
    return null;
  }
}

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

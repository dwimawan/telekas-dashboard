import "server-only";
import { NextResponse } from "next/server";
import { getUsername } from "@/lib/session";

export const json = (body, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

// Shared guard for write endpoints: auth, store check, error masking.
export async function handleWrite(request, handler) {
  try {
    const username = getUsername(request);
    if (!username) return json({ error: "Unauthorized" }, 401);
    if (process.env.TRANSACTION_STORE !== "supabase") return json({ error: "Penyimpanan ini hanya bisa dibaca" }, 503);
    return await handler(username);
  } catch (err) {
    console.error(err);
    return json({ error: "Gagal menyimpan perubahan. Silakan coba kembali." }, 500);
  }
}

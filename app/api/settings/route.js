import { getSettings, saveSettings } from "@/lib/settings";
import { validateSettings } from "@/lib/settings-schema";
import { getUsername } from "@/lib/session";
import { handleWrite, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    if (!getUsername(request)) return json({ error: "Unauthorized" }, 401);
    return json(await getSettings());
  } catch (err) {
    console.error(err);
    return json({ error: "Gagal memuat pengaturan. Silakan coba kembali." }, 500);
  }
}

// Settings are shared by every user and by the bot.
export async function PUT(request) {
  return handleWrite(request, async (username) => {
    const body = await request.json().catch(() => null);
    const { settings, error } = validateSettings(body?.settings);
    if (error) return json({ error }, 400);
    if (typeof body.updatedAt !== "string") return json({ error: "Muat ulang halaman lalu coba lagi" }, 400);
    const saved = await saveSettings(settings, body.updatedAt, username);
    return saved ? json(saved) : json({ error: "Pengaturan sudah diubah dari tempat lain. Muat ulang lalu coba lagi." }, 409);
  });
}

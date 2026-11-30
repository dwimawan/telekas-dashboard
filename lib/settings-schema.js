// Shape and validation of the shared settings (also read by the bot, lib/settings.js there).
export const WEEK_DAY_OPTIONS = [
  ["monday", "Senin"],
  ["tuesday", "Selasa"],
  ["wednesday", "Rabu"],
  ["thursday", "Kamis"],
  ["friday", "Jumat"],
  ["saturday", "Sabtu"],
  ["sunday", "Minggu"],
];

// Names the bot's parser falls back to; they cannot be removed or renamed.
export const BUILT_IN_CATEGORIES = ["Pemasukan", "Other Category"];

// Who reads voice/text input on the dashboard; the first is the default. The bot ignores it.
export const AI_PROVIDER_OPTIONS = [
  ["deepseek", "DeepSeek", "Utama. Berbayar per pemakaian, butuh saldo."],
  ["gemini", "Gemini", "Cadangan paket gratis. Google boleh memakai teks dan rekaman suaranya untuk meningkatkan produk mereka."],
];
export const toAiProvider = (value) =>
  AI_PROVIDER_OPTIONS.some(([id]) => id === value) ? value : AI_PROVIDER_OPTIONS[0][0];

// A source is typed as "@name" in the bot, so no spaces or punctuation.
const SOURCE_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

const isText = (value) => typeof value === "string" && value.length <= 64 && !/[\x00-\x1f]/.test(value);
const hasDuplicates = (names) => new Set(names.map((n) => n.toLowerCase())).size !== names.length;

// Returns { settings } with cleaned values, or { error } with a message for the user.
export function validateSettings(input) {
  const { monthlyStartDay, weekStartDay, sources, defaultSource, categories } = input || {};
  const aiProvider = input?.aiProvider ?? toAiProvider();
  if (toAiProvider(aiProvider) !== aiProvider) return { error: "Provider AI tidak valid" };

  if (!Number.isInteger(monthlyStartDay) || monthlyStartDay < 1 || monthlyStartDay > 28) {
    return { error: "Tanggal awal periode harus 1–28" };
  }
  if (!WEEK_DAY_OPTIONS.some(([value]) => value === weekStartDay)) return { error: "Awal minggu tidak valid" };

  if (!Array.isArray(sources) || !sources.length || sources.length > 50) return { error: "Isi 1–50 sumber dana" };
  if (!sources.every((s) => typeof s === "string" && SOURCE_PATTERN.test(s))) {
    return { error: "Nama sumber dana hanya boleh huruf, angka, - dan _ (tanpa spasi)" };
  }
  if (hasDuplicates(sources)) return { error: "Nama sumber dana tidak boleh sama" };
  if (!sources.includes(defaultSource)) return { error: "Pilih sumber dana default" };

  if (!Array.isArray(categories) || !categories.length || categories.length > 100) return { error: "Isi 1–100 kategori" };
  const cleaned = [];
  for (const category of categories) {
    const name = category?.name;
    if (!isText(name) || !name.trim()) return { error: "Nama kategori wajib diisi (maks. 64 karakter)" };
    if (!Array.isArray(category.keywords) || category.keywords.length > 1000 || !category.keywords.every(isText)) {
      return { error: `Kata kunci "${name}" tidak valid (maks. 1000 kata, tiap kata 64 karakter)` };
    }
    // An empty keyword would match every message.
    const keywords = [...new Set(category.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean))];
    cleaned.push({ name: name.trim(), keywords });
  }
  const names = cleaned.map((c) => c.name);
  if (hasDuplicates(names)) return { error: "Nama kategori tidak boleh sama" };
  const missing = BUILT_IN_CATEGORIES.find((name) => !names.includes(name));
  if (missing) return { error: `Kategori "${missing}" tidak boleh dihapus` };

  return { settings: { monthlyStartDay, weekStartDay, sources, defaultSource, categories: cleaned, aiProvider } };
}

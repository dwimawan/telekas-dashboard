import "server-only";
import { supabaseConfig } from "./transactions";
import { clampMonthlyStartDay, WEEKDAY_NAMES } from "./dates";
import { toAiProvider } from "./settings-schema";

const endpoint = () => supabaseConfig("app_settings");

// Used until the app_settings table exists: period from env, no managed lists.
function fallbackSettings() {
  const weekStartDay = String(process.env.NEXT_PUBLIC_DEFAULT_WEEKLY_START_DAY || "").toLowerCase();
  return {
    monthlyStartDay: clampMonthlyStartDay(process.env.NEXT_PUBLIC_DEFAULT_MONTHLY_START_DAY),
    weekStartDay: WEEKDAY_NAMES.includes(weekStartDay) ? weekStartDay : "monday",
    sources: [],
    defaultSource: "",
    categories: [],
    aiProvider: toAiProvider(),
  };
}

function toResult(row) {
  const fallback = fallbackSettings();
  const data = row.data || {};
  return {
    configured: true,
    updatedAt: row.updated_at,
    settings: {
      monthlyStartDay: clampMonthlyStartDay(data.monthlyStartDay ?? fallback.monthlyStartDay),
      weekStartDay: WEEKDAY_NAMES.includes(data.weekStartDay) ? data.weekStartDay : fallback.weekStartDay,
      sources: Array.isArray(data.sources) ? data.sources.filter((s) => typeof s === "string") : [],
      defaultSource: typeof data.defaultSource === "string" ? data.defaultSource : "",
      categories: (Array.isArray(data.categories) ? data.categories : [])
        .filter((c) => typeof c?.name === "string")
        .map((c) => ({ name: c.name, keywords: Array.isArray(c.keywords) ? c.keywords.filter((k) => typeof k === "string") : [] })),
      aiProvider: toAiProvider(data.aiProvider),
    },
  };
}

export async function getSettings() {
  const unconfigured = { configured: false, updatedAt: null, settings: fallbackSettings() };
  if (process.env.TRANSACTION_STORE !== "supabase") return unconfigured;
  const { endpoint: url, headers } = endpoint();
  const response = await fetch(`${url}?select=data,updated_at&limit=1`, { headers, cache: "no-store", signal: AbortSignal.timeout(20000) });
  if (response.status === 404) return unconfigured; // table not migrated yet
  if (!response.ok) throw new Error(`Settings unavailable (${response.status})`);
  const [row] = await response.json();
  return row ? toResult(row) : unconfigured;
}

// Resolves to null when someone else saved since `updatedAt` was read.
export async function saveSettings(settings, updatedAt, username) {
  const { endpoint: url, headers } = endpoint();
  const query = new URLSearchParams({ id: "eq.true", updated_at: `eq.${updatedAt}` });
  const response = await fetch(`${url}?${query}`, {
    method: "PATCH",
    headers: { ...headers, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ data: settings, updated_at: new Date().toISOString(), updated_by: username }),
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Settings write failed (${response.status})`);
  const [row] = await response.json();
  return row ? toResult(row) : null;
}

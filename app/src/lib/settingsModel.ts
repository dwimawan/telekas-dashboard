// Settings rules recovered from oyenza.app (CLONE_SPEC §10.4, build entry-e68949e1…): grouped menu, pickers, sheet stack.
// Pure functions only, so the rules are testable without React.
import type { Lang } from './core';

export type Appearance = 'system' | 'light' | 'dark';
// oyenza ADD_WAYS = voice, scan, type, gmail. Gmail is out of scope for the clone (§5.11).
export type AddWay = 'voice' | 'scan' | 'type';
export const ADD_WAYS: readonly AddWay[] = ['voice', 'scan', 'type'];
export type Mode = 'expense' | 'cashflow';
export const MODES: readonly Mode[] = ['expense', 'cashflow'];

// ST-6: budget period picker offers day 1–28.
export const BUDGET_DAYS: readonly number[] = Array.from({ length: 28 }, (_, i) => i + 1);

// ---- Currency (ST-9) ----
export interface CurrencyInfo { code: string; symbol: string; name: string; nameId: string; decimals: number }
const C = (code: string, symbol: string, name: string, nameId: string, decimals = 2): CurrencyInfo => ({ code, symbol, name, nameId, decimals });
// Same order as oyenza's table.
export const CURRENCIES: readonly CurrencyInfo[] = [
  C('IDR', 'Rp', 'Indonesian Rupiah', 'Rupiah Indonesia', 0), C('SGD', 'S$', 'Singapore Dollar', 'Dolar Singapura'),
  C('MYR', 'RM', 'Malaysian Ringgit', 'Ringgit Malaysia'), C('AUD', 'A$', 'Australian Dollar', 'Dolar Australia'),
  C('NZD', 'NZ$', 'New Zealand Dollar', 'Dolar Selandia Baru'), C('USD', '$', 'US Dollar', 'Dolar AS'),
  C('EUR', '€', 'Euro', 'Euro'), C('GBP', '£', 'British Pound', 'Pound Inggris'), C('JPY', '¥', 'Japanese Yen', 'Yen Jepang', 0),
  C('CNY', 'CN¥', 'Chinese Yuan', 'Yuan Tiongkok'), C('HKD', 'HK$', 'Hong Kong Dollar', 'Dolar Hong Kong'),
  C('TWD', 'NT$', 'New Taiwan Dollar', 'Dolar Taiwan', 0), C('KRW', '₩', 'South Korean Won', 'Won Korea Selatan', 0),
  C('THB', '฿', 'Thai Baht', 'Baht Thailand'), C('PHP', '₱', 'Philippine Peso', 'Peso Filipina'), C('VND', '₫', 'Vietnamese Dong', 'Dong Vietnam', 0),
  C('INR', '₹', 'Indian Rupee', 'Rupee India'), C('LKR', 'Rs', 'Sri Lankan Rupee', 'Rupee Sri Lanka'), C('BND', 'B$', 'Brunei Dollar', 'Dolar Brunei'),
  C('KHR', '៛', 'Cambodian Riel', 'Riel Kamboja', 0), C('AED', 'AED', 'UAE Dirham', 'Dirham UEA'), C('SAR', 'SAR', 'Saudi Riyal', 'Riyal Saudi'),
  C('QAR', 'QAR', 'Qatari Riyal', 'Riyal Qatar'), C('CAD', 'C$', 'Canadian Dollar', 'Dolar Kanada'), C('CHF', 'CHF', 'Swiss Franc', 'Franc Swiss'),
  C('TRY', '₺', 'Turkish Lira', 'Lira Turki'), C('SEK', 'SEK', 'Swedish Krona', 'Krona Swedia'), C('NOK', 'NOK', 'Norwegian Krone', 'Krone Norwegia'),
  C('DKK', 'DKK', 'Danish Krone', 'Krone Denmark'), C('PLN', 'zł', 'Polish Zloty', 'Zloty Polandia'), C('ZAR', 'R', 'South African Rand', 'Rand Afrika Selatan'),
  C('BRL', 'R$', 'Brazilian Real', 'Real Brasil'), C('MXN', 'MX$', 'Mexican Peso', 'Peso Meksiko'),
];
export const currencyInfo = (code: string): CurrencyInfo => CURRENCIES.find((c) => c.code === code) ?? C(code, code, code, code);
export const currencyName = (code: string, lang: Lang) => (lang === 'id' ? currencyInfo(code).nameId : currencyInfo(code).name);

/** Case-insensitive substring match on code, symbol, English and Indonesian name; blank query lists everything. */
export function searchCurrencies(query: string): CurrencyInfo[] {
  const q = query.trim().toLowerCase();
  return CURRENCIES.filter((c) => !q || [c.code, c.symbol, c.name, c.nameId].some((f) => f.toLowerCase().includes(q)));
}
/** "Where you are" row: only when the device currency differs from the draft and nothing is typed in search. */
export function suggestedCurrency(device: string | undefined, draft: string, query: string): CurrencyInfo | undefined {
  return device && device !== draft && !query.trim() ? currencyInfo(device) : undefined;
}

const REGION: Record<string, string> = {};
const region = (code: string, list: string) => list.split(' ').forEach((r) => { REGION[r] = code; });
region('IDR', 'ID'); region('SGD', 'SG'); region('MYR', 'MY'); region('AUD', 'AU CX CC NF NR KI TV HM'); region('NZD', 'NZ CK NU PN TK');
region('USD', 'US PR GU AS MP VI UM EC SV PA TL KH MH FM PW BQ TC VG IO');
region('EUR', 'AT BE BG HR CY EE FI FR DE GR IE IT LV LT LU MT NL PT SK SI ES AD MC SM VA ME XK GF GP MQ RE YT BL MF PM AX');
region('GBP', 'GB IM JE GG'); region('JPY', 'JP'); region('CNY', 'CN'); region('HKD', 'HK'); region('TWD', 'TW'); region('KRW', 'KR');
region('THB', 'TH'); region('PHP', 'PH'); region('VND', 'VN'); region('INR', 'IN'); region('LKR', 'LK'); region('BND', 'BN'); region('AED', 'AE');
region('SAR', 'SA'); region('QAR', 'QA'); region('CAD', 'CA'); region('CHF', 'CH LI'); region('TRY', 'TR'); region('SEK', 'SE');
region('NOK', 'NO SJ BV'); region('DKK', 'DK GL FO'); region('PLN', 'PL'); region('ZAR', 'ZA'); region('BRL', 'BR'); region('MXN', 'MX');
// oyenza maps the full time-zone database to a country; the clone keeps the zones its users are likely in [design choice].
const TZ_REGION: Record<string, string> = {
  'Asia/Jakarta': 'ID', 'Asia/Pontianak': 'ID', 'Asia/Makassar': 'ID', 'Asia/Jayapura': 'ID', 'Asia/Singapore': 'SG', 'Asia/Kuala_Lumpur': 'MY',
  'Asia/Kuching': 'MY', 'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU', 'Australia/Perth': 'AU', 'Pacific/Auckland': 'NZ', 'Asia/Tokyo': 'JP',
  'Asia/Shanghai': 'CN', 'Asia/Hong_Kong': 'HK', 'Asia/Taipei': 'TW', 'Asia/Seoul': 'KR', 'Asia/Bangkok': 'TH', 'Asia/Manila': 'PH',
  'Asia/Ho_Chi_Minh': 'VN', 'Asia/Kolkata': 'IN', 'Asia/Dubai': 'AE', 'Europe/London': 'GB', 'Europe/Berlin': 'DE', 'Europe/Paris': 'FR',
  'Europe/Amsterdam': 'NL', 'America/New_York': 'US', 'America/Chicago': 'US', 'America/Los_Angeles': 'US', 'America/Toronto': 'CA',
};
/** Country from time zone first, else from the first locale with a region; a known country with no listed currency gives USD. */
export function deviceCurrencyFrom(timeZone: string | undefined, locales: readonly string[]): string | undefined {
  const byTz = timeZone ? TZ_REGION[timeZone] : undefined;
  if (byTz) return REGION[byTz] ?? 'USD';
  for (const l of locales) {
    const r = /[-_]([A-Za-z]{2})\b/.exec(l)?.[1]?.toUpperCase();
    if (r) return REGION[r] ?? 'USD';
  }
  return undefined;
}
export function deviceCurrency(): string {
  try {
    const o = Intl.DateTimeFormat().resolvedOptions();
    const langs = typeof navigator !== 'undefined' ? [...(navigator.languages ?? [])] : [];
    return deviceCurrencyFrom(o.timeZone, [...langs, o.locale].filter(Boolean)) ?? 'IDR';
  } catch { return 'IDR'; }
}

/** Newest transaction by date (ties keep the first seen), used for the "Lunch at Rp 50.000 will read $50.000" example. */
export function latestTx<T extends { date: string }>(txs: readonly T[]): T | undefined {
  return txs.reduce<T | undefined>((n, c) => (!n || c.date > n.date ? c : n), undefined);
}
/** Save goes straight through when the space has no transactions; otherwise it asks first (nothing is converted). */
export const currencySaveStep = (txCount: number): 'commit' | 'confirm' => (txCount > 0 ? 'confirm' : 'commit');

// ---- Drafted pickers (language, currency, tracking mode): Save changes is enabled only for a real change ----
export const canSaveDraft = <T>(draft: T, current: T, readOnly = false) => !readOnly && draft !== current;

// ---- Sheet stack (ST-1/ST-2) ----
/** closeSheet: one step back when there is history, else replace with Home. */
export const closeSheetTarget = (historyIdx: number): -1 | '/' => (historyIdx > 0 ? -1 : '/');
/** closeFlow: pop every settings sheet opened on top of the page it came from; with no such page, go Home. */
export const closeFlowTarget = (historyIdx: number, depth: number): number | '/' => (depth > 0 && historyIdx >= depth ? -depth : '/');
export const isSettingsPath = (path: string) => path === '/settings' || path.startsWith('/settings/');

// ---- Appearance (ST-7). Fresh installs default to light (§10.1); a store saved before this setting existed keeps following the OS. ----
export const appearanceOf = (s: { appearance?: Appearance }): Appearance => s.appearance ?? 'system';
export const resolveTheme = (pref: Appearance, prefersDark: boolean): 'light' | 'dark' => (pref === 'system' ? (prefersDark ? 'dark' : 'light') : pref);

// ---- Main way to log (ST-5): what the generic Add entry (button, N key) opens ----
export type AddStart = { kind: 'voice' } | { kind: 'receipt' } | undefined;
export const addStart = (way: AddWay | undefined): AddStart => (way === 'voice' ? { kind: 'voice' } : way === 'scan' ? { kind: 'receipt' } : undefined);

// ---- Profile hub ----
/** "Using Oyenza for N days": from the oldest space, at least 1, rounded up. */
export function daysUsing(spaceCreatedAts: readonly string[], now: Date): number {
  const first = spaceCreatedAts.reduce((m, c) => (c < m ? c : m), now.toISOString());
  return Math.max(1, Math.ceil((now.getTime() - new Date(first).getTime()) / 864e5));
}

// ---- Grouped menu (ST-4): oyenza's section order, keeping the rows the clone has a screen for (no goals, trips,
// recurring list, tags, keyboards, reminders, devices). Each row is a link, a picker or a switch. ----
export type SectionKey = 'money' | 'logging' | 'import' | 'look';
export type RowKey = 'categories' | 'currency' | 'budgetPeriod' | 'addWay' | 'csv' | 'appearance' | 'language' | 'hideAmounts';
export type RowDetail = { kind: 'text'; text: string } | { kind: 'day'; day: number } | { kind: 'addWay'; way?: AddWay } | { kind: 'appearance'; value: Appearance } | { kind: 'lang'; value: Lang };
export interface MenuRow { key: RowKey; to?: string; picker?: 'addWay'; switchOn?: boolean; detail?: RowDetail }
export interface MenuSection { key: SectionKey; rows: MenuRow[] }
export interface MenuInput { currency: string | undefined; budgetStartDay: number; addWay?: AddWay; appearance: Appearance; language: Lang; hideAmounts: boolean }

export function generalMenu(i: MenuInput): MenuSection[] {
  const money: MenuRow[] = [
    { key: 'categories', to: '/settings/categories' },
    { key: 'currency', to: '/settings/currency', detail: { kind: 'text', text: i.currency ?? 'IDR' } },
    { key: 'budgetPeriod', to: '/settings/budget-period', detail: { kind: 'day', day: i.budgetStartDay } },
  ];
  return [
    { key: 'money', rows: money },
    { key: 'logging', rows: [{ key: 'addWay', picker: 'addWay', detail: { kind: 'addWay', way: i.addWay } }] },
    { key: 'import', rows: [{ key: 'csv', to: '/settings/csv' }] },
    { key: 'look', rows: [
      { key: 'appearance', to: '/settings/appearance', detail: { kind: 'appearance', value: i.appearance } },
      { key: 'language', to: '/settings/language', detail: { kind: 'lang', value: i.language } },
      { key: 'hideAmounts', switchOn: i.hideAmounts },
    ] },
  ];
}

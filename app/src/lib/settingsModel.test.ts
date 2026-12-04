// Tests derived from the settings rules recovered from oyenza.app (CLONE_SPEC §10.4 ST-1…ST-10).
import { describe, expect, it } from 'vitest';
import {
  addStart, appearanceOf, BUDGET_DAYS, canSaveDraft, closeFlowTarget, closeSheetTarget, CURRENCIES, currencyInfo, currencyName,
  currencySaveStep, daysUsing, deviceCurrencyFrom, generalMenu, isSettingsPath, latestTx, resolveTheme, searchCurrencies, suggestedCurrency,
} from './settingsModel';

describe('ST-4 grouped menu', () => {
  const base = { currency: 'IDR', budgetStartDay: 25, appearance: 'dark' as const, language: 'en' as const, hideAmounts: false };
  it('keeps oyenza section order Money → Logging → Import & export → Look', () => {
    expect(generalMenu(base).map((s) => s.key)).toEqual(['money', 'logging', 'import', 'look']);
  });
  it('Money lists Category & Budget, Currency, Budget period start in that order', () => {
    expect(generalMenu(base)[0].rows.map((r) => r.key)).toEqual(['categories', 'currency', 'budgetPeriod']);
  });
  it('shows the active space currency as detail, IDR when there is no space', () => {
    expect(generalMenu(base)[0].rows[1].detail).toEqual({ kind: 'text', text: 'IDR' });
    expect(generalMenu({ ...base, currency: undefined })[0].rows[1].detail).toEqual({ kind: 'text', text: 'IDR' });
  });
  it('budget row detail carries the start day', () => {
    expect(generalMenu(base)[0].rows[2].detail).toEqual({ kind: 'day', day: 25 });
  });
  it('Main way to log opens a picker (not a page) and has no way until one is chosen', () => {
    const row = generalMenu(base)[1].rows[0];
    expect(row.picker).toBe('addWay');
    expect(row.to).toBeUndefined();
    expect(row.detail).toEqual({ kind: 'addWay', way: undefined });
  });
  it('Look shows appearance and language details and a switch row that is not a link', () => {
    const look = generalMenu({ ...base, hideAmounts: true })[3].rows;
    expect(look.map((r) => r.key)).toEqual(['appearance', 'language', 'hideAmounts']);
    expect(look[0].detail).toEqual({ kind: 'appearance', value: 'dark' });
    expect(look[1].detail).toEqual({ kind: 'lang', value: 'en' });
    expect(look[2]).toEqual({ key: 'hideAmounts', switchOn: true });
  });
  it('every link row points inside /settings', () => {
    for (const s of generalMenu(base)) for (const r of s.rows) if (r.to) expect(isSettingsPath(r.to)).toBe(true);
  });
});

describe('ST-1/ST-2 sheet stack', () => {
  it('closeSheet goes one step back when there is history, else replaces with Home', () => {
    expect(closeSheetTarget(3)).toBe(-1);
    expect(closeSheetTarget(0)).toBe('/');
  });
  it('closeFlow pops the whole settings stack on top of the page it came from', () => {
    expect(closeFlowTarget(5, 3)).toBe(-3);
    expect(closeFlowTarget(2, 3)).toBe('/'); // deep link: nothing underneath
    expect(closeFlowTarget(4, 0)).toBe('/');
  });
  it('isSettingsPath matches /settings and its children only', () => {
    expect(isSettingsPath('/settings')).toBe(true);
    expect(isSettingsPath('/settings/general')).toBe(true);
    expect(isSettingsPath('/settingsx')).toBe(false);
  });
});

describe('ST-5 main way to log', () => {
  it('voice starts listening, scan opens the receipt picker, type and unset open the plain sheet', () => {
    expect(addStart('voice')).toEqual({ kind: 'voice' });
    expect(addStart('scan')).toEqual({ kind: 'receipt' });
    expect(addStart('type')).toBeUndefined();
    expect(addStart(undefined)).toBeUndefined();
  });
});

describe('ST-6 budget period', () => {
  it('offers days 1 to 28', () => {
    expect(BUDGET_DAYS[0]).toBe(1);
    expect(BUDGET_DAYS[BUDGET_DAYS.length - 1]).toBe(28);
    expect(BUDGET_DAYS).toHaveLength(28);
  });
});

describe('ST-7 appearance', () => {
  it('system follows the OS, light and dark are fixed', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
  it('a store saved before the setting existed keeps following the OS', () => {
    expect(appearanceOf({})).toBe('system');
    expect(appearanceOf({ appearance: 'light' })).toBe('light');
  });
});

describe('ST-8/9/10 drafted pickers', () => {
  it('Save changes is disabled until the draft differs', () => {
    expect(canSaveDraft('en', 'en')).toBe(false);
    expect(canSaveDraft('id', 'en')).toBe(true);
  });
  it('read-only (not the owner) never saves', () => {
    expect(canSaveDraft('USD', 'IDR', true)).toBe(false);
  });
});

describe('ST-9 currency', () => {
  it('lists oyenza currencies in their order, IDR first', () => {
    expect(CURRENCIES.slice(0, 8).map((c) => c.code)).toEqual(['IDR', 'SGD', 'MYR', 'AUD', 'NZD', 'USD', 'EUR', 'GBP']);
    expect(new Set(CURRENCIES.map((c) => c.code)).size).toBe(CURRENCIES.length);
  });
  it('searches code, symbol and both names, ignoring case and spaces', () => {
    expect(searchCurrencies('').length).toBe(CURRENCIES.length);
    expect(searchCurrencies(' usd ').map((c) => c.code)).toEqual(['USD']);
    expect(searchCurrencies('rupiah').map((c) => c.code)).toEqual(['IDR']);
    expect(searchCurrencies('dolar singapura').map((c) => c.code)).toEqual(['SGD']);
    expect(searchCurrencies('€').map((c) => c.code)).toEqual(['EUR']);
    expect(searchCurrencies('zzz')).toEqual([]);
  });
  it('names follow the language; unknown codes fall back to the code', () => {
    expect(currencyName('USD', 'en')).toBe('US Dollar');
    expect(currencyName('USD', 'id')).toBe('Dolar AS');
    expect(currencyInfo('XYZ')).toMatchObject({ code: 'XYZ', symbol: 'XYZ', name: 'XYZ' });
  });
  it('suggests the device currency only when it differs and search is empty', () => {
    expect(suggestedCurrency('SGD', 'IDR', '')?.code).toBe('SGD');
    expect(suggestedCurrency('IDR', 'IDR', '')).toBeUndefined();
    expect(suggestedCurrency('SGD', 'IDR', 'eu')).toBeUndefined();
    expect(suggestedCurrency(undefined, 'IDR', '')).toBeUndefined();
  });
  it('device currency: time zone wins, then locale region, unknown country → USD', () => {
    expect(deviceCurrencyFrom('Asia/Jakarta', ['en-US'])).toBe('IDR');
    expect(deviceCurrencyFrom(undefined, ['en', 'en-GB'])).toBe('GBP');
    expect(deviceCurrencyFrom('Etc/UTC', ['fr-FR'])).toBe('EUR');
    expect(deviceCurrencyFrom(undefined, ['xx-ZZ'])).toBe('USD');
    expect(deviceCurrencyFrom(undefined, ['en'])).toBeUndefined();
  });
  it('asks first only when the space has transactions', () => {
    expect(currencySaveStep(0)).toBe('commit');
    expect(currencySaveStep(3)).toBe('confirm');
  });
  it('example uses the newest transaction', () => {
    const txs = [{ date: '2026-01-02T00:00:00.000Z', id: 'a' }, { date: '2026-03-01T00:00:00.000Z', id: 'b' }, { date: '2026-02-01T00:00:00.000Z', id: 'c' }];
    expect(latestTx(txs)?.id).toBe('b');
    expect(latestTx([])).toBeUndefined();
  });
});

describe('Profile hub', () => {
  it('counts days from the oldest space, at least 1', () => {
    const now = new Date('2026-12-05T12:00:00.000Z');
    expect(daysUsing(['2026-12-01T12:00:00.000Z', '2026-11-30T12:00:00.000Z'], now)).toBe(5);
    expect(daysUsing([], now)).toBe(1);
    expect(daysUsing(['2026-12-05T11:00:00.000Z'], now)).toBe(1);
  });
});

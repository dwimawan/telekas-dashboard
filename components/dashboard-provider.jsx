"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { currentCycle, getMonthlyCycleRange, toISODate } from "@/lib/dates";

const DashboardContext = createContext(null);

export function useDashboard() {
  const ctx = useContext(DashboardContext);
  if (!ctx) throw new Error("useDashboard must be used inside DashboardProvider");
  return ctx;
}

function applyClientFilters(txs, { sumberDana, categories, search }) {
  const term = search.trim().toLowerCase();
  const shouldSearch = term.length >= 2;
  return txs.filter((t) => {
    if (sumberDana && t.source !== sumberDana) return false;
    if (categories.length > 0 && !categories.includes(t.kategori)) return false;
    if (shouldSearch && !t.keterangan?.toLowerCase().includes(term)) return false;
    return true;
  });
}

export default function DashboardProvider({ children }) {
  const now = useMemo(() => new Date(), []);

  // null until loaded; data fetches wait so they use the saved period.
  const [settingsState, setSettingsState] = useState(null);
  const [settingsError, setSettingsError] = useState("");
  const settings = settingsState?.settings;
  const monthlyStartDay =
    settings?.monthlyStartDay ??
    Number(process.env.NEXT_PUBLIC_DEFAULT_MONTHLY_START_DAY || 1);
  const weekStartDay = settings?.weekStartDay ?? "monday";
  const settingsReady = !!settingsState;

  const [currentUser, setCurrentUser] = useState("");
  const [createdBy, setCreatedBy] = useState("");
  const [sumberDana, setSumberDana] = useState("");
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState("");

  // null = follow the cycle that contains today.
  const [selection, setSelection] = useState(null);
  const current = useMemo(() => currentCycle(now, monthlyStartDay), [now, monthlyStartDay]);
  const { month: selectedMonth, year: selectedYear } = selection ?? current;

  const [cycleTx, setCycleTx] = useState([]);
  const [wideTx, setWideTx] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const [allCreatedBy, setAllCreatedBy] = useState([]);
  const [allSources, setAllSources] = useState([]);
  const [allCategories, setAllCategories] = useState([]);

  const isCurrentMonth =
    selectedMonth === current.month && selectedYear === current.year;

  const activeRange = useMemo(
    () => getMonthlyCycleRange(selectedYear, selectedMonth, monthlyStartDay),
    [selectedYear, selectedMonth, monthlyStartDay]
  );

  // Wide window: covers year-to-date AND the last 6 calendar months,
  // so 6M / Y summaries and the monthly chart work across year boundaries.
  const wideRange = useMemo(() => {
    const janFirst = new Date(now.getFullYear(), 0, 1);
    const sixBack = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    const start = sixBack < janFirst ? sixBack : janFirst;
    return { start: toISODate(start), end: toISODate(now) };
  }, [now]);

  const shift = useCallback(
    (delta) => {
      setSelection((prev) => {
        const { month, year } = prev ?? current;
        const next = new Date(year, month - 1 + delta, 1);
        return { month: next.getMonth() + 1, year: next.getFullYear() };
      });
    },
    [current]
  );
  const goPrev = useCallback(() => shift(-1), [shift]);
  const goNext = useCallback(() => shift(1), [shift]);
  const goToday = useCallback(() => setSelection(null), []);

  const applySettings = useCallback((next) => {
    setSettingsState(next);
    setSettingsError("");
    setSelection(null);
  }, []);

  const reloadSettings = useCallback(async () => {
    try {
      const res = await fetch("/api/settings", { cache: "no-store" });
      if (!res.ok) throw new Error("settings request failed");
      applySettings(await res.json());
    } catch {
      setSettingsError("Gagal memuat pengaturan. Muat ulang halaman.");
      // Keep the dashboard usable with env defaults if nothing was loaded yet.
      setSettingsState((prev) => prev ?? { configured: false, updatedAt: null, settings: null });
    }
  }, [applySettings]);

  useEffect(() => {
    reloadSettings();
  }, [reloadSettings]);

  // Current user → default createdBy filter
  useEffect(() => {
    fetch("/api/me")
      .then((res) => res.json())
      .then((data) => {
        if (data.username) {
          setCurrentUser(data.username);
          setCreatedBy(data.username);
        }
      })
      .catch(() => {});
  }, []);

  // Unfiltered cycle fetch → filter options
  useEffect(() => {
    if (!settingsReady) return;
    const params = new URLSearchParams({
      start: activeRange.start,
      end: activeRange.end,
      createdBy: "",
    });
    fetch(`/api/transactions?${params}`)
      .then((res) => res.json())
      .then((data) => {
        const txs = data.transactions || [];
        setAllCreatedBy([...new Set(txs.map((t) => t.createdBy).filter(Boolean))].sort());
        setAllSources([...new Set(txs.map((t) => t.source).filter(Boolean))].sort());
        setAllCategories([...new Set(txs.map((t) => t.kategori).filter(Boolean))].sort());
      })
      .catch(() => {});
  }, [activeRange, settingsReady]);

  const fetchRange = useCallback(
    async (range) => {
      const params = new URLSearchParams({
        start: range.start,
        end: range.end,
        createdBy,
      });
      const res = await fetch(`/api/transactions?${params}`);
      if (!res.ok) throw new Error("Gagal memuat data");
      const data = await res.json();
      return data.transactions || [];
    },
    [createdBy]
  );

  // Cycle + wide fetches
  useEffect(() => {
    if (!settingsReady) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([fetchRange(activeRange), fetchRange(wideRange)])
      .then(([cycle, wide]) => {
        if (cancelled) return;
        setCycleTx(cycle);
        setWideTx(wide);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeRange, wideRange, fetchRange, settingsReady]);

  // Refetch in place (no skeleton) — used after create/update/delete.
  const reload = useCallback(async () => {
    try {
      const [cycle, wide, optionsResponse] = await Promise.all([
        fetchRange(activeRange),
        fetchRange(wideRange),
        fetch(`/api/transactions?${new URLSearchParams({ start: activeRange.start, end: activeRange.end, createdBy: "" })}`, { cache: "no-store" }),
      ]);
      if (!optionsResponse.ok) throw new Error("Gagal memuat pilihan filter");
      const { transactions: options = [] } = await optionsResponse.json();
      setAllCreatedBy([...new Set(options.map(t => t.createdBy).filter(Boolean))].sort());
      setAllSources([...new Set(options.map(t => t.source).filter(Boolean))].sort());
      setAllCategories([...new Set(options.map(t => t.kategori).filter(Boolean))].sort());
      setCycleTx(cycle);
      setWideTx(wide);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, [fetchRange, activeRange, wideRange]);

  const refresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }, [refreshing, reload]);

  const clientFilters = useMemo(
    () => ({ sumberDana, categories, search }),
    [sumberDana, categories, search]
  );

  const filteredCycle = useMemo(
    () => applyClientFilters(cycleTx, clientFilters),
    [cycleTx, clientFilters]
  );
  const filteredWide = useMemo(
    () => applyClientFilters(wideTx, clientFilters),
    [wideTx, clientFilters]
  );

  const resetFilters = useCallback(() => {
    setSumberDana("");
    setCategories([]);
    setSearch("");
    setCreatedBy(currentUser);
  }, [currentUser]);

  const value = {
    currentUser,
    createdBy,
    setCreatedBy,
    sumberDana,
    setSumberDana,
    categories,
    setCategories,
    search,
    setSearch,
    settingsState,
    settings,
    settingsError,
    applySettings,
    reloadSettings,
    monthlyStartDay,
    weekStartDay,
    selectedMonth,
    selectedYear,
    isCurrentMonth,
    activeRange,
    wideRange,
    goPrev,
    goNext,
    goToday,
    cycleTx,
    wideTx,
    filteredCycle,
    filteredWide,
    loading,
    refreshing,
    refresh,
    reload,
    error: error || settingsError || null,
    allCreatedBy,
    allSources,
    allCategories,
    resetFilters,
  };

  return (
    <DashboardContext.Provider value={value}>
      {children}
    </DashboardContext.Provider>
  );
}

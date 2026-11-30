"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useDashboard } from "@/components/dashboard-provider";
import { useLogout } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { initialsOf, categoryColor } from "@/lib/utils";
import { AI_PROVIDER_OPTIONS, toAiProvider, WEEK_DAY_OPTIONS } from "@/lib/settings-schema";

function SettingRow({ title, hint, children }) {
  return (
    <Link href="/settings" className="flex items-center gap-3 p-4 transition-colors hover:bg-secondary/50">
      <div className="flex flex-1 flex-col gap-0.5">
        <div className="text-[15px] font-bold">{title}</div>
        <div className="text-xs font-semibold text-muted-foreground">{hint}</div>
      </div>
      {children}
      <ChevronRight className="h-4 w-4 text-faint" />
    </Link>
  );
}

function Badge({ children }) {
  return (
    <div className="rounded-full bg-secondary px-3.5 py-1.5 text-[13px] font-extrabold text-primary">{children}</div>
  );
}

export default function ProfilePage() {
  const { currentUser, monthlyStartDay, weekStartDay, settings, allCategories } = useDashboard();
  const logout = useLogout();

  const weekStart = WEEK_DAY_OPTIONS.find(([value]) => value === weekStartDay)?.[1] ?? "Senin";
  const categories = settings?.categories.length
    ? settings.categories.map((c) => c.name)
    : allCategories;
  const sources = settings?.sources ?? [];

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <div className="flex flex-col items-center gap-2.5 pt-4">
        <div className="flex h-[76px] w-[76px] items-center justify-center rounded-full bg-primary text-[26px] font-extrabold text-primary-foreground">
          {initialsOf(currentUser || "?")}
        </div>
        <div className="flex flex-col items-center gap-0.5">
          <div className="text-xl font-extrabold">{currentUser || "…"}</div>
          <div className="text-[13px] font-semibold text-muted-foreground">TeleKas</div>
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        <div className="pl-1 text-[13px] font-bold text-muted-foreground">Preferensi</div>
        <Card className="overflow-hidden rounded-card-lg">
          <SettingRow title="Awal periode bulanan" hint={`Siklus bulan mulai tanggal ${monthlyStartDay}`}>
            <Badge>Tanggal {monthlyStartDay}</Badge>
          </SettingRow>
          <Separator className="ml-4 w-auto" />
          <SettingRow title="Awal minggu" hint="Hari pertama dalam seminggu">
            <Badge>{weekStart}</Badge>
          </SettingRow>
          <Separator className="ml-4 w-auto" />
          <SettingRow title="Sumber dana" hint={settings?.defaultSource ? `Default ${settings.defaultSource}` : "Belum diatur"}>
            <Badge>{sources.length}</Badge>
          </SettingRow>
          <Separator className="ml-4 w-auto" />
          <SettingRow title="Kategori & kata kunci" hint={`${categories.length} kategori`}>
            <div className="flex gap-1">
              {categories.slice(0, 4).map((c) => (
                <span key={c} title={c} className="h-2.5 w-2.5 rounded-[3px]" style={{ background: categoryColor(c) }} />
              ))}
            </div>
          </SettingRow>
          <Separator className="ml-4 w-auto" />
          <SettingRow title="Provider AI" hint="Input suara & teks">
            <Badge>{AI_PROVIDER_OPTIONS.find(([id]) => id === toAiProvider(settings?.aiProvider))[1]}</Badge>
          </SettingRow>
        </Card>
      </div>

      <Card className="rounded-card-lg">
        <button
          type="button"
          onClick={logout}
          className="w-full p-4 text-center text-[15px] font-extrabold text-destructive"
        >
          Keluar
        </button>
      </Card>

      <div className="text-center text-xs font-semibold text-faint">TeleKas · v2.0</div>
    </div>
  );
}

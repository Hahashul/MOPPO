"use client";

import { useRouter } from "next/navigation";
import { Tabs, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs";

/** The three stock reports; the tab is in the URL and a tab keeps its own filters. */
export function StockTabs({ value, tabs }: { value: string; tabs: { value: string; label: string }[] }) {
  const router = useRouter();
  return (
    <Tabs value={value} onValueChange={(v) => router.push(`/reports/stock?tab=${v as string}`)}>
      <TabsList aria-label="Stock report">
        {tabs.map((t) => (
          <TabsTrigger key={t.value} value={t.value} className="px-3">
            {t.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

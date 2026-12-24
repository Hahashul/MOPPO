"use client";

import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Tabs, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs";

/** The three stock reports; the tab is in the URL and a tab keeps its own filters. */
export function StockTabs({ value, tabs }: { value: string; tabs: { value: string; label: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [chosen, choose] = useOptimistic(value);
  const open = (v: string) =>
    start(() => {
      choose(v);
      router.push(`/reports/stock?tab=${v}`);
    });
  return (
    <Tabs value={chosen} onValueChange={open} data-reload={pending || undefined}>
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

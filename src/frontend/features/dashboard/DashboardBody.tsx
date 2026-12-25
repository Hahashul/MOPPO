"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { cardsFor } from "@/backend/modules/dashboard/cards";
import type { MoneyOverview } from "@/backend/modules/money/schema";
import type { Dashboard, DashboardQuery } from "@/backend/modules/dashboard/schema";
import { ReloadArea } from "@/frontend/components/moppo/reload-area";
import { Slide } from "@/frontend/components/moppo/slide";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { DashboardCardView, NOW } from "./Card";
import { CashCard } from "./CashCard";
import { Controls } from "./Controls";
import { CardsSkeleton } from "./DashboardSkeleton";
import { span } from "./layout";
import { StartHere } from "./StartHere";

// Set in the browser only: the full entrance plays on the first visit after the app loads.
let seen = false;
const ROWS = [["figure"], ["main", "side"], ["lower"]];

export function DashboardBody({ board, money }: { board: Dashboard; money: MoneyOverview | null }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [active, setActive] = useState<number | null>(null);
  const [first] = useState(() => !seen);
  useEffect(() => {
    seen = true;
  }, []);

  // The highlight moves on the click, ahead of the data.
  const [chosen, choose] = useOptimistic({ view: board.view, range: board.range.key });
  const go = (change: DashboardQuery) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(change)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    start(() => {
      choose({
        view: "view" in change ? (change.view === "work" ? "work" : "money") : chosen.view,
        range: "from" in change ? (change.from ? "custom" : ((change.range as typeof chosen.range | undefined) ?? chosen.range)) : chosen.range,
      });
      router.push(`${path}?${next}`, { scroll: false });
    });
  };

  const defs = cardsFor(board.role, board.view).filter((d) => board.cards.some((c) => c.id === d.id));
  const all = money ? [...defs, { place: "lower" as const }] : defs;
  let order = 0;

  return (
    <div className="group/data space-y-6">
      {pending && <span data-reload hidden />}
      <ReloadArea skeleton={<Skeleton className="h-7 w-2/3" />}>
      <Slide from="" to={board.headline.map((p) => p.text).join("")}>
      <p className="text-xl leading-7">
        {board.headline.map((part, i) =>
          part.href ? (
            <Link key={i} href={part.href} className="rounded-sm font-semibold underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{part.text}</Link>
          ) : (
            <span key={i}>{part.text}</span>
          ),
        )}
      </p>
      </Slide>
      </ReloadArea>
      <Controls board={board} chosen={chosen} go={go} refused={board.range.key !== "custom" && (params.has("from") || params.has("to"))} />
      <div className="space-y-6" aria-busy={pending}>
        {/* Money/Work changes which cards there are: show the new view's shape. */}
        {chosen.view !== board.view ? <CardsSkeleton role={board.role} view={chosen.view} /> : ROWS.map((places) => {
          const row = defs.filter((d) => places.includes(d.place) && !(board.isNew && d.place === "side"));
          const cash = places[0] === "lower" && money;
          if (!row.length && !cash) return null;
          return (
            <div key={`${board.view}-${places[0]}`} className="grid grid-cols-12 gap-4">
              {row.map((def) => {
                const delay = order++ * 60;
                const startHere = board.isNew && def.place === "main";
                return (
                  <div
                    key={def.id}
                    className={`min-w-0 animate-in fade-in fill-mode-backwards motion-reduce:animate-none ${first ? "slide-in-from-bottom-4 duration-400" : "slide-in-from-bottom-2 duration-240"} ${startHere ? "col-span-12" : span(def, all)}`}
                    style={{ animationDelay: first ? `${delay}ms` : undefined, animationTimingFunction: "cubic-bezier(0.16,1,0.3,1)" }}
                  >
                    {startHere ? (
                      <StartHere staff={board.role === "STAFF"} />
                    ) : NOW.includes(def.id) ? (
                      // "As of today" cards don't depend on the dates: they stay still.
                      <DashboardCardView def={def} card={board.cards.find((c) => c.id === def.id)!} board={board} draw={first} active={active} onActive={setActive} />
                    ) : (
                      <ReloadArea className="h-full" skeleton={<Skeleton className="h-full rounded-lg" />}>
                        <DashboardCardView def={def} card={board.cards.find((c) => c.id === def.id)!} board={board} draw={first} active={active} onActive={setActive} />
                      </ReloadArea>
                    )}
                  </div>
                );
              })}
              {cash && (
                <div className={`min-w-0 ${span({ place: "lower" }, all)}`}>
                  <CashCard money={money} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

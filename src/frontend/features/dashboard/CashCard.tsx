import Link from "next/link";
import type { MoneyOverview } from "@/backend/modules/money/schema";
import { rupees, wholeRupees } from "./format";

/** Owner and admin: what is in cash and bank today. The whole card opens the page. */
export function CashCard({ money }: { money: MoneyOverview }) {
  const active = money.accounts.filter((a) => a.isActive);
  const missing = active.some((a) => a.openingBalance === null);
  return (
    <section aria-label="Cash and bank" className="relative flex h-full flex-col gap-2 rounded-lg border bg-card p-5 text-sm hover:border-foreground/25">
      <Link href="/cash-bank" aria-label="Open Cash and bank" className="absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      <header className="flex items-start justify-between gap-2">
        <h2 className="text-[13px] leading-[18px] font-medium">Cash and bank</h2>
        <span className="shrink-0 text-xs leading-4 text-muted-foreground">As of today</span>
      </header>
      {missing ? (
        <>
          <p className="text-xl leading-7 font-semibold">Opening balances missing</p>
          <p>
            Opening balance not entered.{" "}
            <Link href="/cash-bank" className="relative text-primary underline-offset-4 hover:underline">Enter balance</Link>
          </p>
        </>
      ) : (
        <p className={`text-[28px] leading-9 font-semibold tabular-nums ${money.total.startsWith("-") ? "text-destructive" : ""}`} title={rupees(money.total)}>{wholeRupees(money.total)}</p>
      )}
      <p className="text-muted-foreground tabular-nums">{active.map((a) => `${a.name} ${wholeRupees(a.balance)}`).join(" · ")}</p>
    </section>
  );
}

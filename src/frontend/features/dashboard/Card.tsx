"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { CardDef, Dashboard, DashboardCard } from "@/backend/modules/dashboard/schema";
import { Button } from "@/frontend/components/ui/button";
import { Slide } from "@/frontend/components/moppo/slide";
import { StockMeter } from "@/frontend/components/moppo/stock-meter";
import { chartColor } from "@/frontend/features/reports/chart-colors";
import { dateText, qty } from "@/frontend/features/reports/format";
import { BarRows, Donut, Figure, Hint, TrendLine } from "./bits";
import { cardHref, changeText, HINTS, MEANING, plural, rupees, wholeRupees } from "./format";
import { MainChart } from "./MainChart";
import { ProfitTrend } from "./ProfitTrend";

export const NOW = ["overdue", "bills-to-pay", "draft-invoices", "my-drafts", "orders-to-finish", "my-recent", "low-stock", "receive-pay", "stock-value", "chase"];
const ROW = "flex items-center justify-between gap-3 rounded-md px-1 py-1.5 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring";
const muted = "text-xs text-muted-foreground";
// "3 invoices and 1 old balance": the count includes balances brought in from before Moppo.
const dueWhat = (count: number, old: number, noun: string) => [count > old && plural(count - old, noun), old > 0 && plural(old, "old balance")].filter(Boolean).join(" and ");

type Props = { def: CardDef; card: DashboardCard; board: Dashboard; draw: boolean; active: number | null; onActive: (i: number | null) => void };
/** What a card shows: `whole` makes the card one link; rows are linked one by one instead. */
type Body = { whole?: string; said?: string; warn?: "overdue" | "stock"; node: ReactNode };

function body({ card, board, draw, active, onActive }: Props): Body {
  if (!card.ok) return { node: null };
  const { range } = board;
  const href = cardHref(card.id, range);
  const change = (c: Parameters<typeof changeText>[0]) => {
    const { text, tone } = changeText(c, range.key);
    return <p className={`text-xs leading-4 ${tone === "up" ? "text-success" : tone === "down" ? "text-destructive" : "text-muted-foreground"}`}>{text}</p>;
  };
  const note = (text: ReactNode) => <p className={muted}>{text}</p>;
  const empty = (text: string, link?: [string, string]) => (
    <p className="text-muted-foreground">
      {text}{" "}
      {link && <Link href={link[0]} className="relative z-10 text-primary underline-offset-4 hover:underline">{link[1]}</Link>}
    </p>
  );
  const figure = (said: string, node: ReactNode, warn?: Body["warn"]): Body => ({ whole: href, said, warn, node });

  switch (card.id) {
    case "sales":
    case "collected": {
      const d = card.data;
      const none = Number(d.total) === 0;
      return figure(`${rupees(d.total)}, ${none ? "Nothing in this period" : changeText(d.change, range.key).text}`, (
        <>
          <Figure money={d.total} fromZero={draw} />
          {none ? note("Nothing in this period") : change(d.change)}
          <Slide from={range.from} to={range.to}><TrendLine points={d.points} colour={chartColor(card.id)} active={active} draw={draw} /></Slide>
          {d.last14 && note("Last 14 days")}
        </>
      ));
    }
    case "my-invoices": {
      const d = card.data;
      return figure(`${plural(d.count, "invoice")}, ${rupees(d.total)}`, (
        <>
          <Figure count={d.count} fromZero={draw} />
          <p className="tabular-nums">{d.count === 1 ? "invoice" : "invoices"}, {wholeRupees(d.total)}</p>
          {d.count === 0 ? note("Nothing in this period") : change(d.change)}
          <Slide from={range.from} to={range.to}><TrendLine points={d.points} colour={chartColor("sales")} active={null} draw={draw} /></Slide>
        </>
      ));
    }
    case "overdue": {
      const d = card.data;
      if (!d.count) return figure("Nothing is overdue", <><Figure money={d.amount} fromZero={draw} />{empty("Nothing is overdue")}</>);
      const what = dueWhat(d.count, d.oldBalances, "invoice");
      return figure(`${rupees(d.amount)}, ${what}, oldest ${plural(d.oldestDays, "day")} late`, (
        <>
          <Figure money={d.amount} fromZero={draw} />
          <p>{what}, <span className="text-destructive">oldest {plural(d.oldestDays, "day")} late</span></p>
        </>
      ), "overdue");
    }
    case "gross-profit": {
      const d = card.data;
      if (d.amount === null) return figure("Not known yet", <><p className="text-xl leading-7 font-semibold">Not known yet</p>{note("Shows after your next invoice with a cost")}</>);
      const missing = d.invoices - d.covered;
      return figure(`${rupees(d.amount)}, margin ${d.marginPercent}%`, (
        <>
          <Figure money={d.amount} fromZero={draw} />
          <p>{d.marginPercent}% margin</p>
          <p className={muted}>Before returns</p>
          {change(d.change)}
          {d.points.filter((p) => p.value !== null).length > 0 && (
            <div className="relative z-10">
              <ProfitTrend points={d.points} draw={draw} />
              {d.last14 && <p className={muted}>Last 14 days</p>}
            </div>
          )}
          {missing > 0 && note(`Covers ${d.covered} of ${plural(d.invoices, "invoice")}. ${missing} ${missing === 1 ? "has" : "have"} an item with no cost.`)}
        </>
      ));
    }
    case "bills-to-pay": {
      const d = card.data;
      const what = dueWhat(d.count, d.oldBalances, "bill");
      return figure(d.count ? `${rupees(d.amount)}, ${what}, ${d.late} late` : "Nothing due in the next 7 days", (
        <>
          <Figure money={d.amount} fromZero={draw} />
          {d.count ? <p>{what}, <span className={d.late ? "text-destructive" : ""}>{d.late} late</span></p> : empty("Nothing due in the next 7 days")}
        </>
      ));
    }
    case "draft-invoices":
    case "my-drafts": {
      const d = card.data;
      const none = d.anyInvoices ? "All invoices are issued" : "No invoices yet";
      return figure(d.count ? plural(d.count, "draft") : none, <><Figure count={d.count} fromZero={draw} />{d.count ? <p>{d.count === 1 ? "draft" : "drafts"}</p> : empty(none)}</>);
    }
    case "orders-to-finish": {
      const { count } = card.data;
      return figure(count ? plural(count, "order") : "All orders are finished", <><Figure count={count} fromZero={draw} />{count ? <p>{count === 1 ? "order" : "orders"}</p> : empty("All orders are finished")}</>);
    }
    case "sales-collections":
      return { node: <MainChart data={card.data} range={range} draw={draw} active={active} onActive={onActive} /> };
    case "my-recent":
      return {
        node: card.data.rows.length === 0 ? empty("Invoices you make will show here.", ["/sales/new", "New invoice"]) : (
          <>
            <ul>
              {card.data.rows.map((r) => (
                <li key={r.invoiceId}>
                  <Link href={`/sales/${r.invoiceId}`} className={ROW}>
                    <span className="w-24 truncate">{r.number ?? "Draft"}</span>
                    <span className="min-w-0 flex-1 truncate">{r.customer}</span>
                    <span className={muted}>{dateText(r.date)}</span>
                    <span className="w-24 text-right tabular-nums">{rupees(r.total)}</span>
                    <span className={`w-16 ${muted}`}>{r.status[0] + r.status.slice(1).toLowerCase()}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <Link href={href} className="text-primary underline-offset-4 hover:underline">All my invoices</Link>
          </>
        ),
      };
    case "top-customers":
      return {
        node: (
          <Slide from={range.from} to={range.to}>
            {card.data.rows.length === 0 ? empty("No sales in this period.") : (
              <BarRows draw={draw} rows={card.data.rows.map((r) => ({ key: r.contactId, name: r.name, amount: r.amount, href: `/reports/sales-register?contact=${r.contactId}&from=${range.from}&to=${range.to}` }))} />
            )}
          </Slide>
        ),
      };
    case "low-stock": {
      const d = card.data;
      if (!d.anyReorderLevel) return { node: empty("Set a reorder level on an item to see it here when it runs low.", ["/items", "Items"]) };
      if (!d.count) return { node: empty("Nothing is low.") };
      return {
        warn: "stock",
        node: (
          <>
            <p className="mb-2">{plural(d.count, "item")} low</p>
            <ul>
              {d.rows.map((r) => (
                <li key={r.itemId}>
                  <Link href={`/stock/${r.itemId}`} className={ROW}>
                    <span className="min-w-0 flex-1 truncate">{r.name}</span>
                    <StockMeter onHand={r.onHand} reorderLevel={r.reorderLevel} />
                    <span className="tabular-nums">{qty(r.onHand, r.unit)} <span className={muted}>of {qty(r.reorderLevel)}</span></span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ),
      };
    }
    case "receive-pay": {
      const sides = [
        { label: "To receive", value: card.data.receive, to: "/reports/receivables", means: "Money you are still waiting for" },
        { label: "To pay", value: card.data.pay, to: "/reports/payables", means: "Money you still owe suppliers" },
      ];
      return {
        node: (
          <div className="grid grid-cols-2 gap-4">
            {sides.map((s) => (
              <Link key={s.to} href={s.to} className="rounded-md outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                <p>{s.label}</p>
                <p className={muted}>{s.means}</p>
                <p className="text-[28px] leading-9 font-semibold tabular-nums" title={rupees(s.value)}>{wholeRupees(s.value)}</p>
              </Link>
            ))}
          </div>
        ),
      };
    }
    case "stock-value": {
      const d = card.data;
      return {
        node: (
          <div className="space-y-2">
            <p className="sr-only">{rupees(d.total)}</p>
            {d.types.length === 0 ? (
              <>
                <Figure money={d.total} fromZero={draw} />
                {empty("Add opening stock to see its value.", ["/stock/opening", "Opening stock"])}
              </>
            ) : Number(d.total) === 0 ? (
              // A donut of zeros draws nothing.
              empty("No stock value yet.", d.noCostCount > 0 ? ["/items", "Items"] : undefined)
            ) : (
              <Donut draw={draw} total={d.total} rows={d.types.map((t) => ({ key: t.kindId, name: t.name, amount: t.amount, href }))} />
            )}
            {d.noCostCount > 0 && note(`${plural(d.noCostCount, "item has", "items have")} no cost set`)}
          </div>
        ),
      };
    }
    case "chase":
      return {
        node: card.data.rows.length === 0 ? empty("Nothing is overdue.") : (
          <>
            <ul>
              {card.data.rows.map((r) => (
                <li key={r.invoiceId}>
                  <Link href={r.openingDue ? `/contacts/${r.contactId}` : `/sales/${r.invoiceId}`} className={ROW}>
                    <span className="min-w-0 flex-1 truncate">{r.customer}</span>
                    <span className={muted}>{r.number}</span>
                    <span className="text-destructive">{plural(r.daysLate, "day")} late</span>
                    <span className="w-28 text-right tabular-nums">{rupees(r.amountDue)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <Link href={href} className="text-primary underline-offset-4 hover:underline">All overdue invoices</Link>
          </>
        ),
      };
  }
}

export function DashboardCardView(props: Props) {
  const { def, card, board } = props;
  const router = useRouter();
  const b = body(props);
  const period = NOW.includes(def.id) ? "As of today" : board.range.key === "month" ? "This month" : "Chosen dates";
  const headingLink = !b.whole && card.ok && def.id !== "receive-pay" && def.id !== "sales-collections";
  return (
    <section className="group relative h-full">
      {b.whole && (
        <Link href={b.whole} aria-label={`${def.title}, ${period.toLowerCase()}: ${b.said}.`} title={b.said} className="absolute inset-0 z-[1] rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      )}
      <div className={`flex h-full flex-col gap-2 rounded-lg border bg-card p-5 text-sm ${b.whole ? "relative top-0 transition-[top,border-color] duration-120 group-hover:-top-0.5 group-hover:border-foreground/25 motion-reduce:group-hover:top-0" : ""}`}>
        <header className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {b.warn && <TriangleAlert aria-hidden="true" className={`size-3.5 ${b.warn === "overdue" ? "text-destructive" : "text-warning"}`} />}
            <h2 className="text-[13px] leading-[18px] font-medium">
              {headingLink ? <Link href={cardHref(def.id, board.range)} className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{def.title}</Link> : def.title}
            </h2>
            {HINTS[def.id] && <Hint terms={HINTS[def.id]!} />}
          </div>
          <span className="shrink-0 text-xs leading-4 text-muted-foreground">{period}</span>
        </header>
        {MEANING[def.id] && <p className={`min-h-8 ${muted} leading-4`}>{MEANING[def.id]}</p>}
        {card.ok ? b.node : (
          <div className="space-y-2">
            <p>Couldn&apos;t load this.</p>
            <Button variant="outline" size="sm" onClick={() => router.refresh()}>Try again</Button>
          </div>
        )}
      </div>
    </section>
  );
}

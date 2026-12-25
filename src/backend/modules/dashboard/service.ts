import { Prisma } from "@prisma/client";
import { authorize, type Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import type { ServiceError, ServiceResult } from "@/backend/lib/result";
import { runService } from "@/backend/lib/service-run";
import { openWithDue } from "@/backend/modules/payments/due";
import { todayIst } from "@/backend/modules/payments/schema";
import { lowStock, payablesAgeing, receivablesAgeing, salesRegister, stockValuation } from "@/backend/modules/reports/service";
import type { ReportResult } from "@/backend/modules/reports/schema";
import { REF } from "@/backend/modules/sales/schema";
import { cardsFor } from "./cards";
import { addDays, changeOf, chartDates, dashboardRange, daysFrom } from "./range";
import type { CardData, CardId, Dashboard, DashboardCard, DashboardQuery, Dates, HeadlinePart, RangeKey } from "./schema";

// The dashboard only reads. Each card has one loader with its own authorize: the card list says
// what is shown, the loader is the lock. A loader that fails leaves its card without figures.

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;
const ZERO = new Decimal(0);
const day = (d: Date) => d.toISOString().slice(0, 10);
const m2 = (v: Decimal) => v.toFixed(2);
const sumOf = (xs: Decimal[]) => xs.reduce((a, b) => a.plus(b), ZERO);

const report = async <T>(r: Promise<ReportResult<T>>): Promise<T> => {
  const x = await r;
  if (!x.ok) throw new Error(`report failed: ${x.error.code}`);
  return x.data;
};

/** One figure per day, for sales (issued invoices, by invoice date) or collected (active receipts, by payment date). */
type Days = Map<string, { total: Decimal; count: number }>;
const totalIn = (days: Days, { from, to }: Dates) => {
  const hit = [...days].filter(([d]) => d >= from && d <= to).map(([, v]) => v);
  return { total: sumOf(hit.map((v) => v.total)), count: hit.reduce((a, v) => a + v.count, 0) };
};
/** The points of a chart: the range's own days only, but the 14-day window in full. */
/** The dates a trend line shows, and the invoice or payment days each one adds up. */
const bucketsOf = (c: ReturnType<typeof chartDates>, range: Dates) => {
  const from = c.last14 ? c.dates[0] : range.from;
  return c.dates.map((date) => ({ date, span: c.monthly ? { from: max(from, `${date}-01`), to: min(range.to, `${date}-31`) } : { from: date, to: date } }));
};
const pointsOf = (days: Days, range: Dates) => {
  const c = chartDates(range);
  const points = bucketsOf(c, range).map(({ date, span }) => ({ date, value: m2(totalIn(days, span).total) }));
  return { points, last14: c.last14 };
};
const max = (a: string, b: string) => (a > b ? a : b);
const min = (a: string, b: string) => (a < b ? a : b);

const rupees = (text: string) => {
  const n = Number(text);
  return Math.abs(n) >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : `₹${Math.round(n).toLocaleString("en-IN")}`;
};
const count = (n: number, noun: string) => `${n.toLocaleString("en-IN")} ${noun}${n === 1 ? "" : "s"}`;

export function getDashboard(ctxIn: Ctx, q: DashboardQuery = {}): Promise<ServiceResult<Dashboard, ServiceError>> {
  const errors = { busy: { code: "RETRY", message: "The system was busy. Try again." }, retry: { code: "RETRY", message: "The connection dropped. Try again." } };
  return runService(ctxIn, "company.read", errors, async (ctx, client, role) => {
    const co = ctx.companyId;
    const me = ctx.userId;
    const today = todayIst();
    const view = role === "OWNER" && q.view === "work" ? "work" : "money";
    const { range, previous } = dashboardRange(q, today);
    const shown = chartDates(range);
    const readFrom = min(previous.from, shown.last14 ? shown.dates[0] : range.from);

    const seen = new Map<string, Promise<unknown>>();
    const once = <T>(key: string, fn: () => Promise<T>) => {
      if (!seen.has(key)) seen.set(key, fn());
      return seen.get(key) as Promise<T>;
    };

    const salesDays = (mine: boolean) => once<Days>(`sales:${mine}`, async () => {
      const rows = await client.sale.groupBy({
        by: ["invoiceDate"], _sum: { total: true }, _count: true,
        where: { status: "ISSUED", invoiceDate: { gte: new Date(readFrom), lte: new Date(range.to) }, ...(mine ? { createdById: me } : {}) },
      });
      return new Map(rows.map((r) => [day(r.invoiceDate), { total: r._sum.total ?? ZERO, count: r._count }]));
    });
    const collectedDays = () => once<Days>("collected", async () => {
      const rows = await client.payment.groupBy({
        by: ["paidOn"], _sum: { amount: true }, _count: true,
        where: { status: "ACTIVE", direction: "RECEIVED", isRefund: false, mode: { not: "SET_OFF" }, paidOn: { gte: new Date(readFrom), lte: new Date(range.to) } },
      });
      return new Map(rows.map((r) => [day(r.paidOn), { total: r._sum.amount ?? ZERO, count: r._count }]));
    });
    const figure = (days: Days) => {
      const now = totalIn(days, range);
      return { total: m2(now.total), count: now.count, change: changeOf(now.total, totalIn(days, previous).total), ...pointsOf(days, range) };
    };

    const oldOf = (rows: { kind: string }[]) => rows.filter((r) => r.kind === "OPENING").length;
    const overdue = () => once("overdue", () => openWithDue(client, co, "RECEIVED", addDays(today, -1)));
    const bills = () => once("bills", () => openWithDue(client, co, "PAID", addDays(today, 7)));
    const low = () => once("low", () => report(lowStock(ctx, {})));
    const anyInvoices = () => once("any", async () => (await client.sale.count({ take: 1 })) > 0);
    const myDrafts = () => client.sale.count({ where: { status: "DRAFT", createdById: me } });

    /** Every issued invoice the gross profit card needs, with the cost saved on its stock lines. */
    const invoiceCosts = () => client.$queryRaw<{ date: Date; subtotal: Decimal; cost: Decimal; missing: boolean }[]>`
        SELECT s."invoiceDate" AS date, s.subtotal, COALESCE(SUM(-m.quantity * m."unitCost"), 0) AS cost, COALESCE(bool_or(m.id IS NOT NULL AND m."unitCost" IS NULL), false) AS missing
        FROM "Sale" s
        LEFT JOIN "StockMovement" m ON m."companyId" = ${co} AND m."refId" = s.id AND (
          (s."amendCount" = 0 AND m."refType" = ${REF.SALE})
          OR (s."amendCount" > 0 AND m."refType" = ${REF.AMEND} AND starts_with(m."idempotencyKey", ${`${REF.AMEND}:`} || s.id || ':' || s."amendCount" || ':')))
        WHERE s."companyId" = ${co} AND s.status = 'ISSUED' AND s."invoiceDate" BETWEEN ${readFrom}::date AND ${range.to}::date
        GROUP BY s.id`;
    /** Profit of the invoices in `span`. An invoice with a stock line that has no saved cost is left out whole. */
    const profit = (all: Awaited<ReturnType<typeof invoiceCosts>>, { from, to }: Dates) => {
      const rows = all.filter((r) => day(r.date) >= from && day(r.date) <= to);
      const known = rows.filter((r) => !r.missing);
      const sales = sumOf(known.map((r) => new Decimal(r.subtotal)));
      const amount = sales.minus(sumOf(known.map((r) => new Decimal(r.cost))));
      return { amount, sales, covered: known.length, invoices: rows.length };
    };

    const loaders: { [K in CardId]: [Action, () => Promise<CardData[K]>] } = {
      overdue: ["report.full", async () => {
        const rows = await overdue();
        return { amount: m2(sumOf(rows.map((r) => r.owed))), count: rows.length, oldestDays: rows.length ? daysFrom(rows[0].dueDay, today) : 0, oldBalances: oldOf(rows) };
      }],
      chase: ["report.full", async () => ({
        rows: (await overdue()).slice(0, 5).map((r) => ({ invoiceId: r.id, openingDue: r.kind === "OPENING", contactId: r.contactId, customer: r.name, number: r.number, daysLate: daysFrom(r.dueDay, today), amountDue: m2(r.owed) })),
      })],
      sales: ["report.full", async () => {
        const { total, change, points, last14 } = figure(await salesDays(false));
        return { total, change, points, last14 };
      }],
      collected: ["report.full", async () => {
        const { total, change, points, last14 } = figure(await collectedDays());
        return { total, change, points, last14 };
      }],
      "sales-collections": ["report.full", async () => {
        const [s, c] = [figure(await salesDays(false)), figure(await collectedDays())];
        return { sales: s.total, collected: c.total, last14: s.last14, points: s.points.map((p, i) => ({ date: p.date, sales: p.value, collected: c.points[i].value })) };
      }],
      "gross-profit": ["report.full", async () => {
        const rows = await invoiceCosts();
        const [now, before] = [profit(rows, range), profit(rows, previous)];
        return {
          amount: now.covered ? m2(now.amount) : null,
          marginPercent: now.sales.isZero() ? 0 : Math.round(now.amount.div(now.sales).times(100).toNumber()),
          covered: now.covered, invoices: now.invoices,
          change: now.covered && before.covered ? changeOf(now.amount, before.amount, true) : { kind: "none" },
          points: bucketsOf(shown, range).map(({ date, span }) => {
            const p = profit(rows, span);
            return { date, value: p.covered ? m2(p.amount) : null };
          }),
          last14: shown.last14,
        };
      }],
      "bills-to-pay": ["purchase.read", async () => {
        const rows = await bills();
        return { amount: m2(sumOf(rows.map((r) => r.owed))), count: rows.length, late: rows.filter((r) => r.dueDay < today).length, oldBalances: oldOf(rows) };
      }],
      "draft-invoices": ["sale.read", async () => ({ count: await client.sale.count({ where: { status: "DRAFT" } }), anyInvoices: await anyInvoices() })],
      "my-invoices": ["sale.read", async () => figure(await salesDays(true))],
      "my-drafts": ["sale.read", async () => ({ count: await myDrafts(), anyInvoices: await anyInvoices() })],
      "my-recent": ["sale.read", async () => {
        const rows = await client.sale.findMany({
          where: { createdById: me }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 8,
          select: { id: true, number: true, buyerName: true, invoiceDate: true, total: true, status: true },
        });
        return { rows: rows.map((r) => ({ invoiceId: r.id, number: r.number, customer: r.buyerName, date: day(r.invoiceDate), total: m2(r.total), status: r.status })) };
      }],
      "orders-to-finish": ["production.read", async () => ({ count: await client.productionOrder.count({ where: { status: { in: ["DRAFT", "PART_DONE"] } } }) })],
      "low-stock": ["stock.read", async () => {
        const r = await low();
        return {
          count: r.total,
          anyReorderLevel: r.total > 0 || (await client.item.count({ where: { isActive: true, reorderLevel: { gt: 0 } }, take: 1 })) > 0,
          rows: r.rows.slice(0, 5).map((x) => ({ itemId: x.itemId, name: x.name, onHand: x.onHand, reorderLevel: x.reorderLevel, unit: x.unit })),
        };
      }],
      "top-customers": ["report.full", async () => {
        const r = await report(salesRegister(ctx, { from: range.from, to: range.to }));
        return { rows: r.chart.topCustomers.map((c) => ({ contactId: c.contactId, name: c.name, amount: c.total })) };
      }],
      "receive-pay": ["report.full", async () => {
        const [r, p] = await Promise.all([report(receivablesAgeing(ctx, {})), report(payablesAgeing(ctx, {}))]);
        return { receive: r.totals.open, pay: p.totals.open };
      }],
      "stock-value": ["report.full", async () => {
        const r = await report(stockValuation(ctx, {}));
        return { total: r.totals.value, noCostCount: r.chart.noCostCount, types: r.chart.byKind.map((k) => ({ kindId: k.kindId ?? "other", name: k.kindName, amount: k.value })) };
      }],
    };

    const load = async (id: CardId): Promise<DashboardCard> => {
      const [action, fn] = loaders[id];
      try {
        await authorize(ctx, action);
        return { id, ok: true, data: await fn() } as DashboardCard;
      } catch (e) {
        console.error(`[dashboard] card ${id} failed`, e);
        return { id, ok: false };
      }
    };

    // Cards for things the business does not do are left out.
    const [tracked, recipes, openOrders, any] = await Promise.all([
      client.itemKind.count({ where: { tracksStock: true }, take: 1 }),
      client.recipe.count({ where: { isActive: true }, take: 1 }),
      client.productionOrder.count({ where: { status: { in: ["DRAFT", "PART_DONE"] } }, take: 1 }),
      anyInvoices(),
    ]);
    const list = cardsFor(role, view).filter(
      (c) => !((c.id === "low-stock" || c.id === "stock-value") && !tracked) && !(c.id === "orders-to-finish" && !recipes && !openOrders)
    );
    const cards = await Promise.all(list.map((c) => load(c.id)));
    const isNew = !any;

    // The headline: only figures this role's cards already hold (plus low stock for the owner).
    const dataOf = async <K extends CardId>(id: K): Promise<CardData[K] | undefined> => {
      const c = cards.find((x) => x.id === id);
      return c?.ok ? (c.data as CardData[K]) : undefined;
    };
    const headline = isNew ? [{ text: "Nothing here yet. Start with the steps below." }] : await headlineOf();

    async function headlineOf(): Promise<HeadlinePart[]> {
      const words: Record<RangeKey, string> = { today: "Today", month: "This month", "last-month": "Last month", year: "This year", custom: "In these dates" };
      const word = words[range.key];
      const money = role === "OWNER" && view === "money";
      const dates = `from=${range.from}&to=${range.to}`;
      const lead: HeadlinePart[] = [];
      const items: HeadlinePart[][] = [];

      const od = await dataOf("overdue");
      if (od?.count) items.push([{ text: rupees(od.amount), href: "/sales?due=overdue", warn: "overdue" }, { text: " is overdue" }]);

      let stock: number | undefined = (await dataOf("low-stock"))?.count;
      if (money && tracked) stock = await low().then((r) => r.total, () => undefined);
      const lowPart: HeadlinePart[] = stock ? [{ text: `${count(stock, "item")} ${stock === 1 ? "is" : "are"} low on stock`, href: "/reports/stock?tab=low", warn: "stock" }] : [];

      if (role === "STAFF") {
        const mine = await dataOf("my-invoices");
        const drafts = await dataOf("my-drafts");
        if (mine) lead.push({ text: `${word} you made ` }, { text: count(mine.count, "invoice"), href: `/sales?mine=1&status=ISSUED&${dates}` }, { text: ". " });
        if (drafts?.count) items.push([{ text: `${count(drafts.count, "draft")} ${drafts.count === 1 ? "is" : "are"} waiting`, href: "/sales?mine=1&status=DRAFT" }]);
      } else if (money) {
        const [s, c] = [await dataOf("sales"), await dataOf("collected")];
        if (s && c) lead.push({ text: `${word} you sold ` }, { text: rupees(s.total), href: `/reports/sales-register?${dates}` }, { text: " and collected " }, { text: rupees(c.total), href: `/payments?${dates}` }, { text: ". " });
      } else {
        const b = await dataOf("bills-to-pay");
        if (b?.count) items.push([{ text: `${count(b.count, "bill")} ${b.count === 1 ? "is" : "are"} due this week`, href: "/purchases?due=week" }]);
      }
      if (lowPart.length) items.push(lowPart);

      // "Nothing needs you" is claimed only when every figure behind it loaded.
      const failed = cards.some((x) => !x.ok && ["overdue", "low-stock", "my-drafts", "bills-to-pay"].includes(x.id)) || (money && !!tracked && stock === undefined);
      if (!items.length) {
        if (failed) return lead;
        return [...lead, { text: role === "STAFF" ? "No drafts are waiting and no items are low." : "Nothing is overdue and no items are low." }];
      }
      const joined = items.flatMap((part, i) => [...(i === 0 ? [] : [{ text: i === items.length - 1 ? " and " : ", " }]), ...part]);
      return [...lead, ...joined, { text: "." }];
    }

    return { role, view, range, previous, headline, isNew, cards };
  });
}

import Link from "next/link";
import type { RecordActivity } from "@/backend/database/audit";
import { Fragment } from "react";
import type { CompletionPreview, OrderView } from "@/backend/modules/production/schema";
import { Alert, AlertDescription, AlertTitle } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { DetailList } from "@/frontend/components/moppo/detail-list";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { ORDER_VOCAB } from "@/frontend/features/activity/documents";
import { ago, RecentActivity } from "@/frontend/features/activity/RecentActivity";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay, formatDayTime } from "@/frontend/features/stock/format";
import { LINK, qty } from "./format";
import { StatusChip } from "./StatusChip";
import { OrderButtons, RebuildButton } from "./OrderButtons";

// On a phone the table scrolls sideways; the item column stays put.
const PIN_ITEM = "sticky left-0 z-10 min-w-32 bg-card whitespace-normal";

function CancelledNote({ order }: { order: OrderView }) {
  if (order.status !== "CANCELLED") return null;
  const by = order.cancelledBy?.name ? ` by ${order.cancelledBy.name}` : "";
  return (
    <Alert>
      <AlertDescription>
        {order.discarded
          ? "Cancelled draft. It never got a number and changed no stock."
          : `Cancelled on ${formatDay(order.cancelledAt!)}${by}. Reason: ${order.cancelReason?.replace(/\.+$/, "")}. Its parts were put back into stock.`}
      </AlertDescription>
    </Alert>
  );
}

function Runs({ order, showCosts }: { order: OrderView; showCosts: boolean }) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>Runs</CardTitle>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Run</TableHead>
              <TableHead>Date</TableHead>
              <TableHead className="text-right">Good</TableHead>
              <TableHead className="text-right">Rejected</TableHead>
              {showCosts && <TableHead className="text-right">Cost</TableHead>}
              <TableHead>By</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="tabular-nums">
            {order.runs.map((r) => {
              const note = [r.note, r.status === "CANCELLED" && `Cancelled: ${r.cancelReason}`].filter(Boolean).join(" · ");
              return (
                <Fragment key={r.runNo}>
                  <TableRow className={`hover:bg-transparent ${r.status === "CANCELLED" ? "text-muted-foreground" : ""} ${note ? "border-0" : ""}`}>
                    <TableCell>{r.runNo}</TableCell>
                    <TableCell>{formatDay(r.date)}</TableCell>
                    <TableCell className="text-right">{qty(r.good)}</TableCell>
                    <TableCell className="text-right">{qty(r.rejected)}</TableCell>
                    {showCosts && <TableCell className="text-right">{r.cost ? formatMoney(r.cost) : "—"}</TableCell>}
                    <TableCell>{r.by.name ?? "—"}</TableCell>
                  </TableRow>
                  {note && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={showCosts ? 6 : 5} className="pt-0 text-xs whitespace-normal text-muted-foreground">
                        {note}
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

export function OrderViewPage({ order, check, showCosts, activity }: { activity: RecordActivity[]; order: OrderView; check: CompletionPreview | null; showCosts: boolean }) {
  // Server component: rendered once per request, so the clock read is stable.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const draft = order.status === "DRAFT";
  const parts = order.lines.filter((l) => l.role === "CONSUME");
  const made = order.lines.find((l) => l.role === "PRODUCE");
  const partDone = order.status === "PART_DONE";
  const open = draft || partDone;
  const finished = order.status === "COMPLETED";
  const showRuns = order.runs.length > 1 || Number(order.rejectedQuantity) > 0 || order.closed !== null;
  const progress = order.runs.length > 0 && order.status !== "CANCELLED";
  const stock = new Map((check?.lines ?? []).map((l) => [l.lineNo, l]));
  const shortages = check?.shortages ?? [];
  const shortage = shortages.length ? shortages.map((s) => `${s.itemName} ${qty(s.shortBy)} ${s.unit}`).join(", ") : null;
  // Some parts have no cost price: the totals would be wrong, so show a dash and say why.
  const unknownCost = order.costExcludes.length > 0;
  const total = draft ? order.estimatedCost : order.componentCost;
  const costNote = unknownCost ? `Cost not worked out: no cost price on ${order.costExcludes.join(", ")}.` : null;
  const events = [
    { text: "Draft created", by: order.createdBy.name, at: order.createdAt },
    ...order.runs.flatMap((r) => [
      { text: `Run ${r.runNo}: ${qty(r.good)} made${Number(r.rejected) > 0 ? `, ${qty(r.rejected)} rejected` : ""}`, by: r.by.name, at: r.createdAt },
      // Cancelling the whole order cancels its run at the same moment: one line is enough.
      r.cancelledAt && r.cancelledAt !== order.cancelledAt ? { text: `Run ${r.runNo} cancelled: ${r.cancelReason}`, by: r.cancelledBy?.name ?? null, at: r.cancelledAt } : null,
    ]),
    order.closed && { text: `Closed at ${qty(order.madeQuantity)} of ${qty(order.quantity)}: ${order.closed.reason}`, by: order.closed.by.name, at: order.closed.at },
    order.completedAt && !order.closed && { text: `Completed as ${order.number}`, by: order.completedBy?.name ?? null, at: order.completedAt },
    order.cancelledAt && { text: order.discarded ? "Draft cancelled" : `Cancelled: ${order.cancelReason}`, by: order.cancelledBy?.name ?? null, at: order.cancelledAt },
  ]
    .filter((e): e is { text: string; by: string | null; at: string } => Boolean(e))
    .sort((a, b) => a.at.localeCompare(b.at));

  return (
    <div className="space-y-6">
      <RecordName name={order.number ?? "Draft"} />
      <PageHeader
        title={order.number ?? "Draft"}
        badge={<StatusChip status={order.status} />}
        caption={`${order.outputItemName} · ${qty(order.quantity)} ${order.outputUnitName}`}
        action={<OrderButtons order={order} shortage={shortage} />}
      />
      {progress && (
        <div className="max-w-sm space-y-1.5">
          <p className="text-sm tabular-nums">
            {qty(order.madeQuantity)} of {qty(order.quantity)} made{Number(order.rejectedQuantity) > 0 && `, ${qty(order.rejectedQuantity)} rejected`}
          </p>
          <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary" style={{ width: `${Math.min(100, (Number(order.madeQuantity) / Number(order.quantity)) * 100)}%` }} />
          </div>
        </div>
      )}
      <CancelledNote order={order} />
      {order.closed && (
        <Alert>
          <AlertDescription>
            Closed at {qty(order.madeQuantity)} of {qty(order.quantity)} on {formatDay(order.closed.at)}{order.closed.by.name && ` by ${order.closed.by.name}`}. Reason: {order.closed.reason.replace(/\.+$/, "")}.
          </AlertDescription>
        </Alert>
      )}
      {shortages.length > 0 && (
        <Alert role="alert">
          <AlertTitle>Not enough stock to complete</AlertTitle>
          <AlertDescription>
            Not enough stock to make all of it. Finish what you can, or add stock.
            <Button variant="outline" size="sm" className="mt-3" nativeButton={false} render={<Link href={`/stock/${shortages[0].itemId}`} />}>
              Go to stock
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {draft && order.recipeChanged && (
        <Alert>
          <AlertTitle>Recipe changed</AlertTitle>
          <AlertDescription>
            The <Link href={`/production/recipes/${order.recipeId}/edit`} className={LINK}>recipe</Link> changed since this order was made. Its parts were kept as they were.
            {order.can.refresh && <RebuildButton id={order.id} version={order.version} />}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Parts</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className={PIN_ITEM}>Item</TableHead>
                  <TableHead className="text-right">{draft ? "Needed" : partDone ? "Used so far" : finished ? "Used" : "Planned"}</TableHead>
                  {partDone && <TableHead className="text-right">Still needed</TableHead>}
                  {open && <TableHead className="text-right">On hand</TableHead>}
                  {open && <TableHead className="text-right">Short by</TableHead>}
                  {showCosts && <TableHead className="text-right">{draft ? "Estimated cost" : "Cost"}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody className="tabular-nums">
                {parts.map((l) => {
                  const s = stock.get(l.lineNo);
                  const short = s && s.shortBy !== "0" && Number(s.shortBy) > 0;
                  return (
                    <TableRow key={l.lineNo} className="hover:bg-transparent">
                      <TableCell className={PIN_ITEM}>
                        <Link href={finished ? `/stock/${l.itemId}` : `/items/${l.itemId}`} className={LINK}>
                          {l.itemName}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right">
                        {qty((partDone || finished) && l.used !== null ? l.used : l.quantity)} {l.unitName}
                      </TableCell>
                      {partDone && <TableCell className="text-right">{s ? `${qty(s.needed)} ${s.unit}` : "—"}</TableCell>}
                      {open && (
                        <TableCell className="text-right">
                          {s ? (
                            <Link href={`/stock/${l.itemId}`} className={LINK}>
                              {qty(s.onHand)} {s.unit}
                            </Link>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                      )}
                      {open && <TableCell className={`text-right ${short ? "text-destructive" : ""}`}>{short ? `${qty(s.shortBy)} ${s.unit}` : "—"}</TableCell>}
                      {showCosts && <TableCell className="text-right">{l.lineCost && !order.costExcludes.includes(l.itemName) ? formatMoney(l.lineCost) : "—"}</TableCell>}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {showCosts && (
              <>
                <p className="flex justify-between gap-3 text-sm tabular-nums">
                  <span>{draft ? "Estimated cost of parts" : "Total cost of parts"}</span>
                  <span>{total && !unknownCost ? formatMoney(total) : "—"}</span>
                </p>
                {costNote && <p className="text-xs text-warning">{costNote}</p>}
              </>
            )}
          </CardContent>
        </Card>
        {showRuns && <Runs order={order} showCosts={showCosts} />}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Item made</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  {
                    label: "Item",
                    value: (
                      <Link href={`/items/${order.outputItemId}`} className={LINK}>
                        {order.outputItemName}
                      </Link>
                    ),
                  },
                  { label: "Quantity", value: `${qty(order.quantity)} ${order.outputUnitName}` },
                  { label: "Recipe", value: <Link href={`/production/recipes/${order.recipeId}/edit`} className={LINK}>Open recipe</Link> },
                  ...(showCosts ? [{ label: `Cost per ${order.outputUnitName}`, value: made?.unitCost && !unknownCost ? formatMoney(made.unitCost) : null }] : []),
                ]}
              />
              {showCosts && draft && <p className="mt-3 text-xs text-muted-foreground">The final cost is worked out when the order is completed.</p>}
              {costNote && <p className="mt-3 text-xs text-warning">{costNote}</p>}
            </CardContent>
          </Card>
          {activity.length > 0 && <RecentActivity entries={activity} vocab={ORDER_VOCAB} />}
          <Card>
            <CardHeader>
              <CardTitle>History</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-4">
                {events.map((e) => (
                  <li key={e.text} className="space-y-1">
                    <p className="text-sm text-foreground">{e.text}</p>
                    <p className="text-xs text-muted-foreground" title={formatDayTime(e.at)}>
                      {[e.by, ago(new Date(e.at), now)].filter(Boolean).join(" · ")}
                    </p>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

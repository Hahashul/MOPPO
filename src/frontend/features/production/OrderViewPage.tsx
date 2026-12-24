import Link from "next/link";
import type { CompletionPreview, OrderView } from "@/backend/modules/production/schema";
import { Alert, AlertDescription, AlertTitle } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { DetailList } from "@/frontend/components/moppo/detail-list";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { ago } from "@/frontend/features/activity/RecentActivity";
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

export function OrderViewPage({ order, check, showCosts }: { order: OrderView; check: CompletionPreview | null; showCosts: boolean }) {
  // Server component: rendered once per request, so the clock read is stable.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const draft = order.status === "DRAFT";
  const parts = order.lines.filter((l) => l.role === "CONSUME");
  const made = order.lines.find((l) => l.role === "PRODUCE");
  const stock = new Map((check?.lines ?? []).map((l) => [l.lineNo, l]));
  const shortages = check?.shortages ?? [];
  const shortage = shortages.length ? shortages.map((s) => `${s.itemName} ${qty(s.shortBy)} ${s.unit}`).join(", ") : null;
  // Some parts have no cost price: the totals would be wrong, so show a dash and say why.
  const unknownCost = order.costExcludes.length > 0;
  const total = draft ? order.estimatedCost : order.componentCost;
  const costNote = unknownCost ? `Cost not worked out: no cost price on ${order.costExcludes.join(", ")}.` : null;
  const events = [
    { text: "Draft created", by: order.createdBy.name, at: order.createdAt },
    order.completedAt && { text: `Completed as ${order.number}`, by: order.completedBy?.name ?? null, at: order.completedAt },
    order.cancelledAt && { text: order.discarded ? "Draft cancelled" : `Cancelled: ${order.cancelReason}`, by: order.cancelledBy?.name ?? null, at: order.cancelledAt },
  ].filter((e): e is { text: string; by: string | null; at: string } => Boolean(e));

  return (
    <div className="space-y-6">
      <RecordName name={order.number ?? "Draft"} />
      <PageHeader
        title={order.number ?? "Draft"}
        badge={<StatusChip status={order.status} />}
        caption={`${order.outputItemName} · ${qty(order.quantity)} ${order.outputUnitName}`}
        action={<OrderButtons order={order} shortage={shortage} />}
      />
      <CancelledNote order={order} />
      {shortages.length > 0 && (
        <Alert role="alert">
          <AlertTitle>Not enough stock to complete</AlertTitle>
          <AlertDescription>
            Nothing is taken until every part is in stock. Add stock or change the quantity.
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
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Parts</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className={PIN_ITEM}>Item</TableHead>
                  <TableHead className="text-right">{draft ? "Needed" : order.completedAt ? "Used" : "Planned"}</TableHead>
                  {draft && <TableHead className="text-right">On hand</TableHead>}
                  {draft && <TableHead className="text-right">Short by</TableHead>}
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
                        <Link href={order.status === "COMPLETED" ? `/stock/${l.itemId}` : `/items/${l.itemId}`} className={LINK}>
                          {l.itemName}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right">
                        {qty(l.quantity)} {l.unitName}
                      </TableCell>
                      {draft && (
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
                      {draft && <TableCell className={`text-right ${short ? "text-destructive" : ""}`}>{short ? `${qty(s.shortBy)} ${s.unit}` : "—"}</TableCell>}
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
                <p className="text-xs text-muted-foreground">Item cost prices are not changed by this order.</p>
              </>
            )}
          </CardContent>
        </Card>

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

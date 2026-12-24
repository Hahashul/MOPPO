import Link from "next/link";
import { History } from "lucide-react";
import type { Ledger } from "@/backend/modules/stock/schema";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { DetailList } from "@/frontend/components/moppo/detail-list";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { RecordTable, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { StockMarker } from "@/frontend/features/items/StockMarker";
import { AdjustStockButton } from "./AdjustStock";
import { formatDay, formatDayTime, formatSigned, formatTime } from "./format";
import { ReverseLine } from "./ReverseLine";

type Line = Ledger["lines"][number];

const ENTRY_LABELS: Record<Line["entry"], string> = {
  OPENING: "Opening",
  ADDED: "Added",
  REMOVED: "Removed",
  REVERSAL: "Reversal",
};

/** What the line was. One from a purchase bill (or its cancellation) opens the bill. */
function entry(l: Line, manager: boolean) {
  return (
    <>
      {l.purchaseNumber && !manager ? (
        <>
          {l.refType === "PURCHASE_CANCEL" ? "Purchase cancelled" : "Purchase"} <span className="block text-xs">{l.purchaseNumber}</span>
        </>
      ) : l.purchaseNumber || l.productionNumber ? (
        <Link
          href={l.productionNumber ? `/production/orders/${l.refId}` : `/purchases/${l.refId}`}
          className="inline-block rounded-sm text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {l.productionNumber
            ? l.refType === "PRODUCTION_CANCEL" ? "Production cancelled" : "Production"
            : l.refType === "PURCHASE_CANCEL" ? "Purchase cancelled" : "Purchase"}{" "}
          <span className="block text-xs">{l.productionNumber ?? l.purchaseNumber}</span>
        </Link>
      ) : (
        ENTRY_LABELS[l.entry]
      )}
      {l.reversedBy && <span className="block text-xs text-muted-foreground">Reversed</span>}
    </>
  );
}

export function StockLedger({ ledger }: { ledger: Ledger }) {
  const { item, onHand, lines, newerCursor, olderCursor, can } = ledger;
  const unit = item.unit;
  // The service would refuse changes to an archived item or one whose type doesn't track stock.
  const changeable = item.tracksStock && item.isActive;
  const pageHref = (cursor: string, dir: "newer" | "older") =>
    `/stock/${item.id}?${new URLSearchParams(dir === "newer" ? { cursor, dir } : { cursor })}`;

  const columns: RecordColumn<Line>[] = [
    {
      key: "date",
      header: "Date",
      primary: true,
      cell: (l) => (
        <>
          <span className="block">{formatDay(l.createdAt)}</span>
          <span className="block text-xs font-normal text-muted-foreground">{formatTime(l.createdAt)}</span>
          {/* Phones hide the Entry column. */}
          <span className="block text-xs font-normal text-muted-foreground sm:hidden">{entry(l, can.reverse)}</span>
        </>
      ),
    },
    {
      key: "entry",
      header: "Entry",
      hideOnMobile: true,
      cell: (l) => entry(l, can.reverse),
    },
    { key: "quantity", header: "Quantity", align: "right", cell: (l) => `${formatSigned(l.quantity)} ${unit}` },
    { key: "balance", header: "Balance", align: "right", cell: (l) => `${l.balance} ${unit}` },
    {
      key: "note",
      header: "Note",
      hideOnMobile: true,
      cell: (l) =>
        // Notes wrap (two lines at most) so the table fits beside the Summary card.
        l.note && (
          <span className="line-clamp-2 min-w-20 whitespace-normal" title={l.note}>
            {l.note}
          </span>
        ),
    },
    {
      key: "by",
      header: "By",
      hideOnMobile: true,
      cell: (l) =>
        l.by.name && (
          <span className="whitespace-normal">
            {l.by.name}
            {l.source === "AGENT" && <span className="block text-xs text-muted-foreground">via Moppo</span>}
          </span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <RecordName name={item.name} />
      <PageHeader
        title={item.name}
        caption={`${item.sku} · ${unit}`}
        action={
          changeable ? (
            <>
              <AdjustStockButton item={{ id: item.id, name: item.name, sku: item.sku, unit, onHand }} />
              {can.opening && !ledger.hasOpening && (
                <Button variant="outline" nativeButton={false} render={<Link href={`/stock/opening?${new URLSearchParams({ q: item.sku })}`} />}>
                  Opening stock
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      {!item.isActive && (
        <Alert>
          <AlertDescription>This item is archived.</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Tighter cells on phones, so Date, Quantity, Balance and the menu fit 375px without a sideways scroll. */}
        <div className="min-w-0 space-y-4 max-sm:[&_td]:px-2 max-sm:[&_th]:px-2">
          <RecordTable
            columns={columns}
            rows={lines}
            getKey={(l) => l.id}
            menu={
              changeable && can.reverse
                ? (l) =>
                    l.reversible ? (
                      <ReverseLine movementId={l.id} itemName={item.name} label={`Actions for the line of ${formatDayTime(l.createdAt)}`} />
                    ) : null
                : undefined
            }
            empty={
              <EmptyState icon={History} title="No movements yet." description={can.opening ? "Set opening stock or adjust stock to start." : "Adjust stock to start."} />
            }
          />
          {(newerCursor || olderCursor) && (
            <nav aria-label="Pages" className="flex justify-end gap-2 text-sm">
              {newerCursor && (
                <Button variant="ghost" nativeButton={false} render={<Link href={pageHref(newerCursor, "newer")} />}>
                  Newer
                </Button>
              )}
              {olderCursor && (
                <Button variant="ghost" nativeButton={false} render={<Link href={pageHref(olderCursor, "older")} />}>
                  Older
                </Button>
              )}
            </nav>
          )}
        </div>

        <Card className="self-start">
          <CardHeader>
            <CardTitle>Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <DetailList
              items={[
                { label: "On hand", value: `${onHand} ${unit}` },
                { label: "Reorder level", value: `${item.reorderLevel} ${unit}` },
                { label: "Status", value: item.tracksStock ? <StockMarker item={{ onHand, reorderLevel: item.reorderLevel }} /> : null },
              ]}
            />
            <Link href={`/items/${item.id}`} className="inline-block text-sm text-primary underline-offset-4 hover:underline">
              View item →
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

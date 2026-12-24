import Link from "next/link";
import type { SupplierSummary } from "@/backend/modules/purchases/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { DetailList, type Detail } from "@/frontend/components/moppo/detail-list";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";

// The ::after is a 44px tap area on phones; it takes no room in the layout.
const LINK = "relative rounded-sm text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring max-sm:after:absolute max-sm:after:-inset-x-5 max-sm:after:-inset-y-3.5";

type Props = {
  contactId: string;
  /** null for a customer who never had a bill. `any` counts cancelled bills too. */
  bills: (SupplierSummary & { any: boolean }) | null;
  canAddBill: boolean;
  /** null when not set or not a customer. */
  creditLimit: string | null;
  className?: string;
};

/** What the business has with this contact. Nothing to say means no card; no zeros. */
export function ContactSummary({ contactId, bills, canAddBill, creditLimit, className }: Props) {
  const noFigures = bills !== null && !bills.billsReceived && !bills.draftCount;
  const rows: Detail[] = [];
  if (bills?.billsReceived) {
    const received = `/purchases?${new URLSearchParams({ supplier: contactId, status: "RECEIVED" })}`;
    rows.push(
      { label: "Bills received", value: <TextLink href={received}>{bills.billsReceived}</TextLink> },
      { label: "Value received", value: <TextLink href={received} className="tabular-nums">{formatMoney(bills.valueReceived)}</TextLink> },
      { label: "Last bill", value: bills.lastBillDate && formatDay(bills.lastBillDate) }
    );
  }
  if (bills?.draftCount) {
    const drafts = new URLSearchParams({ supplier: contactId, status: "DRAFT" });
    rows.push({
      label: "Drafts",
      value: (
        <Link href={`/purchases?${drafts}`} className={LINK}>
          {bills.draftCount}
        </Link>
      ),
    });
  }
  if (creditLimit) rows.push({ label: "Credit limit", value: creditLimit });
  if (!noFigures && rows.length === 0) return null;

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Summary</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {noFigures && (
          <div className="space-y-2">
            <p className="text-muted-foreground">{bills.any ? "No received bills." : "No bills yet."}</p>
            {canAddBill && (
              <Link href="/purchases/new" className={`inline-block ${LINK}`}>
                New bill
              </Link>
            )}
          </div>
        )}
        {rows.length > 0 && <DetailList items={rows.map((r) => ({ ...r, wide: true }))} />}
      </CardContent>
    </Card>
  );
}

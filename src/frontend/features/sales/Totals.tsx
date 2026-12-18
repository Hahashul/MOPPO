import Link from "next/link";
import type { SupplyKind, Totals } from "@/backend/modules/sales/schema";
import { formatMoney } from "@/frontend/features/items/format";

type Props = {
  /** null: nothing to work out yet. */
  totals: Totals | null;
  supplyType: SupplyKind;
  /** Taxes are a guess until the buyer's state is known. */
  provisional?: boolean;
};

/** The totals rows of an invoice, on the form and the view page. Every figure comes from the service. */
export function TotalsRows({ totals, supplyType, provisional }: Props) {
  const money = (value?: string) => (value === undefined ? "—" : formatMoney(value));
  const taxes: [string, string | undefined][] =
    supplyType === "NONE" ? [] : supplyType === "INTER" ? [["IGST", totals?.igst]] : [["CGST", totals?.cgst], ["SGST", totals?.sgst]];
  const row = (label: string, value: string) => (
    <div key={label} className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{value}</dd>
    </div>
  );

  return (
    <dl className="space-y-2 text-sm tabular-nums">
      {row("Subtotal", money(totals?.subtotal))}
      {taxes.map(([label, value]) => row(label, money(value)))}
      <div className="flex justify-between gap-4 text-base font-semibold">
        <dt>Total</dt>
        <dd>{money(totals?.total)}</dd>
      </div>
      {supplyType === "NONE" && <p className="border-t pt-2 text-xs text-muted-foreground">Bill of supply, no GST charged.</p>}
      {provisional && <p className="border-t pt-2 text-xs text-muted-foreground">Choose the buyer&apos;s state to see the right tax split.</p>}
    </dl>
  );
}

/** Why an invoice can't be issued yet; owners and admins get the link. */
export function ProfileMissing({ canEdit }: { canEdit: boolean }) {
  return canEdit ? (
    <>
      Complete your company details in{" "}
      <Link href="/settings/company" className="underline underline-offset-4">
        Settings › Company
      </Link>{" "}
      before issuing invoices.
    </>
  ) : (
    <>Company details are missing. Ask an owner or admin to complete them in Settings › Company.</>
  );
}

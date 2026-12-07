import Link from "next/link";
import type { PurchaseView } from "@/backend/modules/purchases/schema";
import { formatMoney } from "@/frontend/features/items/format";

type Props = {
  /** null: nothing to work out yet. */
  totals: PurchaseView["totals"] | null;
  supplyType: PurchaseView["supplyType"];
  registration: PurchaseView["registration"];
  claimsInputTax: boolean;
};

const NO_CLAIM_HINT = {
  COMPOSITION: "Composition business: GST can't be claimed back.",
  UNREGISTERED: "Not GST-registered: GST can't be claimed back.",
};

/** The totals rows of a bill, on the form and the view page. Every figure comes from the service. */
export function TotalsRows({ totals, supplyType, registration, claimsInputTax }: Props) {
  const money = (value?: string) => (value === undefined ? "—" : formatMoney(value));
  const rows: [string, string][] = [
    ["Subtotal", money(totals?.subtotal)],
    ...(supplyType === "INTER"
      ? [["IGST", money(totals?.igst)] as [string, string]]
      : [["CGST", money(totals?.cgst)] as [string, string], ["SGST", money(totals?.sgst)] as [string, string]]),
  ];
  const roundOff = totals && Number(totals.roundOff) !== 0 ? totals.roundOff : null;
  if (roundOff) rows.push(["Round-off", roundOff.startsWith("-") ? `−${formatMoney(roundOff.slice(1))}` : `+${formatMoney(roundOff)}`]);

  return (
    <dl className="space-y-2 text-sm tabular-nums">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4">
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-4 text-base font-semibold">
        <dt>Total</dt>
        <dd>{money(totals?.total)}</dd>
      </div>
      {totals && registration && (
        <div className="border-t pt-2">
          <p>{claimsInputTax ? `Input tax credit ${money(totals.gstTotal)}` : `GST paid ${money(totals.gstTotal)}, added to cost`}</p>
          {registration !== "REGULAR" && <p className="mt-1 text-xs text-muted-foreground">{NO_CLAIM_HINT[registration]}</p>}
        </div>
      )}
    </dl>
  );
}

/** Why a bill can't be received yet; owners and admins get the link. */
export function GstMissing({ canEdit }: { canEdit: boolean }) {
  return canEdit ? (
    <>
      Complete your GST details in{" "}
      <Link href="/settings/company" className="underline underline-offset-4">
        Settings › Company
      </Link>{" "}
      before receiving bills.
    </>
  ) : (
    <>GST details are missing. Ask an owner or admin to complete them in Settings › Company.</>
  );
}

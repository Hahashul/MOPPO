import Link from "next/link";
import type { PurchaseView } from "@/backend/modules/purchases/schema";
import { Input } from "@/frontend/components/ui/input";
import { formatMoney } from "@/frontend/features/items/format";

type Props = {
  /** null: nothing to work out yet. */
  totals: (Pick<PurchaseView["totals"], "subtotal" | "cgst" | "sgst" | "igst" | "roundOff" | "total"> & Partial<PurchaseView["totals"]>) | null;
  supplyType: PurchaseView["supplyType"];
  registration: PurchaseView["registration"];
  claimsInputTax: boolean;
  /** The draft form: the GST rows become boxes for the figures printed on the bill. */
  gstBoxes?: {
    values: Record<GstField, string>;
    errors: Record<string, string>;
    onChange: (field: GstField, value: string) => void;
  };
};

type GstField = "billCgst" | "billSgst" | "billIgst";

const NO_CLAIM_HINT = {
  COMPOSITION: "Composition business: GST can't be claimed back.",
  UNREGISTERED: "Not GST-registered: GST can't be claimed back.",
};

/** The totals rows of a bill, on the form and the view page. Every figure comes from the service. */
export function TotalsRows({ totals, supplyType, registration, claimsInputTax, gstBoxes }: Props) {
  const money = (value?: string) => (value === undefined ? "—" : formatMoney(value));
  const taxes: [string, GstField, string | undefined][] =
    supplyType === "INTER"
      ? [["IGST", "billIgst", totals?.igst]]
      : [["CGST", "billCgst", totals?.cgst], ["SGST", "billSgst", totals?.sgst]];
  const roundOff = totals && Number(totals.roundOff) !== 0 ? totals.roundOff : null;
  const row = (label: string, value: string) => (
    <div key={label} className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{value}</dd>
    </div>
  );

  return (
    <dl className="space-y-2 text-sm tabular-nums">
      {row("Subtotal", money(totals?.subtotal))}
      {taxes.map(([label, field, worked]) => {
        if (!gstBoxes) return row(label, money(worked));
        const error = gstBoxes.errors[field];
        return (
          <div key={field} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">
              <label htmlFor={field}>{label}</label>
            </dt>
            <dd>
              {/* Empty means "as worked out": the figure shows as the placeholder and "" is sent. */}
              <Input
                id={field}
                value={gstBoxes.values[field]}
                onChange={(e) => gstBoxes.onChange(field, e.target.value)}
                placeholder={money(worked)}
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={Boolean(error) || undefined}
                aria-describedby={error ? `${field}-error` : "gst-hint"}
                className="h-11 w-32 text-right tabular-nums placeholder:text-foreground sm:h-9"
              />
            </dd>
            {error && (
              <dd id={`${field}-error`} className="w-full text-xs text-destructive">
                {error}
              </dd>
            )}
          </div>
        );
      })}
      {gstBoxes && (
        <p id="gst-hint" className="text-xs text-muted-foreground">
          If the bill&apos;s GST differs by up to ₹1, type the bill&apos;s figure.
        </p>
      )}
      {roundOff && row("Round-off", roundOff.startsWith("-") ? `−${formatMoney(roundOff.slice(1))}` : `+${formatMoney(roundOff)}`)}
      <div className="flex justify-between gap-4 text-base font-semibold">
        <dt>Total</dt>
        <dd>{money(totals?.total)}</dd>
      </div>
      {totals && registration && (
        <div className="border-t pt-2">
          <p>{claimsInputTax ? `Input tax credit ${money(totals.inputTaxCredit)}` : `GST paid ${money(totals.gstTotal)}, added to cost`}</p>
          {claimsInputTax && Number(totals.gstAddedToCost) > 0 && <p>GST added to cost {money(totals.gstAddedToCost)}</p>}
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

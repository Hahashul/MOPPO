import Link from "next/link";
import type { SaleView } from "@/backend/modules/sales/schema";
import { Button } from "@/frontend/components/ui/button";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";
import { PrintButton } from "./PrintButton";

const TH = "border-b border-neutral-300 px-2 py-1.5 text-left text-xs font-semibold";
const TD = "border-b border-neutral-200 px-2 py-1.5 align-top";

/** The print-ready invoice: always a white page with dark text, whatever the theme. */
export function PrintInvoice({ sale }: { sale: SaleView }) {
  const s = sale.seller;
  const b = sale.buyer;
  const taxCols = sale.supplyType === "NONE" ? [] : sale.supplyType === "INTER" ? (["igst"] as const) : (["cgst", "sgst"] as const);
  const address = [s.addressLine, [s.city, s.pincode].filter(Boolean).join(" "), s.stateName].filter(Boolean).join(", ");
  const title = sale.billOfSupply ? "Bill of supply" : "Tax invoice";
  const cancelled = sale.status === "CANCELLED";

  return (
    <div className="space-y-4">
      <RecordName name={sale.number ?? "Draft"} />
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button variant="outline" nativeButton={false} render={<Link href={`/sales/${sale.id}`} />}>
          Back to invoice
        </Button>
        <PrintButton />
      </div>

      <article aria-label={`${title} ${sale.number ?? ""}`} className="relative overflow-hidden rounded-lg border border-neutral-300 bg-white p-6 text-sm text-neutral-900 print:rounded-none print:border-0 print:p-0">
        {cancelled && (
          <p aria-hidden="true" className="pointer-events-none absolute top-1/3 left-1/2 -translate-x-1/2 -rotate-12 text-6xl font-bold tracking-widest text-red-600/25">
            CANCELLED
          </p>
        )}
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-neutral-300 pb-4">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold">{s.name}</h1>
            {s.gstin && <p>GSTIN {s.gstin}</p>}
            {address && <p>{address}</p>}
            {[s.phone, s.email].some(Boolean) && <p>{[s.phone, s.email].filter(Boolean).join(" · ")}</p>}
          </div>
          <div className="text-right">
            <p className="text-base font-semibold">{title}</p>
            {cancelled && <p className="font-semibold text-red-700">CANCELLED</p>}
            <p>No. {sale.number ?? "Draft"}</p>
            <p>Date {formatDay(sale.invoiceDate)}</p>
            {sale.amended && <p>Amended on {formatDay(sale.amended.at)}</p>}
          </div>
        </header>

        <section className="grid gap-1 py-4">
          <h2 className="text-xs font-semibold text-neutral-600">Bill to</h2>
          <p className="font-medium">{b.name}</p>
          {b.gstin && <p>GSTIN {b.gstin}</p>}
          {b.stateName && <p>State {b.stateName}</p>}
        </section>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] border-collapse tabular-nums">
            <thead>
              <tr>
                <th className={TH}>#</th>
                <th className={TH}>Item</th>
                <th className={TH}>HSN</th>
                <th className={`${TH} text-right`}>Qty</th>
                <th className={`${TH} text-right`}>Rate</th>
                <th className={`${TH} text-right`}>Taxable</th>
                {taxCols.length > 0 && <th className={`${TH} text-right`}>GST %</th>}
                {taxCols.map((c) => (
                  <th key={c} className={`${TH} text-right`}>
                    {c.toUpperCase()}
                  </th>
                ))}
                <th className={`${TH} text-right`}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {sale.lines.map((l) => (
                <tr key={l.lineNo}>
                  <td className={TD}>{l.lineNo}</td>
                  <td className={TD}>{l.itemName}</td>
                  <td className={TD}>{l.hsn ?? ""}</td>
                  <td className={`${TD} text-right`}>
                    {l.quantity} {l.unitName}
                  </td>
                  <td className={`${TD} text-right`}>{formatMoney(l.unitPrice)}</td>
                  <td className={`${TD} text-right`}>{formatMoney(l.taxableAmount)}</td>
                  {taxCols.length > 0 && <td className={`${TD} text-right`}>{l.taxRate}</td>}
                  {taxCols.map((c) => (
                    <td key={c} className={`${TD} text-right`}>
                      {formatMoney(l[c])}
                    </td>
                  ))}
                  <td className={`${TD} text-right`}>{formatMoney(l.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <dl className="mt-4 ml-auto w-full max-w-xs space-y-1 tabular-nums">
          <div className="flex justify-between gap-4">
            <dt>Subtotal</dt>
            <dd>{formatMoney(sale.totals.subtotal)}</dd>
          </div>
          {taxCols.map((c) => (
            <div key={c} className="flex justify-between gap-4">
              <dt>{c.toUpperCase()}</dt>
              <dd>{formatMoney(sale.totals[c])}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-4 border-t border-neutral-300 pt-1 text-base font-semibold">
            <dt>Total</dt>
            <dd>{formatMoney(sale.totals.total)}</dd>
          </div>
        </dl>

        {sale.billOfSupplyStatement && <p className="mt-4">{sale.billOfSupplyStatement}</p>}
        {sale.note && <p className="mt-4 whitespace-pre-line">Note: {sale.note}</p>}
        {cancelled && sale.cancelReason && <p className="mt-4">Cancelled: {sale.cancelReason}</p>}
        {s.footer && <footer className="mt-6 border-t border-neutral-300 pt-3 whitespace-pre-line text-neutral-700">{s.footer}</footer>}
      </article>
    </div>
  );
}

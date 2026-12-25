import Link from "next/link";
import type { NoteView, SupplierReturnView } from "@/backend/modules/notes/schema";
import { Button } from "@/frontend/components/ui/button";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { formatMoney } from "@/frontend/features/items/format";
import { PrintButton } from "@/frontend/features/sales/PrintButton";
import { formatDay } from "@/frontend/features/stock/format";

const TH = "border-b border-neutral-300 px-2 py-1.5 text-left text-xs font-semibold";
const TD = "border-b border-neutral-200 px-2 py-1.5 align-top";

type Props = {
  note: NoteView | SupplierReturnView;
  title: string;
  back: { href: string; label: string };
  /** What it corrects: "Against invoice … dated …". */
  against: string;
  /** A request to the other side, under the reason. */
  ask?: string;
};

/** The print-ready note or supplier return, laid out like the invoice: always a white page with dark text. */
export function PrintNote({ note, title, back, against, ask }: Props) {
  const s = note.seller;
  const b = note.party;
  const taxCols = note.supplyType === "NONE" ? [] : note.supplyType === "INTER" ? (["igst"] as const) : (["cgst", "sgst"] as const);
  const address = [s.addressLine, [s.city, s.pincode].filter(Boolean).join(" "), s.stateName].filter(Boolean).join(", ");
  const buyerAddress = [b.address?.addressLine, [b.address?.city, b.address?.pincode].filter(Boolean).join(" "), b.address?.state].filter(Boolean).join(", ");
  const roundOff = "roundOff" in note.totals ? Number(note.totals.roundOff) : 0;
  const cancelled = note.status === "CANCELLED";

  return (
    <div className="space-y-4">
      <RecordName name={note.number} />
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button variant="outline" nativeButton={false} render={<Link href={back.href} />}>
          {back.label}
        </Button>
        <PrintButton />
      </div>

      <article aria-label={`${title} ${note.number}`} className="relative overflow-hidden rounded-lg border border-neutral-300 bg-white p-6 text-sm text-neutral-900 print:rounded-none print:border-0 print:p-0">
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
            <p>No. {note.number}</p>
            <p>Date {formatDay(note.date)}</p>
            <p>{against}</p>
          </div>
        </header>

        <section className="grid gap-1 py-4">
          <h2 className="text-xs font-semibold text-neutral-600">To</h2>
          <p className="font-medium">{b.name}</p>
          {buyerAddress && <p>{buyerAddress}</p>}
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
              {note.lines.map((l) => (
                <tr key={l.lineNo}>
                  <td className={TD}>{l.lineNo}</td>
                  <td className={TD}>{l.itemName}</td>
                  <td className={TD}>{l.hsn ?? ""}</td>
                  <td className={`${TD} text-right`}>{l.condition === "NO_GOODS" ? "—" : `${l.quantity} ${l.unitName}`}</td>
                  <td className={`${TD} text-right`}>{formatMoney(l.taxableAmount)}</td>
                  {taxCols.length > 0 && <td className={`${TD} text-right`}>{l.taxRate}</td>}
                  {taxCols.map((c) => (
                    <td key={c} className={`${TD} text-right`}>
                      {formatMoney(l[c])}
                    </td>
                  ))}
                  <td className={`${TD} text-right`}>{formatMoney(l.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <dl className="mt-4 ml-auto w-full max-w-xs space-y-1 tabular-nums">
          <div className="flex justify-between gap-4">
            <dt>Subtotal</dt>
            <dd>{formatMoney(note.totals.subtotal)}</dd>
          </div>
          {taxCols.map((c) => (
            <div key={c} className="flex justify-between gap-4">
              <dt>{c.toUpperCase()}</dt>
              <dd>{formatMoney(note.totals[c])}</dd>
            </div>
          ))}
          {roundOff !== 0 && (
            <div className="flex justify-between gap-4">
              <dt>Round-off</dt>
              <dd>{formatMoney(String(roundOff.toFixed(2)))}</dd>
            </div>
          )}
          <div className="flex justify-between gap-4 border-t border-neutral-300 pt-1 text-base font-semibold">
            <dt>Total</dt>
            <dd>{formatMoney(note.totals.total)}</dd>
          </div>
        </dl>

        <p className="mt-4 whitespace-pre-line">Reason: {note.reason}</p>
        {ask && <p className="mt-2">{ask}</p>}
        <div className="mt-12 ml-auto w-56 border-t border-neutral-400 pt-1 text-center">For {s.name}</div>
        {s.footer && <footer className="mt-6 border-t border-neutral-300 pt-3 whitespace-pre-line text-neutral-700">{s.footer}</footer>}
      </article>
    </div>
  );
}

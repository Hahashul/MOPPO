import Link from "next/link";
import { ArrowRight } from "lucide-react";

const STEPS = [
  ["/items/new", "Add your items", "What you sell, with price and GST rate"],
  ["/contacts/new", "Add a customer", "Name, address, and GSTIN if they have one"],
  ["/sales/new", "Make your first invoice", "Save a draft, then issue it when it is right"],
];

/** In place of the main card while there is no invoice. */
export function StartHere({ staff }: { staff: boolean }) {
  return (
    <section className="grid h-full grid-cols-2 gap-6 rounded-lg border bg-card p-5 text-sm">
      <div>
        <h2 className="mb-2 text-[13px] leading-[18px] font-medium">Start here</h2>
        <ul>
          {STEPS.map(([href, title, text], i) => (
            <li key={href} className="animate-in fade-in fill-mode-backwards motion-reduce:animate-none" style={{ animationDelay: `${i * 40}ms` }}>
              <Link href={href} className="group flex items-center justify-between gap-3 rounded-md px-1 py-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                <span>
                  <span className="block font-medium">{title}</span>
                  <span className="text-xs text-muted-foreground">{text}</span>
                </span>
                <ArrowRight aria-hidden="true" className="size-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col justify-end gap-3">
        <div aria-hidden="true" className="space-y-3">
          {staff
            ? [0, 1, 2].map((i) => <div key={i} className="h-8 rounded-md border border-dashed" />)
            : <div className="flex h-40 items-end gap-3 border-b">{[40, 65, 50, 80, 60, 90].map((h) => <div key={h} className="flex-1 rounded-t-sm border border-b-0 border-dashed" style={{ height: `${h}%` }} />)}</div>}
        </div>
        <p className="text-muted-foreground">{staff ? "Your invoices will show here." : "Your sales and collections will show here."}</p>
      </div>
    </section>
  );
}

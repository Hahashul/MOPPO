import type { ComponentType } from "react";
import Link from "next/link";
import { BarChart3Icon, FactoryIcon, FileInputIcon, FileOutputIcon, FileSpreadsheetIcon, ReceiptTextIcon, TrendingUpIcon, WarehouseIcon, WalletIcon } from "lucide-react";
import type { ReportId } from "@/backend/modules/reports/schema";
import { PageHeader } from "@/frontend/components/moppo/page-header";

type Card = { href: string; title: string; text: string; icon: ComponentType<{ className?: string }>; any: ReportId[] };

const SECTIONS: { title: string; cards: Card[] }[] = [
  {
    title: "Sales",
    cards: [
      { href: "/reports/sales-register", title: "Sales register", text: "Invoices issued, with tax.", icon: FileOutputIcon, any: ["sales-register"] },
      { href: "/reports/receivables", title: "Receivables", text: "What customers owe, by age. Open a contact for its statement.", icon: WalletIcon, any: ["receivables"] },
      // Owner and admin only, like the GST summary.
      { href: "/reports/profit", title: "Gross profit", text: "By month, item and customer.", icon: TrendingUpIcon, any: ["gst-summary"] },
    ],
  },
  {
    title: "Purchases",
    cards: [
      { href: "/reports/purchase-register", title: "Purchase register", text: "Bills received, with tax.", icon: FileInputIcon, any: ["purchase-register"] },
      { href: "/reports/payables", title: "Payables", text: "What you owe suppliers, by age. Open a contact for its statement.", icon: ReceiptTextIcon, any: ["payables"] },
    ],
  },
  { title: "GST", cards: [{ href: "/reports/gst-summary", title: "GST summary", text: "Tax by month, for your accountant.", icon: BarChart3Icon, any: ["gst-summary"] }, { href: "/reports/accountant", title: "For your accountant", text: "One month of GST details, ready to download.", icon: FileSpreadsheetIcon, any: ["gst-summary"] }] },
  {
    title: "Stock",
    cards: [{ href: "/reports/stock", title: "Stock value and movement", text: "Valuation, movement and items below reorder level.", icon: WarehouseIcon, any: ["stock-valuation", "stock-movement", "low-stock"] }],
  },
  { title: "Production", cards: [{ href: "/reports/production", title: "Production output", text: "What was made, by recipe.", icon: FactoryIcon, any: ["production"] }] },
];

/** The report menu: only what this role may open, in sections. */
export function Hub({ available }: { available: ReportId[] }) {
  const can = (id: ReportId) => available.includes(id);
  return (
    <div className="space-y-6">
      <PageHeader title="Reports" caption="Figures from your sales, purchases, payments and stock. Every number opens the document it came from." />
      {SECTIONS.map((s) => {
        const cards = s.cards.filter((c) => c.any.some(can));
        if (cards.length === 0) return null;
        return (
          <section key={s.title} aria-labelledby={`hub-${s.title}`} className="space-y-3">
            <h2 id={`hub-${s.title}`} className="text-[15px] font-medium">
              {s.title}
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {cards.map((c) => (
                <Link
                  key={c.href}
                  href={c.href}
                  className="flex min-h-11 items-start gap-3 rounded-lg border bg-card p-4 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <c.icon className="size-[18px]" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-medium">{c.title}</span>
                    <span className="line-clamp-2 text-sm text-muted-foreground">{c.href === "/reports/stock" && !can("stock-valuation") ? "Movement and items below reorder level." : c.text}</span>
                  </span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

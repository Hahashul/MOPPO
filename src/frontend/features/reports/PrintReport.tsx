import Link from "next/link";
import { getCompanyProfileAction } from "@/backend/modules/company/actions";
import { fyStart, longDay, MAX_EXPORT_ROWS, type ReportId } from "@/backend/modules/reports/schema";
import { Button } from "@/frontend/components/ui/button";
import { indiaToday } from "@/frontend/features/stock/format";
import { DEFS, type Ctx } from "./defs";
import { dateText } from "./format";
import { filterQuery, toInput, type Query } from "./params";
import { loadContact } from "./ReportPage";
import { PrintNow } from "./PrintNow";

// Printing reads every page (50 rows each), so it stops far below the CSV limit.
const MAX_PRINT_ROWS = 2_000;

const TABS: Partial<Record<ReportId, string>> = { "stock-valuation": "valuation", "stock-movement": "movement", "low-stock": "low" };
const DATED: ReportId[] = ["sales-register", "purchase-register", "gst-summary", "statement", "stock-movement", "production"];

/** The screen a print view came from. */
export function backHref(report: ReportId, sp: Query) {
  const q = filterQuery(sp);
  if (report === "statement") return `/reports/statement/${sp.contact}${q ? `?${q.replace(/(^|&)contact=[^&]*/, "").replace(/^&/, "")}` : ""}`.replace(/\?$/, "");
  if (TABS[report]) return `/reports/stock?${new URLSearchParams({ tab: TABS[report] as string, ...Object.fromEntries(new URLSearchParams(q)) })}`;
  return `/reports/${report}${q ? `?${q}` : ""}`;
}

/** "Sales register, 1 Apr 2026 to 31 Dec 2026": the page title, so the PDF's file name has no customer name. */
export function printTitle(report: ReportId, sp: Query) {
  const today = indiaToday();
  const title = DEFS[report].title;
  if (DATED.includes(report)) return `${title}, ${longDay(sp.from ?? fyStart(today))} to ${longDay(sp.to ?? today)}`;
  return `${title}, ${longDay(today)}`;
}

export async function PrintReport({ report, sp, companyId }: { report: ReportId; sp: Query; companyId: string }) {
  const today = indiaToday();
  const def = DEFS[report];
  const contact = await loadContact(companyId, sp.contact);
  const ctx: Ctx = { today, fy: fyStart(today), contact: report === "statement" ? contact : null };
  const input = toInput(report, sp);

  // Look at the first page before reading every page: a huge report is refused here, as in the CSV.
  const first = await def.run(input, false, ctx);
  const tooMany = first.ok && first.data.total > MAX_PRINT_ROWS;
  const res = first.ok && !tooMany ? await def.run(input, true, ctx) : first;
  const company = await getCompanyProfileAction();
  const c = company.ok ? company.data : null;
  const address = c ? [c.addressLine, [c.city, c.pincode].filter(Boolean).join(" "), c.stateName].filter(Boolean).join(", ") : "";

  const filters = [
    report !== "statement" && contact ? `Contact: ${contact.name}` : null,
    sp.cancelled === "0" ? "Cancelled hidden" : null,
    sp.q ? `Search: ${sp.q}` : null,
    sp.status && sp.status !== "active" ? `Status: ${sp.status}` : null,
    sp.zero === "1" ? "Zero stock included" : null,
  ].filter(Boolean);
  const range = DATED.includes(report) ? `${dateText(sp.from ?? ctx.fy)} to ${dateText(sp.to ?? today)}` : `As of ${dateText(today)}`;

  return (
    <div className="mx-auto max-w-[1200px] p-4 print:max-w-none print:p-0">
      <style>{`@page { size: A4 ${def.landscape ? "landscape" : "portrait"}; margin: 12mm; } thead { display: table-header-group; }`}</style>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button variant="ghost" nativeButton={false} render={<Link href={backHref(report, sp)} />}>
          Back to report
        </Button>
        {res.ok && !tooMany && <PrintNow />}
      </div>
      <article aria-label={printTitle(report, sp)} className="overflow-x-auto bg-white text-sm text-neutral-900 [&_*]:!text-neutral-900 [&_*]:!border-neutral-300 [&_a]:no-underline">
        <header className="mb-3 flex flex-wrap items-start justify-between gap-4 border-b border-neutral-300 pb-3">
          <div>
            <h1 className="text-base font-semibold">{c?.name ?? ""}</h1>
            {c?.gstin && <p className="text-xs">GSTIN {c.gstin}</p>}
            {address && <p className="text-xs">{address}</p>}
            {report === "statement" && contact && (
              <p className="mt-2 text-xs font-medium">
                {contact.name}
                {contact.code ? ` · ${contact.code}` : ""}
              </p>
            )}
          </div>
          <div className="text-right text-xs">
            <p className="text-base font-semibold">{def.title}</p>
            <p>{range}</p>
            <p>Printed {dateText(today)}</p>
          </div>
        </header>
        {!res.ok ? (
          <p className="py-8 text-center">
            {res.error.code === "FORBIDDEN" ? "Not allowed for your role." : res.error.code === "TOO_MANY_ROWS" ? res.error.message : "Couldn't load this report."}
          </p>
        ) : tooMany ? (
          <p className="py-8 text-center">
            {res.data.total > MAX_EXPORT_ROWS
              ? `This report has ${res.data.total.toLocaleString("en-US")} rows. Choose a shorter range; the limit is ${MAX_EXPORT_ROWS.toLocaleString("en-US")}.`
              : "Too many rows to print, use Export CSV"}
          </p>
        ) : (
          <>
            <p className="text-xs">{res.data.basis}</p>
            {filters.length > 0 && <p className="mb-2 text-xs">{filters.join(" · ")}</p>}
            <div className="mt-2">{res.data.table("print", <p className="py-6 text-center">{def.empty.title}</p>)}</div>
            {res.data.note && <p className="mt-3 text-xs">{res.data.note}</p>}
          </>
        )}
      </article>
    </div>
  );
}

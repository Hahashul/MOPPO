import type { ReactNode } from "react";
import { TextLink } from "@/frontend/components/moppo/text-link";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SearchXIcon } from "lucide-react";
import { getSession } from "@/backend/auth/session";
import { getContact } from "@/backend/modules/contacts/service";
import { getItem } from "@/backend/modules/items/service";
import { dashboardRange } from "@/backend/modules/dashboard/range";
import { fyStart, type ReportError, type ReportId } from "@/backend/modules/reports/schema";
import { Button } from "@/frontend/components/ui/button";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { Slide } from "@/frontend/components/moppo/slide";
import { ReloadArea } from "@/frontend/components/moppo/reload-area";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { indiaToday } from "@/frontend/features/stock/format";
import { DEFS, type Ctx } from "./defs";
import { filterQuery, toInput, type Query } from "./params";
import { ReportActions } from "./ReportActions";
import { ReportFilters } from "./ReportFilters";
import { ReportDataSkeleton } from "./Skeletons";
import { ReportNotice, SummaryStrip } from "./view";

/** What the page needs of a contact: the name for the picker, the type and code for a statement. */
export async function loadContact(companyId: string, id: string | undefined): Promise<Ctx["contact"]> {
  if (!id) return null;
  const c = await getContact(companyId, id).catch(() => null);
  return c ? { id: c.id, name: c.name, code: c.code, type: c.type } : null;
}

export async function reportContext(contactId?: string) {
  const session = await getSession();
  if (!session) redirect("/login");
  const today = indiaToday();
  return { session, today, fy: fyStart(today), contact: await loadContact(session.companyId, contactId) };
}

/** A service error that belongs under a date field, in the words of the screen spec. */
export function fieldError(e: ReportError): { field: string; message: string } | null {
  if (e.code === "RANGE_TOO_LONG") return { field: "to", message: "Choose a range of up to 2 years." };
  if (e.code === "INVALID" && (e.field === "to" || e.field === "from")) {
    return { field: e.field, message: /before/.test(e.message) ? "Enter an end date on or after the start date." : e.message };
  }
  return null;
}

const PRESETS = [["today", "Today"], ["month", "This month"], ["last-month", "Last month"], ["year", "This year"]] as const;

type Props = {
  report: ReportId;
  /** The page's own path, e.g. /reports/sales-register. */
  path: string;
  sp: Query;
  /** A statement: the contact in the path. */
  contactId?: string;
  /** Stock: the tabs above the filters. */
  tabs?: ReactNode;
  title?: string;
  caption?: string;
};

/** One report screen: header, filters, totals, table, basis, pager, or the reason it can't show. */
export async function ReportPage({ report, path, sp, contactId, tabs, title, caption }: Props) {
  const { session, today, fy, contact: statementContact } = await reportContext(contactId);
  const picked = sp.contact && report !== "statement" ? await loadContact(session.companyId, sp.contact) : null;
  const ctx: Ctx = { today, fy, contact: statementContact };
  const def = DEFS[report];
  const input = toInput(report, { ...sp, contact: contactId ?? sp.contact }, Number(sp.page) || 1);
  const res = await def.run(input, false, ctx);

  const fields = def.fields(ctx);
  if (fields.contact) fields.contact.selected = picked && { id: picked.id, name: picked.name };
  const item = sp.item && fields.item ? await getItem(session.companyId, sp.item).catch(() => null) : null;
  if (fields.item) fields.item.selected = item && { id: item.id, name: item.name };
  const values: Query = { ...sp };
  delete values.page;
  // The same days as the dashboard's buttons; This year is the financial year.
  const presets = PRESETS.map(([key, name]) => {
    const { from, to } = dashboardRange({ range: key }, today).range;
    return { key, name, from, to };
  });
  const tabParam = sp.tab ? `?tab=${sp.tab}` : "";

  if (res.ok && res.data.total > 0 && res.data.page > res.data.pageCount) {
    const q = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]);
    q.set("page", String(res.data.pageCount));
    redirect(`${path}?${q.toString()}`);
  }

  const forbidden = !res.ok && res.error.code === "FORBIDDEN";
  const view = res.ok ? res.data : null;
  const dateError = !res.ok ? fieldError(res.error) : null;
  const heading = view?.heading;
  const filtered = Boolean(sp.contact || sp.q || sp.status || sp.zero || sp.cancelled === "0" || sp.kind);
  const count = view ? `${view.total.toLocaleString("en-IN")} ${view.total === 1 ? "row" : "rows"}` : "";
  const query = filterQuery({ ...sp, contact: contactId ?? sp.contact });

  const empty = filtered ? (
    <EmptyState
      icon={SearchXIcon}
      title="No matches for these filters."
      action={
        <Button variant="outline" nativeButton={false} render={<Link href={`${path}${tabParam}`} />}>
          Clear filters
        </Button>
      }
    />
  ) : (
    <EmptyState
      icon={def.empty.icon}
      title={def.empty.title}
      description={def.empty.description}
      action={
        def.empty.action && (
          <Button variant="outline" nativeButton={false} render={<Link href={def.empty.action.href} />}>
            {def.empty.action.label}
          </Button>
        )
      }
    />
  );

  const back =
    report === "statement"
      ? sp.side === "PAYABLE"
        ? { href: "/reports/payables", label: "Back to Payables" }
        : { href: "/reports/receivables", label: "Back to Receivables" }
      : { href: "/reports", label: "Back to Reports" };

  return (
    <div className="group/data space-y-6">
      <PageHeader
        title={heading ? <TextLink href={`/contacts/${contactId}`}>{heading.title}</TextLink> : (title ?? def.title)}
        caption={
          heading ? [heading.caption, statementContact?.code].filter(Boolean).join(" · ") : (caption ?? def.caption(ctx)) || undefined
        }
        action={
          forbidden ? undefined : (
            <>
              {view?.action}
              <ReportActions report={report} query={query} disabled={!view || view.total === 0} />
            </>
          )
        }
      />
      {!forbidden && tabs}
      {forbidden ? (
        <ReportNotice code="FORBIDDEN" backHref="/reports" backLabel="Back to Reports" />
      ) : (
        <div className="has-data-pending:[&_[data-dim]]:opacity-50 has-data-pending:[&_tbody]:opacity-50">
          <ReportFilters presets={presets} values={values} fields={fields} count={count} error={dateError} />
          <ReloadArea skeleton={<ReportDataSkeleton chart={Boolean(view?.chart)} />}>
            {view ? (
              <Slide from={sp.from ?? fields.range?.from ?? ""} to={sp.to ?? fields.range?.to ?? ""}>
                <div data-dim className="transition-opacity duration-120">
                  {view.chart && <div className="mb-4">{view.chart}</div>}
                  <SummaryStrip rows={view.total} items={view.strip} note={view.stripNote} />
                </div>
                {view.table("screen", empty)}
                {view.after}
                <p className="mt-3 text-xs text-muted-foreground">{view.basis}</p>
                {view.note && <p className="mt-2 text-sm text-muted-foreground">{view.note}</p>}
                <div className="mt-4">
                  <ListPager basePath={path} params={values as Record<string, string>} page={view.page} pageCount={view.pageCount} />
                </div>
              </Slide>
            ) : dateError ? (
              <p className="text-sm text-muted-foreground">Fix the dates to see this report.</p>
            ) : (
              res.ok || <ReportNotice code={res.error.code} backHref={back.href} backLabel={back.label} />
            )}
          </ReloadArea>
        </div>
      )}
    </div>
  );
}

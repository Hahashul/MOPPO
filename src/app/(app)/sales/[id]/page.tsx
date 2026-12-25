import { notFound, redirect } from "next/navigation";
import { listRecordActivity } from "@/backend/database/audit";
import { getSession } from "@/backend/auth/session";
import { canSeeCosts } from "@/backend/lib/authorize";
import { getCompanyProfileAction } from "@/backend/modules/company/actions";
import { getSaleAction, previewIssueAction } from "@/backend/modules/sales/actions";
import { SaleViewPage } from "@/frontend/features/sales/SaleViewPage";

export const metadata = { title: "Invoice" };

export default async function SalePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect("/login");
  const [sale, company, activity] = await Promise.all([
    getSaleAction(id),
    getCompanyProfileAction(),
    listRecordActivity(session.companyId, "Sale", id, 10, canSeeCosts(session.role)),
  ]);
  if (!sale.ok) {
    if (sale.error.code === "NOT_FOUND") notFound();
    throw new Error(sale.error.message);
  }
  if (!company.ok) throw new Error(company.error.message);
  // Only a draft can be short: the preview names every item it can't cover.
  const preview = sale.data.status === "DRAFT" ? await previewIssueAction(id) : null;
  const shortages = preview?.ok ? preview.data.shortages : [];

  return <SaleViewPage sale={sale.data} shortages={shortages} canEditCompany={company.data.can.edit} creditLimit={preview?.ok ? preview.data.creditLimit : null} activity={activity} />;
}

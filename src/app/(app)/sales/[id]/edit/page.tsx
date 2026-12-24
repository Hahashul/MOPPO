import { notFound, redirect } from "next/navigation";
import { getCompanyProfileAction } from "@/backend/modules/company/actions";
import { getSaleAction } from "@/backend/modules/sales/actions";
import { SaleForm } from "@/frontend/features/sales/SaleForm";
import { indiaToday } from "@/frontend/features/stock/format";

export const metadata = { title: "Edit invoice" };

export default async function EditSalePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [sale, company] = await Promise.all([getSaleAction(id), getCompanyProfileAction()]);
  if (!sale.ok) {
    if (sale.error.code === "NOT_FOUND") notFound();
    throw new Error(sale.error.message);
  }
  // A cancelled invoice is only read, and so is a fully paid one: the invoice page says why.
  if (sale.data.status === "CANCELLED" || (sale.data.status === "ISSUED" && !sale.data.can.amend)) redirect(`/sales/${id}`);
  if (!company.ok) throw new Error(company.error.message);
  const { complete, can } = company.data;

  return <SaleForm key={id} sale={sale.data} today={indiaToday()} company={{ complete, canEdit: can.edit }} />;
}

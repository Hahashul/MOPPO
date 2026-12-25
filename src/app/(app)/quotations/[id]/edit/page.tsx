import { notFound, redirect } from "next/navigation";
import { getQuotationAction } from "@/backend/modules/quotations/actions";
import { QuotationForm } from "@/frontend/features/quotations/QuotationForm";
import { indiaToday } from "@/frontend/features/stock/format";

export const metadata = { title: "Edit quotation" };

export default async function EditQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await getQuotationAction(id);
  if (!res.ok) {
    if (res.error.code === "NOT_FOUND") notFound();
    throw new Error(res.error.message);
  }
  if (!res.data.can.edit) redirect(`/quotations/${id}`);
  return <QuotationForm quotation={res.data} today={indiaToday()} />;
}

import { notFound } from "next/navigation";
import { getQuotationAction } from "@/backend/modules/quotations/actions";
import { QuotationViewPage } from "@/frontend/features/quotations/QuotationViewPage";

export const metadata = { title: "Quotation" };

export default async function QuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const res = await getQuotationAction((await params).id);
  if (!res.ok) {
    if (res.error.code === "NOT_FOUND") notFound();
    throw new Error(res.error.message);
  }
  return <QuotationViewPage quotation={res.data} />;
}

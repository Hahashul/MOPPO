import { notFound } from "next/navigation";
import { getQuotationAction } from "@/backend/modules/quotations/actions";
import { quotationPaper } from "@/frontend/features/print/paper";
import { PrintPaper } from "@/frontend/features/print/PrintPaper";

// The page title is the document number, so a saved PDF gets a useful name.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const res = await getQuotationAction((await params).id);
  return { title: res.ok ? { absolute: res.data.number } : "Print quotation" };
}

export default async function PrintQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const res = await getQuotationAction((await params).id);
  if (!res.ok) {
    if (res.error.code === "NOT_FOUND") notFound();
    throw new Error(res.error.message);
  }
  return <PrintPaper paper={quotationPaper(res.data)} />;
}

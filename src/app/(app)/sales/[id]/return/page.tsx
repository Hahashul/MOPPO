import { notFound, redirect } from "next/navigation";
import { getReturnFormAction } from "@/backend/modules/notes/actions";
import { ReturnForm } from "@/frontend/features/notes/ReturnForm";

export const metadata = { title: "Return or correct" };

export default async function ReturnPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const form = await getReturnFormAction({ saleId: id });
  if (!form.ok) {
    if (form.error.code === "SALE_NOT_FOUND") notFound();
    // Staff, or a draft or cancelled invoice: back to the invoice.
    if (form.error.code === "FORBIDDEN" || form.error.code === "NOT_ISSUED") redirect(`/sales/${id}`);
    throw new Error(form.error.message);
  }
  return <ReturnForm data={form.data} />;
}

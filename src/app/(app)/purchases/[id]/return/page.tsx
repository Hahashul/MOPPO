import { notFound, redirect } from "next/navigation";
import { getSupplierReturnFormAction } from "@/backend/modules/notes/actions";
import { SupplierReturnForm } from "@/frontend/features/supplier-returns/SupplierReturnForm";
import { managerOnly } from "../../manager-only";

export const metadata = { title: "Return to supplier" };

export default async function ReturnToSupplierPage({ params }: { params: Promise<{ id: string }> }) {
  await managerOnly();
  const { id } = await params;
  const form = await getSupplierReturnFormAction({ purchaseId: id });
  if (!form.ok) {
    if (form.error.code === "PURCHASE_NOT_FOUND") notFound();
    // A draft or cancelled bill: back to the bill.
    if (form.error.code === "NOT_RECEIVED") redirect(`/purchases/${id}`);
    throw new Error(form.error.message);
  }
  return <SupplierReturnForm data={form.data} />;
}

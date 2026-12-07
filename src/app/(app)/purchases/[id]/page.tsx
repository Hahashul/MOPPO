import { notFound, redirect } from "next/navigation";
import { getPurchaseAction } from "@/backend/modules/purchases/actions";
import { PurchaseViewPage } from "@/frontend/features/purchases/PurchaseViewPage";

export default async function PurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const bill = await getPurchaseAction(id);
  if (!bill.ok) {
    if (bill.error.code === "NOT_FOUND") notFound();
    throw new Error(bill.error.message);
  }
  // A draft is worked on in its form.
  if (bill.data.status === "DRAFT") redirect(`/purchases/${id}/edit`);

  return <PurchaseViewPage bill={bill.data} />;
}

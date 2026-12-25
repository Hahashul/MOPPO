import { notFound, redirect } from "next/navigation";
import { getPurchaseOrderAction } from "@/backend/modules/purchase-orders/actions";
import { OrderForm } from "@/frontend/features/purchase-orders/OrderForm";
import { indiaToday } from "@/frontend/features/stock/format";
import { managerOnly } from "../../../purchases/manager-only";

export const metadata = { title: "Edit purchase order" };

export default async function EditOrderPage({ params }: { params: Promise<{ id: string }> }) {
  await managerOnly();
  const { id } = await params;
  const res = await getPurchaseOrderAction(id);
  if (!res.ok) {
    if (res.error.code === "NOT_FOUND") notFound();
    throw new Error(res.error.message);
  }
  if (!res.data.can.edit) redirect(`/purchase-orders/${id}`);
  return <OrderForm order={res.data} today={indiaToday()} />;
}

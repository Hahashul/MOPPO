import { notFound } from "next/navigation";
import { getOrderAction, previewCompletionAction } from "@/backend/modules/production/actions";
import { OrderViewPage } from "@/frontend/features/production/OrderViewPage";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const order = await getOrderAction(id);
  if (!order.ok) {
    if (order.error.code === "NOT_FOUND") notFound();
    throw new Error(order.error.message);
  }
  // Only a draft has a stock check to show.
  const check = order.data.status === "DRAFT" ? await previewCompletionAction(id) : null;
  return <OrderViewPage order={order.data} check={check?.ok ? check.data : null} />;
}

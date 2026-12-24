import { notFound } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getOrderAction, previewCompletionAction } from "@/backend/modules/production/actions";
import { OrderViewPage } from "@/frontend/features/production/OrderViewPage";

export const metadata = { title: "Production order" };

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [order, session] = await Promise.all([getOrderAction(id), getSession()]);
  if (!order.ok) {
    if (order.error.code === "NOT_FOUND") notFound();
    throw new Error(order.error.message);
  }
  // Only a draft has a stock check to show.
  const check = order.data.status === "DRAFT" ? await previewCompletionAction(id) : null;
  return <OrderViewPage order={order.data} check={check?.ok ? check.data : null} showCosts={session!.role !== "STAFF"} />;
}

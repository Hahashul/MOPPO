import { notFound } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listRecordActivity } from "@/backend/database/audit";
import { canSeeCosts } from "@/backend/lib/authorize";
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
  // Only an order with pieces left has a stock check to show.
  const check = order.data.status === "DRAFT" || order.data.status === "PART_DONE" ? await previewCompletionAction(id) : null;
  // Only quantity and recipe changes: runs, closing and cancelling are already in History.
  const activity = (await listRecordActivity(session!.companyId, "ProductionOrder", id, 10, canSeeCosts(session!.role))).filter(
    (e) => e.action === "UPDATE" && Boolean((e.newValue as { lines?: unknown } | null)?.lines),
  );
  return <OrderViewPage activity={activity} order={order.data} check={check?.ok ? check.data : null} showCosts={session!.role !== "STAFF"} />;
}

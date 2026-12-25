import { notFound } from "next/navigation";
import { getPurchaseOrderAction } from "@/backend/modules/purchase-orders/actions";
import { OrderViewPage } from "@/frontend/features/purchase-orders/OrderViewPage";
import { managerOnly } from "../../purchases/manager-only";

export const metadata = { title: "Purchase order" };

export default async function PurchaseOrderPage({ params }: { params: Promise<{ id: string }> }) {
  await managerOnly();
  const res = await getPurchaseOrderAction((await params).id);
  if (!res.ok) {
    if (res.error.code === "NOT_FOUND") notFound();
    throw new Error(res.error.message);
  }
  return <OrderViewPage order={res.data} />;
}

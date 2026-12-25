import { OrderForm } from "@/frontend/features/purchase-orders/OrderForm";
import { indiaToday } from "@/frontend/features/stock/format";
import { managerOnly } from "../../purchases/manager-only";

export const metadata = { title: "New purchase order" };

export default async function NewOrderPage() {
  await managerOnly();
  return <OrderForm order={null} today={indiaToday()} />;
}

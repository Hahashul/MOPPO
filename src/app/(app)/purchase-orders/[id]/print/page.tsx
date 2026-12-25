import { notFound } from "next/navigation";
import { getPurchaseOrderAction } from "@/backend/modules/purchase-orders/actions";
import { orderPaper } from "@/frontend/features/print/paper";
import { PrintPaper } from "@/frontend/features/print/PrintPaper";
import { managerOnly } from "../../../purchases/manager-only";

// The page title is the document number, so a saved PDF gets a useful name.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const res = await getPurchaseOrderAction((await params).id);
  return { title: res.ok ? { absolute: res.data.number } : "Print purchase order" };
}

export default async function PrintOrderPage({ params }: { params: Promise<{ id: string }> }) {
  await managerOnly();
  const res = await getPurchaseOrderAction((await params).id);
  if (!res.ok) {
    if (res.error.code === "NOT_FOUND") notFound();
    throw new Error(res.error.message);
  }
  return <PrintPaper paper={orderPaper(res.data)} />;
}

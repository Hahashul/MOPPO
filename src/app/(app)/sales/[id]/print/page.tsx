import { notFound, redirect } from "next/navigation";
import { getSaleAction } from "@/backend/modules/sales/actions";
import { PrintInvoice } from "@/frontend/features/sales/PrintInvoice";

export const metadata = { title: "Print invoice" };

export default async function PrintSalePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sale = await getSaleAction(id);
  if (!sale.ok) {
    if (sale.error.code === "NOT_FOUND") notFound();
    throw new Error(sale.error.message);
  }
  // A draft has no number yet; it is printed once issued.
  if (!sale.data.can.print || !sale.data.number) redirect(`/sales/${id}`);

  return <PrintInvoice sale={sale.data} />;
}

import { notFound, redirect } from "next/navigation";
import { getPaymentAction } from "@/backend/modules/payments/actions";
import { PaymentViewPage } from "@/frontend/features/payments/PaymentViewPage";

export const metadata = { title: "Payment" };

export default async function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const payment = await getPaymentAction(id);
  if (!payment.ok) {
    if (payment.error.code === "PAYMENT_NOT_FOUND") notFound();
    // A supplier payment opened by staff.
    if (payment.error.code === "FORBIDDEN") redirect("/dashboard");
    throw new Error(payment.error.message);
  }
  return <PaymentViewPage payment={payment.data} />;
}

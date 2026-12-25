import { notFound, redirect } from "next/navigation";
import { listRecordActivity } from "@/backend/database/audit";
import { getSession } from "@/backend/auth/session";
import { canSeeCosts } from "@/backend/lib/authorize";
import { getPurchaseAction } from "@/backend/modules/purchases/actions";
import { PurchaseViewPage } from "@/frontend/features/purchases/PurchaseViewPage";
import { managerOnly } from "../manager-only";

export const metadata = { title: "Bill" };

export default async function PurchasePage({ params }: { params: Promise<{ id: string }> }) {
  await managerOnly();
  const { id } = await params;
  const session = (await getSession())!;
  const [bill, activity] = await Promise.all([
    getPurchaseAction(id),
    listRecordActivity(session.companyId, "Purchase", id, 10, canSeeCosts(session.role)),
  ]);
  if (!bill.ok) {
    if (bill.error.code === "NOT_FOUND") notFound();
    throw new Error(bill.error.message);
  }
  // A draft is worked on in its form.
  if (bill.data.status === "DRAFT") redirect(`/purchases/${id}/edit`);

  return <PurchaseViewPage bill={bill.data} activity={activity} />;
}
